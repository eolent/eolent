// Category: inbound mail (spec/mail.md, section 7). Runs when the deployment claims "inboundMail" (it needs
// "incomingWebhooks", whose secret verifies the notification). The endpoint inboundMail.path, registered to tenant A,
// receives {"type": "mail.received", "data": <neutral inbound message>} as a Standard Webhooks notification and creates
// one row named after the subject, which tenant A finds at effectPath. With "inboundMailBasic", inboundMail.basicPath
// does the same, verified by an HTTP Basic credential, with data.messageId as the event id.

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { randomUUID, randomBytes } from "node:crypto";
import { loadConfig, needs } from "../lib/config.mjs";
import { request } from "../lib/http.mjs";
import { signedHeaders } from "../lib/webhooks.mjs";

const cfg = loadConfig();
const inbound = cfg.fixtures.inboundMail;

const marker = () => `conformance-${randomBytes(6).toString("hex")}`;
const message = (subject, extra = {}) => ({
  messageId: `<${randomUUID()}@mail.example.test>`,
  from: { address: "sender@example.test", name: "Sender" },
  to: [{ address: "recipient@example.test" }],
  subject,
  text: `Text ${subject}`,
  receivedAt: new Date().toISOString(),
  attachments: [],
  ...extra
});
const body = (data) => JSON.stringify({ type: "mail.received", data });
const sendSigned = (data, raw = body(data)) => request(cfg, { method: "POST", path: inbound.path, rawBody: raw, headers: signedHeaders(cfg.incomingWebhookSecret, data?.messageId ?? randomUUID(), raw) });
const basic = (password) => ({ authorization: `Basic ${Buffer.from(`conformance:${password}`).toString("base64")}` });
const sendBasic = (data, headers) => request(cfg, { method: "POST", path: inbound.basicPath, rawBody: body(data), headers });
const effect = async (subject) => {
  const res = await request(cfg, { path: inbound.effectPath.replace("{marker}", encodeURIComponent(subject)), principal: "tenantA" });
  assert.equal(res.status, 200, `reading the effect: ${res.status}`);
  return res.json.items;
};
const ok = (res, what) => assert.ok(res.status >= 200 && res.status < 300, `${what}: ${res.status} ${res.text.slice(0, 200)}`);

describe("inbound mail", { skip: needs(cfg, "cap:inboundMail") }, () => {
  test("a verified message is handled once, and the same message id again has no second effect", async () => {
    const subject = marker();
    const data = message(subject);
    ok(await sendSigned(data), "the message");
    ok(await sendSigned(data), "the repeated message");
    assert.equal((await effect(subject)).length, 1, "the repeated message had a second effect");
  });

  test("a message with a wrong signature is 401 and changes nothing", async () => {
    const subject = marker();
    const data = message(subject);
    const raw = body(data);
    const res = await request(cfg, { method: "POST", path: inbound.path, rawBody: raw, headers: signedHeaders(`whsec_${randomBytes(24).toString("base64")}`, data.messageId, raw) });
    assert.equal(res.status, 401, `a wrong signature: ${res.status}`);
    assert.deepEqual(await effect(subject), [], "a refused message had an effect");
  });

  test("a message that is not a neutral inbound message is refused with 400 and changes nothing", async () => {
    const subject = marker();
    const bad = [
      { ...message(subject), messageId: undefined },
      { ...message(subject), from: { name: "no address" } },
      { ...message(subject), to: [] },
      { ...message(subject), receivedAt: "yesterday" },
      { ...message(subject), attachments: [{ name: "a.txt", contentType: "text/plain" }] }
    ];
    for (const data of bad) assert.equal((await sendSigned(data)).status, 400, `a malformed message was accepted: ${JSON.stringify(Object.keys(data))}`);
    assert.deepEqual(await effect(subject), [], "a refused message had an effect");
  });

  test("an attachment whose content is left out is kept with its name and size and the message is accepted", async () => {
    const subject = marker();
    const data = message(subject, { attachments: [{ name: "big.pdf", contentType: "application/pdf", size: 31457280 }] });
    ok(await sendSigned(data), "a message with an attachment without content");
    assert.equal((await effect(subject)).length, 1, "the message was not handled");
  });
});

describe("inbound mail with a shared secret", { skip: needs(cfg, "cap:inboundMailBasic") }, () => {
  test("a message with the right Basic credential is handled once by its message id", async () => {
    const subject = marker();
    const data = message(subject);
    ok(await sendBasic(data, basic(cfg.inboundMailBasicSecret)), "the message");
    ok(await sendBasic(data, basic(cfg.inboundMailBasicSecret)), "the repeated message");
    assert.equal((await effect(subject)).length, 1, "the repeated message had a second effect");
  });

  test("a wrong, a missing and a wrong-user credential are 401 and change nothing", async () => {
    const subject = marker();
    const data = message(subject);
    const wrongUser = { authorization: `Basic ${Buffer.from(`someone:${cfg.inboundMailBasicSecret}`).toString("base64")}` };
    for (const [what, headers] of [["a wrong password", basic("wrong-secret")], ["no credential", {}], ["a wrong user", wrongUser]])
      assert.equal((await sendBasic(data, headers)).status, 401, `${what}`);
    assert.deepEqual(await effect(subject), [], "a refused message had an effect");
  });
});
