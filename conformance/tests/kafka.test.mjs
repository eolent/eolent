// Categories: Kafka out and Kafka in (spec/kafka.md). They run when the deployment claims "kafkaOut" or "kafkaIn". The
// suite reads and writes the deployment's topics with the command from the environment variable that the fixtures name,
// so it needs no Kafka library:  <command> write <topic> <key>   (the value on standard input)
//                                <command> read <topic>          (every record so far, one JSON object per line)

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { execSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { loadConfig, needs } from "../lib/config.mjs";
import { request, waitFor } from "../lib/http.mjs";

const cfg = loadConfig();
const kafka = cfg.fixtures.kafka;
const { a, b } = cfg.fixtures.tenants;
const { collectionPath, createBody } = cfg.fixtures.resource;

const run = (args, input) => execSync(`${cfg.kafkaCommand} ${args}`, { input, encoding: "utf8", timeout: cfg.timeoutMs, env: process.env, stdio: ["pipe", "pipe", "pipe"] });
const records = (topic) => run(`read ${topic}`).split("\n").filter(Boolean).map((line) => JSON.parse(line));
const write = (topic, message) => run(`write ${topic} ${message.id}`, JSON.stringify(message));

const message = (marker, extra = {}) => ({
  specversion: "1.0", id: randomUUID(), source: "urn:example:conformance", type: kafka.inboundType, datacontenttype: "application/json",
  data: { marker }, ...extra
});

// How many records the effect of this marker has, as this principal sees them.
async function effects(marker, principal = "tenantA") {
  const res = await request(cfg, { path: kafka.effectPath.replace("{marker}", encodeURIComponent(marker)), principal });
  assert.equal(res.status, 200, `reading the effect: ${res.status} ${res.text.slice(0, 200)}`);
  return res.json.items.length;
}
const appears = (marker, principal = "tenantA") => waitFor(cfg, async () => ((await effects(marker, principal)) > 0 ? true : undefined), { waitMs: cfg.jobsWaitMs });

// A topic is read in order by the deployment here (one partition), so once a later good message had its effect, an
// earlier one has been decided. The pause lets its entry finish.
async function settled(topic, extra) {
  const marker = `later-${randomUUID()}`;
  write(topic, message(marker, extra));
  assert.ok(await appears(marker), "a good message had no effect");
  await new Promise((r) => setTimeout(r, 300));
}

// The entries of the job that handles what was read, as the runs of tenant A's list (spec/jobs.md, section 9): one for
// each accepted message, whatever its type's subscribers make of it. Only this file writes to the topics.
async function handled() {
  let count = 0;
  let cursor = null;
  do {
    const res = await request(cfg, { path: `/api/v1/job-runs?filter[job]=Kafka.Messages.Handle&limit=200${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`, principal: "tenantA" });
    assert.equal(res.status, 200, `listing the runs: ${res.status} ${res.text.slice(0, 200)}`);
    count += res.json.items.length;
    cursor = res.json.nextCursor;
  } while (cursor);
  return count;
}

const create = (marker) =>
  request(cfg, { method: "POST", path: collectionPath, principal: "tenantA", body: { ...createBody, name: marker } });

describe("kafka out", { skip: needs(cfg, "cap:kafkaOut") }, () => {
  const written = (id) => records(kafka.outTopic).map((r) => ({ ...r, event: JSON.parse(r.value) })).filter((r) => r.event.subject === id && r.event.type === kafka.eventType);

  test("a change that publishes a chosen event writes it to the topic with its tenant", async () => {
    const res = await create(`kafka-${randomUUID()}`);
    assert.equal(res.status, 201, `creating: ${res.status} ${res.text.slice(0, 200)}`);
    const found = await waitFor(cfg, async () => (written(res.json.id).length ? written(res.json.id) : undefined), { waitMs: cfg.jobsWaitMs });
    assert.ok(found, "the event is not on the topic");
    const [{ key, headers, event }] = found;
    assert.equal(event.specversion, "1.0");
    assert.equal(event.tenantid, a.id);
    assert.match(event.source, /^urn:eolent:module:/);
    assert.ok(event.id && event.time && event.traceparent);
    assert.equal(key, `${a.id}/${res.json.id}`);
    assert.equal(headers?.["content-type"], "application/cloudevents+json");
  });

  test("a change that is refused writes nothing", async () => {
    const before = records(kafka.outTopic).length;
    const res = await request(cfg, { method: "POST", path: collectionPath, principal: "tenantA", body: {} });
    assert.equal(res.status, 400);
    const marker = `kafka-${randomUUID()}`;
    const good = await create(marker);
    assert.ok(await waitFor(cfg, async () => (written(good.json.id).length ? true : undefined), { waitMs: cfg.jobsWaitMs }), "the later change is not on the topic");
    // Other tests may write at the same time, so only records without a subject of a known change are looked for.
    const added = records(kafka.outTopic).slice(before).map((r) => JSON.parse(r.value));
    assert.ok(!added.some((e) => e.type === kafka.eventType && !e.data?.name), "a refused change was written");
  });
});

describe("kafka in", { skip: needs(cfg, "cap:kafkaIn") }, () => {
  const marker = (name) => `${name}-${randomUUID()}`;

  test("a message has its effect in its tenant and in no other", async () => {
    const m = marker("in");
    write(kafka.inTopic, message(m, { tenantid: a.id }));
    assert.ok(await appears(m), "the message had no effect");
    assert.equal(await effects(m, "tenantB"), 0, "another tenant sees the effect");
  });

  test("the same message twice has one effect", async () => {
    const m = marker("twice");
    const one = message(m, { tenantid: a.id });
    write(kafka.inTopic, one);
    write(kafka.inTopic, one);
    await settled(kafka.inTopic, { tenantid: a.id });
    assert.equal(await effects(m), 1);
  });

  test("a message without a tenant on a trusted topic has no effect", async () => {
    const m = marker("notenant");
    write(kafka.inTopic, message(m));
    await settled(kafka.inTopic, { tenantid: a.id });
    assert.equal(await effects(m), 0);
    assert.equal(await effects(m, "tenantB"), 0);
  });

  test("a topic of one tenant refuses a message of another tenant", async () => {
    const m = marker("other");
    write(kafka.tenantTopic, message(m, { tenantid: b.id }));
    await settled(kafka.tenantTopic, {});
    assert.equal(await effects(m, "tenantB"), 0, "the other tenant was written to");
    assert.equal(await effects(m), 0, "the message was moved to the topic's tenant");
  });

  test("a message without a tenant on a tenant's topic is for that tenant", async () => {
    const m = marker("bound");
    write(kafka.tenantTopic, message(m));
    assert.ok(await appears(m), "the message had no effect");
    assert.equal(await effects(m, "tenantB"), 0);
  });

  test("a message cannot pose as the application", async () => {
    const type = marker("type");
    const source = marker("source");
    write(kafka.inTopic, message(type, { tenantid: a.id, type: kafka.eventType }));
    const forms = ["urn:eolent:module:identity", "URN:Eolent:module:identity", "urn:eolent%3Amodule%3Aidentity", "urn%3Aeolent%3Amodule:identity"];
    for (const form of forms) write(kafka.inTopic, message(source, { tenantid: a.id, source: form }));
    await settled(kafka.inTopic, { tenantid: a.id });
    assert.equal(await effects(type), 0, "a type the application publishes was accepted");
    assert.equal(await effects(source), 0, "a source of the application was accepted");
  });

  test("a message whose data is not an object is refused", { skip: needs(cfg, "cap:jobs") }, async () => {
    const before = await handled();
    for (const data of ["text", JSON.stringify({ marker: "as text" }), 5, true, [{ marker: "in a list" }]]) {
      write(kafka.inTopic, message("unused", { tenantid: a.id, data }));
    }
    await settled(kafka.inTopic, { tenantid: a.id });
    assert.equal((await handled()) - before, 1, "only the good message after them is to be handled");
  });

  test("a message with data_base64 is refused", { skip: needs(cfg, "cap:jobs") }, async () => {
    const before = await handled();
    const { data, ...bare } = message("unused", { tenantid: a.id });
    write(kafka.inTopic, { ...bare, data_base64: Buffer.from(JSON.stringify({ marker: "in base64" })).toString("base64") });
    await settled(kafka.inTopic, { tenantid: a.id });
    assert.equal((await handled()) - before, 1, "only the good message after it is to be handled");
  });

  test("a message without data is accepted", { skip: needs(cfg, "cap:jobs") }, async () => {
    const before = await handled();
    const { data, ...bare } = message("unused", { tenantid: a.id });
    write(kafka.inTopic, bare);
    write(kafka.inTopic, message("unused", { tenantid: a.id, data: null }));
    await settled(kafka.inTopic, { tenantid: a.id });
    assert.equal((await handled()) - before, 3, "the two without data and the good message after them are to be handled");
  });
});
