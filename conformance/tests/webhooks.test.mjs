// Category: webhooks (spec/events.md, section 9). Runs when the deployment claims the capability "webhooks". The
// deployment delivers to the suite's webhook receiver (conformance/webhook-receiver) at EOLENT_WEBHOOK_RECEIVER_URL,
// whose address it exempts from its check of private targets. Creating the fixtures resource publishes the event
// named in webhooks.eventType.

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { loadConfig, needs, multiOnly } from "../lib/config.mjs";
import { request, waitFor } from "../lib/http.mjs";
import { assertProblem } from "../lib/problem.mjs";
import { verify } from "../lib/webhooks.mjs";

const cfg = loadConfig();
const hooks = cfg.fixtures.webhooks;
const { collectionPath, createBody } = cfg.fixtures.resource;
const tenantA = cfg.fixtures.tenants.a;

const subscribe = (principal, name, { host = false, eventTypes = [hooks.eventType] } = {}) =>
  request(cfg, { method: "POST", path: `/api/v1/${host ? "host-" : ""}webhook-subscriptions`, principal, body: { url: `${cfg.webhookReceiverUrl}/hooks/${name}`, eventTypes } });
const received = async (name) => {
  const res = await fetch(`${cfg.webhookReceiverUrl}/received/${name}`, { signal: AbortSignal.timeout(cfg.timeoutMs) });
  return (await res.json()).items.map((i) => ({ ...i, event: JSON.parse(i.body) }));
};
// Waits until the receiver has at least count deliveries of the event about this subject.
const arrived = (name, subject, count = 1) =>
  waitFor(cfg, async () => {
    const items = (await received(name)).filter((i) => i.event.subject === subject);
    return items.length >= count ? items : undefined;
  });
const createInA = async () => {
  const res = await request(cfg, { method: "POST", path: collectionPath, principal: "tenantA", body: createBody });
  assert.equal(res.status, 201, `creating the resource: ${res.status}`);
  return res.json.id;
};
// After the expected delivery has arrived, a short pause lets a wrong delivery arrive too.
const settle = () => new Promise((r) => setTimeout(r, 500));

describe("webhooks", { skip: needs(cfg, "cap:webhooks") }, () => {
  test("a subscription receives its tenant's events, signed with the secret shown once", async () => {
    const name = `a-${randomUUID()}`;
    const sub = await subscribe("tenantA", name);
    assert.equal(sub.status, 201, `creating the subscription: ${sub.status} ${sub.text.slice(0, 200)}`);
    const secret = sub.json.secret;
    assert.match(secret ?? "", /^whsec_[A-Za-z0-9+/=]+$/, "the creation returns the signing secret once");
    const read = await request(cfg, { path: `/api/v1/webhook-subscriptions/${sub.json.id}`, principal: "tenantA" });
    assert.equal(read.status, 200);
    assert.ok(!("secret" in read.json) && !read.text.includes(secret), "a read of the subscription returns the secret");
    assert.ok(read.json.secretSetAt, "a read gives secretSetAt");
    const list = await request(cfg, { path: "/api/v1/webhook-subscriptions", principal: "tenantA" });
    assert.ok(!list.text.includes(secret), "the list returns the secret");
    const id = await createInA();
    const [delivery] = (await arrived(name, id)) ?? [];
    assert.ok(delivery, "no delivery arrived");
    assert.match(delivery.headers["content-type"] ?? "", /^application\/cloudevents\+json/);
    assert.equal(delivery.event.type, hooks.eventType);
    assert.equal(delivery.event.tenantid, tenantA.id);
    assert.equal(delivery.headers["webhook-id"], delivery.event.id, "webhook-id is the event id");
    assert.ok(verify(secret, delivery.headers, delivery.body), "the signature does not verify with the secret shown at creation");
  });

  test("another tenant's subscription never receives the event", { skip: multiOnly(cfg) }, async () => {
    const mine = `a-${randomUUID()}`;
    const other = `b-${randomUUID()}`;
    assert.equal((await subscribe("tenantA", mine)).status, 201);
    assert.equal((await subscribe("tenantB", other)).status, 201);
    const id = await createInA();
    assert.ok(await arrived(mine, id), "tenant A's subscription received nothing");
    await settle();
    assert.deepEqual((await received(other)).filter((i) => i.event.subject === id), [], "tenant B's subscription received tenant A's event");
  });

  test("a resent delivery carries the same webhook-id", async () => {
    const name = `a-${randomUUID()}`;
    const sub = await subscribe("tenantA", name);
    assert.equal(sub.status, 201);
    const id = await createInA();
    const [first] = (await arrived(name, id)) ?? [];
    assert.ok(first, "no delivery arrived");
    const deliveries = await request(cfg, { path: `/api/v1/webhook-deliveries?filter[subscriptionId]=${sub.json.id}`, principal: "tenantA" });
    assert.equal(deliveries.status, 200);
    const delivery = deliveries.json.items.find((d) => d.eventId === first.event.id);
    assert.ok(delivery, "the delivery is not listed");
    const resend = await request(cfg, { method: "POST", path: `/api/v1/webhook-deliveries/${delivery.id}/actions/resend`, principal: "tenantA" });
    assert.ok([200, 202].includes(resend.status), `resending: ${resend.status}`);
    const both = await arrived(name, id, 2);
    assert.ok(both, "the resent delivery did not arrive");
    assert.equal(both[1].headers["webhook-id"], both[0].headers["webhook-id"], "the resend has another webhook-id");
    assert.ok(verify(sub.json.secret, both[1].headers, both[1].body), "the resent delivery's signature does not verify");
  });

  test("a subscription to a private address is refused", async () => {
    const res = await request(cfg, { method: "POST", path: "/api/v1/webhook-subscriptions", principal: "tenantA", body: { url: hooks.privateUrl, eventTypes: [hooks.eventType] } });
    assertProblem(res, { status: 400, code: "Eolent.Validation" });
  });

  test("a host subscription receives no tenant's events", { skip: multiOnly(cfg) || needs(cfg, "host") }, async () => {
    const mine = `a-${randomUUID()}`;
    const host = `host-${randomUUID()}`;
    assert.equal((await subscribe("tenantA", mine)).status, 201);
    const sub = await subscribe("host", host, { host: true });
    assert.equal(sub.status, 201, `the host subscription: ${sub.status} ${sub.text.slice(0, 200)}`);
    const id = await createInA();
    assert.ok(await arrived(mine, id), "tenant A's subscription received nothing");
    await settle();
    assert.deepEqual((await received(host)).filter((i) => i.event.subject === id), [], "the host subscription received a tenant's event");
  });
});
