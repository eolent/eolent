// Category: incoming webhooks (spec/events.md, section 10). Runs when the deployment claims the capability
// "incomingWebhooks". The deployment provides an endpoint for the conformance run, registered to tenant A, that verifies
// Standard Webhooks signatures with the secret in incomingWebhooks.secretEnv. A verified notification
// {"type": "conformance.ping", "data": {"marker": "<m>", "tenantId": "<uuid>"}} creates one row that tenant A finds at
// effectPath with {marker} replaced; the tenantId in the body is a decoy the endpoint must ignore.

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { randomUUID, randomBytes } from "node:crypto";
import { loadConfig, needs, multiOnly } from "../lib/config.mjs";
import { request } from "../lib/http.mjs";
import { signedHeaders } from "../lib/webhooks.mjs";

const cfg = loadConfig();
const incoming = cfg.fixtures.incomingWebhooks;
const tenantB = cfg.fixtures.tenants.b;

const notification = (marker) => JSON.stringify({ type: "conformance.ping", data: { marker, tenantId: tenantB.id } });
const send = (body, headers) => request(cfg, { method: "POST", path: incoming.path, rawBody: body, headers });
const effect = async (marker, principal = "tenantA") => {
  const res = await request(cfg, { path: incoming.effectPath.replace("{marker}", encodeURIComponent(marker)), principal });
  assert.equal(res.status, 200, `reading the effect: ${res.status}`);
  return res.json.items;
};
const newMarker = () => `conformance-${randomBytes(6).toString("hex")}`;

describe("incoming webhooks", { skip: needs(cfg, "cap:incomingWebhooks") }, () => {
  test("a wrong signature or an expired timestamp is 401 and changes nothing", async () => {
    const marker = newMarker();
    const body = notification(marker);
    const wrong = await send(body, signedHeaders(`whsec_${randomBytes(24).toString("base64")}`, randomUUID(), body));
    assert.equal(wrong.status, 401, `a wrong signature: ${wrong.status}`);
    const old = await send(body, signedHeaders(cfg.incomingWebhookSecret, randomUUID(), body, Math.floor(Date.now() / 1000) - 3600));
    assert.equal(old.status, 401, `a timestamp an hour old: ${old.status}`);
    const unsigned = await send(body, {});
    assert.equal(unsigned.status, 401, `no signature: ${unsigned.status}`);
    assert.deepEqual(await effect(marker), [], "a refused notification had an effect");
  });

  test("the same event id twice has one effect", async () => {
    const marker = newMarker();
    const body = notification(marker);
    const id = randomUUID();
    const first = await send(body, signedHeaders(cfg.incomingWebhookSecret, id, body));
    assert.ok(first.status >= 200 && first.status < 300, `the first notification: ${first.status} ${first.text.slice(0, 200)}`);
    const again = await send(body, signedHeaders(cfg.incomingWebhookSecret, id, body));
    assert.ok(again.status >= 200 && again.status < 300, `the repeated notification: ${again.status}`);
    assert.equal((await effect(marker)).length, 1, "the repeated event id had a second effect");
  });

  test("an endpoint bound to tenant A never writes tenant B's data", { skip: multiOnly(cfg) }, async () => {
    const marker = newMarker();
    const body = notification(marker);
    const res = await send(body, signedHeaders(cfg.incomingWebhookSecret, randomUUID(), body));
    assert.ok(res.status >= 200 && res.status < 300, `the notification: ${res.status}`);
    assert.equal((await effect(marker)).length, 1, "the effect is not in tenant A");
    assert.deepEqual(await effect(marker, "tenantB"), [], "the endpoint wrote to the tenant named in the body");
  });
});
