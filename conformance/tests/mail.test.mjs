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

// Blind and carbon copies and attachments (spec/mail.md section 1): the capability mailRich, on the same test-only operation.
describe("mail", { skip: needs(cfg, "cap:mailRich") }, () => {
  const address = (tag, marker) => `${tag}-${marker.slice(0, 8)}@example.test`;

  test("a copy reaches its recipient and is shown in the Cc header, a blind copy reaches its recipient and appears in no header", async () => {
    const marker = randomUUID();
    const [to, cc, bcc] = [address("to", marker), address("cc", marker), address("bcc", marker)];
    const res = await queue("tenantA", { to: [to], cc: [cc], bcc: [bcc], key: `conformance:${marker}`, text: `Body ${marker}` });
    assert.equal(res.status, 202, `queuing: ${res.status} ${res.text.slice(0, 200)}`);
    const [message] = (await arrived(marker)) ?? [];
    assert.ok(message, "no message arrived");
    await settle();
    assert.equal((await withMarker(marker)).length, 1, "the message arrived more than once");
    assert.deepEqual([...message.to].sort(), [to, cc, bcc].sort(), "the envelope does not hold every recipient");
    assert.ok(header(message.raw, "To")?.includes(to));
    assert.ok(header(message.raw, "Cc")?.includes(cc), "the Cc header is missing");
    assert.ok(!message.raw.includes(bcc), "a blind copy's address appears in the message");
  });

  test("an attachment arrives with its name and content", async () => {
    const marker = randomUUID();
    const content = `attachment-content-${marker}`;
    const res = await queue("tenantA", {
      to: [address("to", marker)], key: `conformance:${marker}`, text: `Body ${marker}`,
      attachments: [{ name: "report.txt", contentType: "text/plain", contentBase64: Buffer.from(content).toString("base64") }]
    });
    assert.equal(res.status, 202, `queuing: ${res.status} ${res.text.slice(0, 200)}`);
    const [message] = (await arrived(marker)) ?? [];
    assert.ok(message, "no message arrived");
    assert.match(message.raw, /Content-Disposition:\s*attachment;[^\r\n]*filename="?report\.txt/i, "the attachment has no name");
    assert.ok(message.raw.replace(/\r?\n/g, "").includes(Buffer.from(content).toString("base64")), "the attachment's content did not arrive");
  });

  test("an attachment name that is not plain ASCII, or has 255 characters, is accepted and arrives", async () => {
    const marker = randomUUID();
    const long = "n".repeat(251) + ".txt";
    const res = await queue("tenantA", {
      to: [address("to", marker)], key: `conformance:${marker}`, text: `Body ${marker}`,
      attachments: [
        { name: "zpráva.txt", contentType: "text/plain", contentBase64: Buffer.from("a").toString("base64") },
        { name: long, contentType: "text/plain", contentBase64: Buffer.from("b").toString("base64") }
      ]
    });
    assert.equal(res.status, 202, `queuing: ${res.status} ${res.text.slice(0, 200)}`);
    const [message] = (await arrived(marker)) ?? [];
    assert.ok(message, "no message arrived");
    assert.match(message.raw, /filename\*=(?:UTF-8|ISO-8859-1)''zpr(?:%C3%A1|%E1)va\.txt/i, "a non-ASCII name is not encoded as RFC 2231 requires");
    // A long name may be folded into RFC 2231 continuations, so the run of its characters is counted, not matched whole.
    const unfolded = message.raw.replace(/\r?\n[ \t]+/g, "");
    assert.ok((unfolded.match(/n{20,}/g) ?? []).join("").length >= 251, "the name of 255 characters did not arrive");
  });

  test("an address in two lists is sent once", async () => {
    const marker = randomUUID();
    const both = address("both", marker);
    const res = await queue("tenantA", { to: [both], bcc: [both], key: `conformance:${marker}`, text: `Body ${marker}` });
    assert.equal(res.status, 202, `queuing: ${res.status} ${res.text.slice(0, 200)}`);
    const [message] = (await arrived(marker)) ?? [];
    assert.ok(message, "no message arrived");
    await settle();
    assert.equal((await withMarker(marker)).length, 1, "the message arrived more than once");
    assert.deepEqual(message.to, [both], "the address is a recipient of the envelope more than once");
  });

  test("more than 50 recipients in all are refused and nothing is sent", async () => {
    const marker = randomUUID();
    const many = (tag, n) => Array.from({ length: n }, (_, i) => `${tag}${i}-${marker.slice(0, 8)}@example.test`);
    const res = await queue("tenantA", { to: many("t", 20), cc: many("c", 20), bcc: many("b", 11), key: `conformance:${marker}`, text: `Body ${marker}` });
    assertProblem(res, { status: 400, code: "Eolent.Validation" });
    await settle();
    assert.deepEqual(await withMarker(marker), [], "a message was sent");
  });

  test("an invalid copy address, a path in an attachment name, a sixth attachment, a name of 256 characters and 10 MiB and a byte are refused and nothing is sent", async () => {
    const marker = randomUUID();
    const attachment = (name) => ({ name, contentType: "text/plain", contentBase64: Buffer.from("x").toString("base64") });
    const base = { to: [address("to", marker)], text: `Body ${marker}` };
    const bad = [
      { cc: ["not an address"] },
      { bcc: [`x-${marker.slice(0, 8)}@example.test\r\nBcc: v@example.test`] },
      { attachments: [attachment("../etc/passwd")] },
      { attachments: [attachment("a\r\nb.txt")] },
      { attachments: [attachment('quote "final".txt')] },
      { attachments: [attachment("tab\there.txt")] },
      { attachments: Array.from({ length: 6 }, (_, i) => attachment(`f${i}.txt`)) },
      { attachments: [attachment("n".repeat(256))] },
      { attachments: [{ name: "big.bin", contentType: "application/octet-stream", contentBase64: Buffer.alloc(10 * 1024 * 1024 + 1).toString("base64") }] }
    ];
    for (const [i, extra] of bad.entries()) assertProblem(await queue("tenantA", { ...base, ...extra, key: `conformance:${marker}:${i}` }), { status: 400, code: "Eolent.Validation" });
    await settle();
    assert.deepEqual(await withMarker(marker), [], "a message was sent");
  });
});

