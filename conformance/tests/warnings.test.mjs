// Category: warnings (spec/warnings.md). Runs when the deployment claims the capability "warnings". The fixtures name
// an entity whose module warns: of a name that another record has, of a second thing and of a delete. Every test makes
// records of its own.

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { loadConfig, needs } from "../lib/config.mjs";
import { request, waitFor, newTrace } from "../lib/http.mjs";
import { assertProblem } from "../lib/problem.mjs";

const cfg = loadConfig();
// A deployment that does not claim the capability has no such fixtures: the category is skipped, never a crash.
const wr = cfg.fixtures.warnings ?? { collectionPath: "/", record: {}, nameProperty: "x", namesake: {}, second: {}, error: {}, onDelete: {}, principals: {} };

const fresh = () => `wr${randomUUID().replaceAll("-", "").slice(0, 16)}`;
const one = (id) => `${wr.collectionPath}/${id}`;
const body = (name, extra = {}) => ({ ...wr.record, [wr.nameProperty]: name, ...extra });
const confirm = (...keys) => (keys.length ? { "eolent-confirm": keys.join(", ") } : {});

const post = (values, { principal = "tenantA", keys = [], headers = {} } = {}) =>
  request(cfg, { method: "POST", path: wr.collectionPath, principal, body: values, headers: { ...confirm(...keys), ...headers } });
const patch = (record, values, { principal = "tenantA", keys = [], headers = {} } = {}) =>
  request(cfg, {
    method: "PATCH",
    path: one(record.id),
    principal,
    body: values,
    headers: { "content-type": "application/merge-patch+json", "if-match": `"${record.version}"`, ...confirm(...keys), ...headers }
  });
const remove = (record, { principal = "tenantA", keys = [], headers = {} } = {}) =>
  request(cfg, { method: "DELETE", path: one(record.id), principal, headers: { "if-match": `"${record.version}"`, ...confirm(...keys), ...headers } });
const get = (id) => request(cfg, { path: one(id), principal: "tenantA" });

async function read(id) {
  const res = await get(id);
  assert.equal(res.status, 200, `reading the record: ${res.status}`);
  return res.json;
}

async function create(values) {
  const res = await post(values);
  assert.equal(res.status, 201, `creating a record: ${res.status} ${res.text.slice(0, 300)}`);
  return read(res.json.id);
}

// A name that another record already has.
async function taken() {
  const name = fresh();
  await create(body(name));
  return name;
}

// The answer is a refusal whose items are exactly these; returns the keys, undefined for an error.
function refused(res, expected) {
  assertProblem(res, { status: 400, code: "Eolent.Validation" });
  const items = res.json.errors ?? [];
  assert.deepEqual(items.map((e) => e.code).sort(), expected.map((e) => e.code).sort(), `items ${JSON.stringify(items)}`);
  return expected.map((want) => {
    const item = items.find((e) => e.code === want.code);
    assert.ok(item, `no item ${want.code}`);
    if (want.pointer) assert.equal(item.pointer, want.pointer);
    if (want.key === false) assert.equal(item.confirm, undefined, `${want.code} cannot be confirmed`);
    else assert.match(item.confirm ?? "", /^[!-+\--~]{1,200}$/, `${want.code} has no key`);
    return item.confirm;
  });
}
const namesake = () => ({ ...wr.namesake });

async function logged(traceId) {
  const res = await request(cfg, { path: `/api/v1/audit-logs?filter[traceId]=${traceId}&limit=200`, principal: "tenantA" });
  assert.equal(res.status, 200, `reading the audit log: ${res.status}`);
  return res.json.items;
}
async function entry(traceId) {
  assert.ok(await waitFor(cfg, async () => (await logged(traceId)).length >= 1), "no audit entry of the request");
  const [found, ...more] = await logged(traceId);
  assert.equal(more.length, 0, "one entry of the request");
  return found;
}

describe("warnings", { skip: needs(cfg, "cap:warnings") }, () => {
  test("a warning refuses the request, carries a key and writes nothing", async () => {
    const name = await taken();
    const record = await create(body(fresh()));
    refused(await patch(record, { [wr.nameProperty]: name }), [namesake()]);
    assert.deepEqual(await read(record.id), record, "a refused request changed the record");
    // A refused create leaves nothing either: the name then has as many records as before, so the key stays.
    const [first] = refused(await post(body(name)), [namesake()]);
    const [second] = refused(await post(body(name)), [namesake()]);
    assert.equal(second, first, "the same facts give the same key");
  });

  test("the request sent again with the key is done", async () => {
    const name = await taken();
    const [key] = refused(await post(body(name)), [namesake()]);
    const res = await post(body(name), { keys: [key] });
    assert.equal(res.status, 201, `create with the key: ${res.status} ${res.text.slice(0, 300)}`);
    const record = await create(body(fresh()));
    const [again] = refused(await patch(record, { [wr.nameProperty]: name }), [namesake()]);
    const changed = await patch(record, { [wr.nameProperty]: name }, { keys: [again] });
    assert.equal(changed.status, 200, `update with the key: ${changed.status}`);
    assert.equal((await read(record.id))[wr.nameProperty], name);
  });

  test("a key that was not asked for does not pass", async () => {
    const name = await taken();
    refused(await post(body(name), { keys: [randomUUID()] }), [namesake()]);
  });

  test("another record of the name between the two requests is asked again", async () => {
    const name = await taken();
    const [key] = refused(await post(body(name)), [namesake()]);
    const [other] = refused(await post(body(name)), [namesake()]);
    assert.equal((await post(body(name), { keys: [other] })).status, 201);
    const [next] = refused(await post(body(name), { keys: [key] }), [namesake()]);
    assert.notEqual(next, key);
  });

  test("another value typed is asked again", async () => {
    const [name, other] = [await taken(), await taken()];
    const [key] = refused(await post(body(name)), [namesake()]);
    refused(await post(body(other), { keys: [key] }), [namesake()]);
  });

  test("the key of one record does not pass for another", async () => {
    const name = await taken();
    const [a, b] = [await create(body(fresh())), await create(body(fresh()))];
    const [key] = refused(await patch(a, { [wr.nameProperty]: name }), [namesake()]);
    refused(await patch(b, { [wr.nameProperty]: name }, { keys: [key] }), [namesake()]);
  });

  test("several warnings come together and each needs its own key", async () => {
    const name = await taken();
    const values = body(name, wr.second.values);
    const [a, b] = refused(await post(values), [namesake(), wr.second]);
    assert.notEqual(a, b);
    refused(await post(values, { keys: [a] }), [wr.second]);
    refused(await post(values, { keys: [b] }), [namesake()]);
    assert.equal((await post(values, { keys: [a, b] })).status, 201);
  });

  test("an error beside a warning: both are reported, and only the warning has a key", async () => {
    const name = await taken();
    const values = body(name, wr.error.values);
    const error = { ...wr.error, key: false };
    const [key] = refused(await post(values), [namesake(), error]);
    refused(await post(values, { keys: [key] }), [error]);
  });

  test("without the permission of the warning there is no key, and a key of another does not pass", { skip: needs(cfg, "wr.noConfirm") }, async () => {
    const name = await taken();
    const without = { ...wr.namesake, key: false };
    refused(await post(body(name), { principal: "wr.noConfirm" }), [without]);
    const [key] = refused(await post(body(name)), [namesake()]);
    refused(await post(body(name), { principal: "wr.noConfirm", keys: [key] }), [without]);
  });

  test("a delete is confirmed by the header", async () => {
    const record = await create(body(fresh(), wr.onDelete.values));
    const [key] = refused(await remove(record), [{ code: wr.onDelete.code }]);
    await read(record.id);
    const res = await remove(record, { keys: [key] });
    assert.equal(res.status, 204, `delete with the key: ${res.status} ${res.text.slice(0, 200)}`);
    assert.equal((await get(record.id)).status, 404);
  });

  test("a stale version is refused even with the key", async () => {
    const name = await taken();
    const record = await create(body(fresh()));
    const [key] = refused(await patch(record, { [wr.nameProperty]: name }), [namesake()]);
    const res = await patch(record, { [wr.nameProperty]: name }, { keys: [key], headers: { "if-match": '"999999"' } });
    assertProblem(res, { status: 412, code: "Eolent.PreconditionFailed" });
  });

  test("the audit entry lists what was confirmed and nothing else", { skip: needs(cfg, "cap:audit") }, async () => {
    const name = await taken();
    const [key] = refused(await post(body(name)), [namesake()]);
    const { traceId, header } = newTrace();
    const res = await post(body(name), { keys: [key, randomUUID()], headers: { traceparent: header } });
    assert.equal(res.status, 201);
    assert.deepEqual((await entry(traceId)).confirmed, [{ code: wr.namesake.code }]);
    const plain = newTrace();
    assert.equal((await post(body(fresh()), { headers: { traceparent: plain.header } })).status, 201);
    assert.equal((await entry(plain.traceId)).confirmed, undefined);
  });

  test("the header is part of the request for Idempotency-Key", async () => {
    const name = await taken();
    const [key] = refused(await post(body(name)), [namesake()]);
    const headers = { "idempotency-key": randomUUID() };
    const first = await post(body(name), { keys: [key], headers });
    assert.equal(first.status, 201);
    assert.deepEqual((await post(body(name), { keys: [key], headers })).json, first.json);
    assertProblem(await post(body(name), { headers }), { status: 422 });
  });

  test("a warning in an import is an error of its row, without a key", { skip: wr.import ? false : "no warnings.import fixtures" }, async () => {
    const name = await taken();
    const [key] = refused(await post(body(name)), [namesake()]);
    const res = await request(cfg, {
      method: "POST",
      path: `${wr.collectionPath}/actions/import`,
      principal: "tenantA",
      headers: confirm(key),
      body: { dryRun: false, rows: [body(fresh()), body(name)] }
    });
    assert.equal(res.status, 200, `the import: ${res.status}`);
    assert.equal(res.json.created, 0);
    assert.deepEqual(res.json.errors.map((e) => [e.row, e.code, e.confirm]), [[2, wr.namesake.code, undefined]]);
  });

  test("a warning in a delete of many records is an error of its row, without a key", { skip: wr.deleteMany ? false : "no warnings.deleteMany fixtures" }, async () => {
    const records = [await create(body(fresh())), await create(body(fresh(), wr.onDelete.values))];
    const [key] = refused(await remove(records[1]), [{ code: wr.onDelete.code }]);
    const res = await request(cfg, {
      method: "POST",
      path: `${wr.collectionPath}/actions/delete-many`,
      principal: "tenantA",
      headers: confirm(key),
      body: { items: records.map((r) => ({ id: r.id, version: r.version })) }
    });
    assert.equal(res.status, 200, `delete-many: ${res.status}`);
    assert.equal(res.json.changed, 0);
    assert.deepEqual(res.json.errors.map((e) => [e.row, e.code, e.confirm]), [[2, wr.onDelete.code, undefined]]);
    for (const r of records) await read(r.id);
  });
});
