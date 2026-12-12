// Category: mail (spec/mail.md). Runs when the deployment claims the capability "mail". The deployment sends its e-mail
// to the suite's mail catcher (conformance/mail-catcher), whose HTTP address is EOLENT_MAIL_CATCHER_URL, and offers the
// test-only operation named in mail.path, which queues a message the way a module would inside its unit of work, or
// abandons the unit of work.

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { loadConfig, needs, multiOnly } from "../lib/config.mjs";
import { request, waitFor } from "../lib/http.mjs";
import { assertProblem } from "../lib/problem.mjs";

const cfg = loadConfig();
const mail = cfg.fixtures.mail;

const queue = (principal, body) => request(cfg, { method: "POST", path: mail.path, principal, body: { subject: "Conformance", text: "Hello", ...body } });
const received = async () => (await (await fetch(`${cfg.mailCatcherUrl}/received`, { signal: AbortSignal.timeout(cfg.timeoutMs) })).json()).items;
// The messages whose body or subject holds the marker.
const withMarker = async (marker) => (await received()).filter((m) => m.raw.includes(marker));
const arrived = (marker, count = 1) => waitFor(cfg, async () => {
  const items = await withMarker(marker);
  return items.length >= count ? items : undefined;
});
// After the expected delivery has arrived, a short pause lets a wrong delivery arrive too.
const settle = () => new Promise((r) => setTimeout(r, 1000));
const header = (raw, name) => new RegExp(`^${name}:[ \\t]*(.*(?:\\r?\\n[ \\t].*)*)`, "im").exec(raw)?.[1].replace(/\r?\n[ \t]+/g, " ");

describe("mail", { skip: needs(cfg, "cap:mail") }, () => {
  test("a queued message arrives once, from the configured sender, with a Message-Id", async () => {
    const marker = randomUUID();
    const to = `person-${marker.slice(0, 8)}@example.test`;
    const res = await queue("tenantA", { to: [to], subject: `Hello ${marker}`, text: `Body ${marker}`, key: `conformance:${marker}` });
    assert.equal(res.status, 202, `queuing: ${res.status} ${res.text.slice(0, 200)}`);
    const [message] = (await arrived(marker)) ?? [];
    assert.ok(message, "no message arrived");
    await settle();
    assert.equal((await withMarker(marker)).length, 1, "the message arrived more than once");
    assert.deepEqual(message.to, [to]);
    assert.equal(message.from, mail.from, "the envelope sender is not the configured sender");
    assert.ok(header(message.raw, "From")?.includes(mail.from), "the From header is not the configured sender");
    assert.match(header(message.raw, "Message-Id") ?? "", /^<[^<>@\s]+@[^<>\s]+>$/, "the message has no Message-Id");
    assert.ok(header(message.raw, "Subject")?.includes(marker));
  });

  test("a second message with the same key queues nothing", async () => {
    const marker = randomUUID();
    const body = { to: [`a-${marker.slice(0, 8)}@example.test`], key: `conformance:${marker}` };
    assert.equal((await queue("tenantA", { ...body, text: `First ${marker}` })).status, 202);
    assert.ok(await arrived(marker), "the first message did not arrive");
    const again = await queue("tenantA", { ...body, text: `Second ${marker}` });
    assert.equal(again.status, 202, `queuing again: ${again.status}`);
    await settle();
    const all = await withMarker(marker);
    assert.equal(all.length, 1, "a second message was sent for the same key");
    assert.ok(all[0].raw.includes(`First ${marker}`), "the first message was replaced");
  });

  test("the same key in another tenant is another message", { skip: multiOnly(cfg) || needs(cfg, "tenantB") }, async () => {
    const marker = randomUUID();
    const key = `conformance:${marker}`;
    assert.equal((await queue("tenantA", { to: [`a-${marker.slice(0, 8)}@example.test`], key, text: `A ${marker}` })).status, 202);
    assert.equal((await queue("tenantB", { to: [`b-${marker.slice(0, 8)}@example.test`], key, text: `B ${marker}` })).status, 202);
    assert.ok(await arrived(marker, 2), "tenant B's message with the same key did not arrive");
  });

  test("a rolled-back unit of work sends nothing", async () => {
    const marker = randomUUID();
    const res = await queue("tenantA", { to: [`r-${marker.slice(0, 8)}@example.test`], key: `conformance:${marker}`, text: `Rolled back ${marker}`, rollback: true });
    assert.equal(res.status, 202, `queuing: ${res.status} ${res.text.slice(0, 200)}`);
    await settle();
    assert.deepEqual(await withMarker(marker), [], "a message was sent although the unit of work was abandoned");
  });

  test("a subject with a line break is refused and nothing is sent", async () => {
    const marker = randomUUID();
    const res = await queue("tenantA", { to: [`h-${marker.slice(0, 8)}@example.test`], key: `conformance:${marker}`, subject: `Hello\r\nBcc: victim-${marker}@example.test`, text: `Body ${marker}` });
    assertProblem(res, { status: 400, code: "Eolent.Validation" });
    await settle();
    assert.deepEqual(await withMarker(marker), [], "a message was sent");
  });

  test("an invalid address is refused and nothing is sent", async () => {
    const marker = randomUUID();
    const res = await queue("tenantA", { to: [`ok-${marker.slice(0, 8)}@example.test`, "not an address"], key: `conformance:${marker}`, text: `Body ${marker}` });
    assertProblem(res, { status: 400, code: "Eolent.Validation" });
    await settle();
    assert.deepEqual(await withMarker(marker), [], "a message was sent");
  });
});
