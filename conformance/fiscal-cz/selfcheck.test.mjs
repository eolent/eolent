// Self-check of the fiscal-cz conformance material: it recomputes the digests and signatures, runs the fake authority, the retry scenarios
// and the input fixtures through the reference code in lib/, and fails when a committed vector has drifted.
//   node --test conformance/fiscal-cz/selfcheck.test.mjs   (also part of `npm run validate`)

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { X509Certificate, createPublicKey, createPrivateKey } from "node:crypto";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import { signatureVectors, SALES, nonCanonicalFirstBody } from "./lib/vectors.mjs";
import { PROFILE, signEnvelope, verifyEnvelope, checkAuthoritySignature, checkTaxpayerCertificate, readAnswer, bodyXml, answerBodyXml, sha256b64 } from "./lib/message.mjs";
import { parseXml, canonicalize, findByLocal } from "./lib/c14n.mjs";
import { cert, pem } from "./lib/pki.mjs";
import { simulate, compare, operationalOutcome, verificationOutcome, ANSWERS } from "./lib/outbox-model.mjs";
import { deriveSale, reconcile } from "./lib/derive.mjs";
import { createFakeAuthority } from "./fake-authority/server.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const json = (...p) => JSON.parse(readFileSync(join(here, ...p), "utf8"));
const NOW = new Date("2027-01-05T10:31:00+01:00");

// ---- 1. signature vectors ----
test("the committed signature vectors equal what the test key produces now", () => {
  assert.deepEqual(json("vectors", "signature.json"), JSON.parse(JSON.stringify(signatureVectors())),
    "vectors/signature.json is stale: run node conformance/fiscal-cz/tools/generate-vectors.mjs");
});

test("every vector verifies and the digest and signature are recomputed from the canonical body", () => {
  const taxpayer = cert("taxpayer");
  for (const v of json("vectors", "signature.json").vectors) {
    assert.equal(sha256b64(v.canonicalBody), v.digestValue, v.id);
    const r = verifyEnvelope(v.envelope);
    assert.equal(r.ok, true, `${v.id}: ${r.reason}`);
    assert.equal(r.certificate.fingerprint256, taxpayer.fingerprint256);
    assert.equal(canonicalize(r.body), v.canonicalBody, v.id);
    assert.ok(Buffer.byteLength(v.envelope, "utf8") <= 12 * 1024, `${v.id} is within the 12 kB of the interface`);
    assert.match(v.envelope, /^<\?xml version="1.0" encoding="UTF-8"\?>/);
    // The body is built from the six values and the header only, with the interface's masks.
    assert.equal(canonicalize(findByLocal(parseXml(`<e xmlns:soap="${PROFILE.soap}">${bodyXml(v)}</e>`), "Body")), v.canonicalBody);
    assert.match(v.data.eic_popl, /^CZ[0-9]{8,10}$/);
    assert.match(v.data.celk_trzba, /^((0|-?[1-9]\d{0,7})\.\d\d|-0\.(0[1-9]|[1-9]\d))$/);
    assert.match(v.data.dat_trzby, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d([+-]\d\d:\d\d|Z)$/);
    assert.match(v.data.porad_cis, /^[0-9a-zA-Z.,:;/#\-_ ]{1,25}$/);
    assert.match(v.data.id_pokl, /^[0-9a-zA-Z.,:;/#\-_ ]{1,20}$/);
  }
});

test("a change to the body or to the signed info breaks the signature", () => {
  const v = json("vectors", "signature.json").vectors[0];
  assert.equal(verifyEnvelope(v.envelope.replace('celk_trzba="1210.50"', 'celk_trzba="1210.51"')).reason, "digest mismatch");
  assert.equal(verifyEnvelope(v.envelope.replace(`<ds:DigestValue>${v.digestValue}`, `<ds:DigestValue>${sha256b64("x")}`)).reason, "digest mismatch");
  const sig = v.signatureValue;
  assert.equal(verifyEnvelope(v.envelope.replace(sig, (sig[0] === "A" ? "B" : "A") + sig.slice(1))).ok, false);
});

test("RSA PKCS#1 v1.5 is deterministic: the same input gives the same signature value", () => {
  const a = signatureVectors().vectors, b = signatureVectors().vectors;
  assert.deepEqual(a.map((x) => x.signatureValue), b.map((x) => x.signatureValue));
  assert.equal(new Set(a.map((x) => x.signatureValue)).size, a.length);
});

test("a body in a non-canonical form has the canonical form, digest and signature of the vector", () => {
  const sv = json("vectors", "signature.json");
  const first = sv.vectors.find((v) => v.id === sv.nonCanonicalInput.sameCanonicalFormAs);
  const el = parseXml(`<soap:Envelope xmlns:soap="${PROFILE.soap}">${sv.nonCanonicalInput.bodyAsWritten}</soap:Envelope>`);
  const canonical = canonicalize(findByLocal(el, "Body"));
  assert.equal(canonical, first.canonicalBody);
  assert.equal(sha256b64(canonical), first.digestValue);
  assert.notEqual(sv.nonCanonicalInput.bodyAsWritten, first.canonicalBody);
  assert.equal(nonCanonicalFirstBody(), sv.nonCanonicalInput.bodyAsWritten);
});

test("the vectors follow the retry rules of T1: a repeat keeps the six values and changes uuid_zpravy and dat_odesl", () => {
  const [first, second] = SALES;
  assert.equal(first.header.prvni_zaslani, "true");
  assert.equal(second.header.prvni_zaslani, "false");
  assert.deepEqual(first.data, second.data);
  assert.notEqual(first.header.uuid_zpravy, second.header.uuid_zpravy);
  assert.notEqual(first.header.dat_odesl, second.header.dat_odesl);
  assert.equal(SALES.find((s) => s.id === "verification").header.overeni, "true");
  assert.equal(new Set(SALES.map((s) => s.header.uuid_zpravy)).size, SALES.length);
});

// ---- 2. the test PKI ----
test("the taxpayer certificates: a good one, one for another EIC and an expired one (T5)", () => {
  assert.deepEqual(checkTaxpayerCertificate(pem("taxpayer.cert"), "CZ99999990", NOW), { ok: true });
  assert.equal(checkTaxpayerCertificate(pem("taxpayer.cert"), "CZ12345678", NOW).reason, "commonName");
  assert.equal(checkTaxpayerCertificate(pem("taxpayer-wrong-cn.cert"), "CZ99999990", NOW).reason, "commonName");
  assert.equal(checkTaxpayerCertificate(pem("taxpayer-expired.cert"), "CZ99999990", NOW).reason, "expired");
  const c = cert("taxpayer");
  assert.equal(Math.round((new Date(c.validTo) - new Date(c.validFrom)) / 86400000), 366, "a taxpayer certificate is valid for 366 days");
  assert.equal(createPublicKey(pem("taxpayer.cert")).asymmetricKeyDetails.modulusLength, 2048);
});

test("the test keys and certificates are labelled as test material and their keys match", () => {
  for (const f of readdirSync(join(here, "pki")).filter((f) => f.endsWith(".cert.pem"))) {
    const c = new X509Certificate(readFileSync(join(here, "pki", f)));
    const name = f.replace(".cert.pem", "");
    if (!name.startsWith("taxpayer")) assert.match(c.subject, /EOLENT TEST ONLY/, f);
    const priv = createPrivateKey(readFileSync(join(here, "pki", `${name}.key.pem`)));
    assert.ok(c.checkPrivateKey(priv), `${name}: the key matches the certificate`);
  }
});

async function acknowledgement(signer = "authority-signer") {
  const fa = createFakeAuthority({ now: () => NOW });
  const port = await fa.listen();
  try {
    const entry = SALES[0];
    await fetch(`http://127.0.0.1:${port}/eet`, { method: "PUT", body: "" }).catch(() => {});
    await fetch(`http://127.0.0.1:${port}/_control/script`, { method: "PUT", body: JSON.stringify({ answers: [signer === "authority-signer" ? "pok" : `pok-${signer}`] }) });
    const r = await fetch(`http://127.0.0.1:${port}/eet`, { method: "POST", headers: { soapaction: PROFILE.soapAction }, body: json("vectors", "signature.json").vectors[0].envelope });
    return { text: await r.text(), entry };
  } finally { await fa.close(); }
}
const trust = () => ({ roots: [cert("test-root")], intermediates: [cert("test-intermediate")], subjectCommonName: "EOLENT TEST ONLY Authority Signer", now: NOW });

test("the acknowledgement's signature: the test chain and subject are accepted, anything else is not (T8)", async () => {
  const good = (await acknowledgement()).text;
  assert.deepEqual(checkAuthoritySignature(good, trust()), { ok: true });
  assert.equal(checkAuthoritySignature(good.replace('pok="7d3c', 'pok="7d3d'), trust()).reason, "signature");
  assert.equal(checkAuthoritySignature(good, { ...trust(), subjectCommonName: "Another Name" }).reason, "subject");
  assert.equal(checkAuthoritySignature(good, { ...trust(), now: new Date("2037-01-01T00:00:00Z") }).reason, "signerExpired");
  assert.equal(checkAuthoritySignature(good, { ...trust(), roots: [cert("test-rogue-root")] }).reason, "chain");
  assert.equal(checkAuthoritySignature(good, { ...trust(), intermediates: [] }).reason, "chain");
  assert.equal(checkAuthoritySignature((await acknowledgement("rogue-signer")).text, trust()).reason, "chain");
  assert.equal(checkAuthoritySignature((await acknowledgement("wrong-subject")).text, trust()).reason, "subject");
});

test("the answer header carries dat_prij in an acknowledgement and dat_odmit in an error", () => {
  const stamp = "2027-01-05T10:30:15+01:00";
  const ack = answerBodyXml({ uuid: "5f0d6c1e-8a43-4b6e-9c52-3d1a7e9b0f01", datPrij: stamp, pok: "1a2b3c4d-1111-4222-8333-444455556666-ab" });
  const err = answerBodyXml({ datPrij: stamp, errorCode: 4, errorText: "x" });
  assert.match(ack, new RegExp(`dat_prij="${stamp.replace("+", "\\+")}"`));
  assert.ok(!ack.includes("dat_odmit"));
  assert.match(err, new RegExp(`dat_odmit="${stamp.replace("+", "\\+")}"`));
  assert.ok(!err.includes("dat_prij"));
});

test("an expired signer is refused", () => {
  const envelope = signEnvelope(SALES[0], { keyPem: pem("authority-signer-expired.key"), certPem: pem("authority-signer-expired.cert") }).envelope;
  assert.equal(checkAuthoritySignature(envelope, trust()).reason, "signerExpired");
});

// ---- 3. answers ----
test("every answer of the fake authority is classified and every rule of T9 names a known answer", () => {
  const classes = new Set(["ack", "transient", "final", "verified"]);
  for (const a of ANSWERS.values()) assert.ok(classes.has(a.class), a.id);
  for (const id of ["pok", "pok-ff", "pok-warnings", "err0", "err-1", "err2", "err3", "err4", "err6", "err7", "err8", "http503", "timeout", "no-answer", "wrong-uuid"]) assert.ok(ANSWERS.has(id), id);
  for (const a of ANSWERS.values()) if (a.answer?.kind === "ack") assert.match(a.answer.pok, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}-[0-9a-f]{2}$/, a.id);
  for (const a of ANSWERS.values()) if (a.answer?.kind === "error") assert.ok([-1, 0, 2, 3, 4, 6, 7, 8].includes(a.answer.code), a.id);
  for (const a of ANSWERS.values()) assert.ok((a.answer?.warnings ?? []).every((w) => w >= 1 && w <= 7) && (a.answer?.warnings ?? []).length <= 10, a.id);
});

test("the answer rules of T9 are what the reference decides", () => {
  for (const r of json("vectors", "answer-rules.json").rules) {
    const a = ANSWERS.get(r.answer);
    if (r.mode === "operational") {
      const o = operationalOutcome(r.environment, a.answer);
      assert.equal(o.state, r.becomes, JSON.stringify(r));
      assert.equal(o.wrongAddress === true, r.wrongAddress === true, JSON.stringify(r));
      if (r.becomes === "acknowledged") assert.equal(o.playground, r.playground, JSON.stringify(r));
    } else {
      const o = verificationOutcome(a.answer);
      assert.equal(o.becomes, r.becomes, JSON.stringify(r));
      if (r.code !== undefined) assert.equal(o.code, r.code);
    }
  }
  const covered = new Set(json("vectors", "answer-rules.json").rules.filter((r) => r.mode === "operational").map((r) => `${r.environment}/${r.answer}`));
  for (const env of ["production", "playground"]) for (const id of ["pok", "pok-ff", "pok-test-mark-only", "pok-ff-only"]) assert.ok(covered.has(`${env}/${id}`), `${env}/${id} has a rule`);
});

// ---- 4. retry and state scenarios ----
test("the retry scenarios conform to the reference model", () => {
  const scenarios = json("vectors", "retry-scenarios.json").scenarios;
  assert.ok(scenarios.length >= 15);
  for (const s of scenarios) assert.deepEqual(compare(s, simulate(s)), [], s.id);
  const covered = new Set(scenarios.flatMap((s) => s.requirements));
  for (const r of ["T1", "T2", "T3", "T7", "T9", "T10", "T11"]) assert.ok(covered.has(r), `${r} has a scenario`);
});

test("the scenarios have teeth: a changed expectation or a changed rule fails", () => {
  const scenarios = json("vectors", "retry-scenarios.json").scenarios;
  const s = structuredClone(scenarios.find((x) => x.id === "T1-T2-backoff-none"));
  s.expect.attemptsBySale.s1[1].prvni_zaslani = true;
  assert.notDeepEqual(compare(s, simulate(s)), []);
  const t = structuredClone(scenarios.find((x) => x.id === "T1-T2-backoff-none"));
  t.expect.attemptsBySale.s1[2].afterPreviousResultSeconds = 30;
  assert.notDeepEqual(compare(t, simulate(t)), []);
  const u = structuredClone(scenarios.find((x) => x.id === "T7-crashed-claim"));
  u.config.claimTtlSeconds = 100;
  assert.notDeepEqual(compare(u, simulate(u)), []);
  const v = structuredClone(scenarios.find((x) => x.id === "T11-drain-rate"));
  v.config.drainPerSecond = 3;
  assert.notDeepEqual(compare(v, simulate(v)), []);
});

// ---- 5. input fixtures ----
const ajv = new Ajv2020({ allErrors: true, strict: true });
addFormats(ajv);
const schema = (n) => JSON.parse(readFileSync(join(here, "..", "..", "modules", "events", `${n}.schema.json`), "utf8"));
ajv.addSchema(schema("payments-payment-record"));
const validators = {
  "payments.payment.received": ajv.compile(schema("payments-payment-received")),
  "payments.payment.refunded": ajv.compile(schema("payments-payment-refunded")),
  "payments.payment.reversed": ajv.compile(schema("payments-payment-reversed"))
};

const existingSales = (c) => c.existingSalesRepeat ? Array.from({ length: c.existingSalesRepeat.count }, () => c.existingSalesRepeat.sale) : c.existingSales ?? [];

test("the sample events are valid against the hub's event schemas and create the sales that F1 to F7 say", () => {
  const d = json("fixtures", "sale-derivation.json");
  const reqs = new Set();
  for (const c of d.cases) {
    const v = validators[c.eventType];
    assert.equal(v(c.data), true, `${c.id}: ${JSON.stringify(v.errors)}`);
    const out = deriveSale(c.eventType, c.data, { taxpayers: c.taxpayers ?? d.defaultTaxpayers, sales: existingSales(c) });
    assert.deepEqual(out, c.expect, c.id);
    c.requirements.forEach((r) => reqs.add(r));
  }
  for (const r of ["F1", "F2", "F3", "F4", "F5", "F6", "F7"]) assert.ok(reqs.has(r), `${r} has a case`);
});

test("the scripted Payments listing is consistent and reconciliation creates the expected sales once", () => {
  const l = json("fixtures", "payments-listing.json");
  const from = new Date(l.request.query.paidAtFrom), to = new Date(l.request.query.paidAtTo);
  assert.equal(to - from, l.windowHours * 3600e3 - 0 + (new Date(l.now) - to), "the window is the last 72 hours");
  assert.equal(new Date(l.now) - from, 72 * 3600e3);
  const items = l.pages.flatMap((p) => p.items);
  l.pages.forEach((p, i) => { assert.equal(p.cursor, i === 0 ? null : l.pages[i - 1].nextCursor); assert.ok(p.items.length <= l.request.query.limit); });
  for (const it of items) {
    assert.equal(validators[`payments.payment.${it.kind === "payment" ? "received" : it.kind === "refund" ? "refunded" : "reversed"}`](it), true, it.paymentId);
    assert.ok(new Date(it.paidAt) >= from && new Date(it.paidAt) <= to, `${it.paymentId} is in the window`);
  }
  assert.ok(items.some((r) => r.originalPaymentId && !items.some((o) => o.paymentId === r.originalPaymentId)), "an original before the window is read by id");
  for (const r of items.filter((x) => x.kind === "reversal")) {
    const at = items.findIndex((o) => o.paymentId === r.originalPaymentId);
    assert.ok(at < 0 || items.indexOf(r) < at, "a reversal comes before its own original in the list");
  }
  assert.ok(items.some((r) => r.kind === "reversal" && items.some((o) => o.paymentId === r.originalPaymentId)), "a reversal listed before an original that is in the listing");
  for (let i = 1; i < items.length; i++) assert.ok(new Date(items[i - 1].paidAt) >= new Date(items[i].paidAt), `listing is -paidAt at ${items[i].paymentId}`);
  const ctx = { taxpayers: l.taxpayers, sales: l.existingSales };
  const created = reconcile(items, ctx, (id) => l.byId[id]);
  assert.deepEqual(created.map(({ paymentId, porad_cis, six }) => ({ paymentId, porad_cis, celk_trzba: six.celk_trzba })), l.expectCreatedInOrder);
  assert.ok(!created.some((c) => l.expectNoSaleFor.includes(c.paymentId)));
  // a second run beside the webhooks creates nothing more (O2)
  const again = reconcile(items, { taxpayers: l.taxpayers, sales: created.map((c) => ({ paymentId: c.paymentId, invoiceId: items.concat(Object.values(l.byId)).find((r) => r.paymentId === c.paymentId).invoiceId, six: c.six })) }, (id) => l.byId[id]);
  assert.deepEqual(again, []);
});

// ---- 6. the fake authority ----
const post = (port, body, signal) => fetch(`http://127.0.0.1:${port}/eet/v4`, { method: "POST", headers: { "content-type": "text/xml; charset=utf-8", soapaction: PROFILE.soapAction }, body, signal });
const control = (port, path, method, body) => fetch(`http://127.0.0.1:${port}/_control/${path}`, { method, body: body ? JSON.stringify(body) : undefined });

test("the fake authority answers each scripted answer and records every request", async () => {
  const fa = createFakeAuthority({ timeoutDelayMs: 1500, now: () => NOW });
  const port = await fa.listen();
  try {
    const request = json("vectors", "signature.json").vectors[1];
    const ids = [...ANSWERS.keys()];
    await control(port, "script", "PUT", { answers: ids });
    for (const id of ids) {
      const a = ANSWERS.get(id);
      if (a.behaviour === "noAnswer") { await assert.rejects(post(port, request.envelope), undefined, id); continue; }
      if (a.behaviour === "timeout") { await assert.rejects(post(port, request.envelope, AbortSignal.timeout(200)), undefined, id); continue; }
      const r = await post(port, request.envelope);
      const text = await r.text();
      if (a.behaviour === "http") { assert.equal(r.status, a.http, id); continue; }
      assert.equal(r.status, 200, id);
      const read = readAnswer(text);
      assert.equal(read.kind, a.answer.kind, id);
      assert.ok(text.includes(a.answer.kind === "ack" ? "dat_prij=" : "dat_odmit=") && !text.includes(a.answer.kind === "ack" ? "dat_odmit=" : "dat_prij="), `${id}: the header's date attribute follows the answer kind`);
      assert.deepEqual(read.warnings, a.answer.warnings, id);
      if (a.answer.kind === "ack") {
        assert.equal(read.pok, a.answer.pok, id);
        assert.equal(read.test, a.answer.test, id);
        const signed = checkAuthoritySignature(text, trust());
        assert.equal(signed.ok, a.signer === undefined, `${id}: ${signed.reason}`);
      } else assert.equal(read.errorCode, a.answer.code, id);
      assert.equal(read.uuid === request.header.uuid_zpravy, id !== "wrong-uuid", id);
    }
    const recorded = (await (await control(port, "requests", "GET")).json()).items;
    assert.equal(recorded.length, ids.length);
    assert.deepEqual(recorded.map((r) => r.answer), ids);
    for (const r of recorded) {
      assert.equal(r.soapAction, PROFILE.soapAction);
      assert.equal(r.header.uuid_zpravy, request.header.uuid_zpravy);
      assert.deepEqual(r.data, request.data);
      assert.equal(r.signatureValid, true);
    }
    await control(port, "requests", "DELETE");
    assert.deepEqual((await (await control(port, "requests", "GET")).json()).items, []);
    // an exhausted script answers -1; repeatLast keeps the last answer
    assert.equal(readAnswer(await (await post(port, request.envelope)).text()).errorCode, -1);
    await control(port, "script", "PUT", { answers: ["err3"], repeatLast: true });
    for (let i = 0; i < 3; i++) assert.equal(readAnswer(await (await post(port, request.envelope)).text()).errorCode, 3);
    assert.equal((await control(port, "script", "PUT", { answers: ["nope"] })).status, 400);
    assert.equal((await fetch(`http://127.0.0.1:${port}/_control/script`, { method: "PUT", body: "not json" })).status, 400);
    assert.equal((await control(port, "script", "PUT", { answers: "pok" })).status, 400);
    assert.equal((await control(port, "requests", "GET")).status, 200, "the server is still up");
  } finally { await fa.close(); }
});

// ---- 7. hygiene ----
test("the material holds no address of the authority and no private key outside pki/", () => {
  const files = [];
  const walk = (d) => { for (const n of readdirSync(d)) { const f = join(d, n); statSync(f).isDirectory() ? walk(f) : files.push(f); } };
  walk(here);
  for (const f of files.filter((f) => !f.endsWith("selfcheck.test.mjs"))) {
    // Exempt each name only where it stands alone: an address that merely starts with it is still checked.
    const exempt = (txt, name) => txt.replace(new RegExp(name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "(?![\\w/.#?&=%~:-])", "g"), "");
    const text = exempt(exempt(readFileSync(f, "utf8"), PROFILE.soapAction), PROFILE.eet); // the SOAPAction and the message namespace are names in the public WSDL and XSD, not addresses to call
    assert.ok(!/https?:\/\/[^\s"']*\.gov\.cz/i.test(text), `${f} names an address of a government service; addresses are deployment configuration`);
    if (!f.includes(`${join(here, "pki")}`)) assert.ok(!/BEGIN (RSA |EC )?PRIVATE KEY/.test(text), `${f} holds a private key outside pki/`);
  }
  assert.match(readFileSync(join(here, "pki", "README.md"), "utf8"), /test only/i);
});
