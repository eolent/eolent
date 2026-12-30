// Category: many rows (spec/many-rows.md). Runs when the deployment claims the capability "bulk". The fixtures name an
// entity with bulk and soft delete, and optionally one without soft delete and one with own records. Every test makes
// records of its own.

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { loadConfig, needs, multiOnly } from "../lib/config.mjs";
import { request, waitFor, newTrace } from "../lib/http.mjs";
import { assertProblem } from "../lib/problem.mjs";

const cfg = loadConfig();
// A deployment that does not claim the capability has no such fixtures: the category is skipped, never a crash.
const bk = cfg.fixtures.bulk ?? { collectionPath: "/", record: {}, textProperty: "x", resourceType: "x", change: { property: "x" }, principals: {} };

const fresh = () => `bk${randomUUID().replaceAll("-", "").slice(0, 16)}`;
const one = (kind, id) => `${kind.collectionPath}/${id}`;
const get = (id, { kind = bk, principal = "tenantA" } = {}) => request(cfg, { path: one(kind, id), principal });

async function read(id, options) {
  const res = await get(id, options);
  assert.equal(res.status, 200, `reading the record: ${res.status} ${res.text.slice(0, 200)}`);
  return res.json;
}

async function create(extra = {}, { kind = bk, principal = "tenantA" } = {}) {
  const res = await request(cfg, { method: "POST", path: kind.collectionPath, principal, body: { ...kind.record, [kind.textProperty]: fresh(), ...extra } });
  assert.equal(res.status, 201, `creating a record: ${res.status} ${res.text.slice(0, 300)}`);
  return read(res.json.id, { kind, principal });
}
const some = async (n, options) => {
  const made = [];
  for (let i = 0; i < n; i++) made.push(await create({}, options));
  return made;
};
const items = (records) => records.map((r) => ({ id: r.id, version: r.version }));
const set = (kind = bk) => ({ [kind.change.property]: kind.change.value });

const many = (action, body, { kind = bk, principal = "tenantA", headers = {} } = {}) =>
  request(cfg, { method: "POST", path: `${kind.collectionPath}/actions/${action}`, principal, headers, body });
const deleteMany = (records, options) => many("delete-many", { items: items(records) }, options);
const changeMany = (records, values, options) => many("change-many", { items: items(records), set: values }, options);
const restoreMany = (list, options) => many("restore-many", { items: list }, options);

// The request is done: every record, no error.
function done(res, n) {
  assert.equal(res.status, 200, `${res.status} ${res.text.slice(0, 300)}`);
  assert.deepEqual(res.json.errors, [], "errors");
  assert.equal(res.json.changed, n, "changed");
  assert.equal(res.json.items.length, n, "items");
  return res.json.items;
}

// The request is refused as a whole, with exactly these errors (row, id, code and field).
function refused(res, expected) {
  assert.equal(res.status, 200, `${res.status} ${res.text.slice(0, 300)}`);
  assert.equal(res.json.changed, 0, "changed");
  assert.deepEqual(res.json.items, [], "items of a refused request");
  const shape = ({ row, id, code, field }) => ({ row, id, code, ...(field ? { field } : {}) });
  assert.deepEqual(res.json.errors.map(shape), expected.map(shape));
}

async function unchanged(records, options) {
  for (const r of records) assert.deepEqual(await read(r.id, options), r, "a record was changed by a refused request");
}

async function assertInvalid(res, code, pointer) {
  assertProblem(res, { status: 400, code: "Eolent.Validation" });
  assert.ok(res.json.errors?.some((e) => e.code === code && e.pointer === pointer), `expected ${code} at ${pointer}, got ${JSON.stringify(res.json.errors)}`);
}

async function logged(traceId) {
  const res = await request(cfg, { path: `/api/v1/audit-logs?filter[traceId]=${traceId}&limit=200`, principal: "tenantA" });
  assert.equal(res.status, 200, `reading the audit log: ${res.status}`);
  return res.json.items;
}
// Waits for at least n entries of the request, then a little longer for one too many.
async function entries(traceId, n) {
  assert.ok(await waitFor(cfg, async () => (await logged(traceId)).length >= n), `fewer than ${n} audit entries of the request`);
  await new Promise((r) => setTimeout(r, 300));
  return logged(traceId);
}

describe("many rows", { skip: needs(cfg, "cap:bulk") }, () => {
  test("change-many changes every record and answers the new versions", async () => {
    const made = await some(3);
    const answered = done(await changeMany(made, set()), 3);
    assert.deepEqual(answered.map((i) => i.id), made.map((r) => r.id), "the order of the request");
    for (const [i, r] of made.entries()) {
      const now = await read(r.id);
      assert.equal(now[bk.change.property], bk.change.value);
      assert.equal(now.version, answered[i].version);
      assert.notEqual(now.version, r.version);
      // What set does not carry stays as it was, except what the server sets on a write.
      const byServer = ["version", "updatedAt", bk.change.property, ...(bk.serverProperties ?? [])];
      const rest = (record) => Object.fromEntries(Object.entries(record).filter(([name]) => !byServer.includes(name)));
      assert.deepEqual(rest(now), rest(r));
    }
  });

  test("a record whose values already are those of set counts as changed", async () => {
    const made = await some(2);
    const answered = done(await changeMany(made, set()), 2);
    done(await many("change-many", { items: answered, set: set() }), 2);
  });

  test("delete-many deletes every record and restore-many restores what it answered", async () => {
    const made = await some(2);
    const answered = done(await deleteMany(made), 2);
    assert.deepEqual(answered.map((i) => i.id), made.map((r) => r.id));
    for (const [i, r] of made.entries()) {
      assert.equal((await get(r.id)).status, 404, "a deleted record");
      assert.ok(answered[i].version && answered[i].version !== r.version, "the delete moves the version");
    }
    const restored = done(await restoreMany(answered), 2);
    for (const [i, r] of made.entries()) assert.equal((await read(r.id)).version, restored[i].version);
  });

  test("a stale version among good ones changes nothing", async () => {
    const made = await some(3);
    const res = await request(cfg, {
      method: "PATCH",
      path: one(bk, made[1].id),
      principal: "tenantA",
      headers: { "content-type": "application/merge-patch+json", "if-match": `"${made[1].version}"` },
      body: { [bk.textProperty]: fresh() }
    });
    assert.equal(res.status, 200, `changing one record: ${res.status}`);
    const now = [made[0], await read(made[1].id), made[2]];
    const stale = [{ row: 2, id: made[1].id, code: "Eolent.PreconditionFailed" }];
    refused(await changeMany(made, set()), stale);
    refused(await deleteMany(made), stale);
    await unchanged(now);
  });

  test("a record that a rule refuses among good ones changes nothing", async () => {
    const made = [await create(), await create(bk.lockedRecord)];
    const locked = [{ row: 2, id: made[1].id, code: bk.lockedCode }];
    refused(await changeMany(made, { [bk.textProperty]: fresh() }), locked);
    refused(await deleteMany(made), locked);
    await unchanged(made);
  });

  test("a record that was never there or is deleted is not found, and nothing is changed", async () => {
    const [good, gone] = await some(2);
    const [deleted] = done(await deleteMany([gone]), 1);
    const never = { id: randomUUID(), version: "1" };
    const expected = [
      { row: 2, id: deleted.id, code: "Eolent.NotFound" },
      { row: 3, id: never.id, code: "Eolent.NotFound" }
    ];
    refused(await many("change-many", { items: [...items([good]), deleted, never], set: set() }), expected);
    refused(await many("delete-many", { items: [...items([good]), deleted, never] }), expected);
    await unchanged([good]);
  });

  test("a record of another tenant is not found, and nothing is changed", { skip: multiOnly(cfg) }, async () => {
    const good = await create();
    const theirs = await create({}, { principal: "tenantB" });
    const expected = [{ row: 2, id: theirs.id, code: "Eolent.NotFound" }];
    refused(await changeMany([good, theirs], set()), expected);
    refused(await deleteMany([good, theirs]), expected);
    await unchanged([good]);
    await unchanged([theirs], { principal: "tenantB" });
  });

  test("every wrong record is reported in one answer, by its row", async () => {
    const [good, stale] = await some(2);
    const locked = await create(bk.lockedRecord);
    const never = { id: randomUUID(), version: "1" };
    refused(await many("delete-many", { items: [...items([locked, good]), never, { id: stale.id, version: "999999" }] }), [
      { row: 1, id: locked.id, code: bk.lockedCode },
      { row: 3, id: never.id, code: "Eolent.NotFound" },
      { row: 4, id: stale.id, code: "Eolent.PreconditionFailed" }
    ]);
    await unchanged([good, stale, locked]);
  });

  test("a value that the update refuses is an error of each record, with its field", async () => {
    const made = await some(2);
    refused(
      await changeMany(made, { [bk.textProperty]: null }),
      made.map((r, i) => ({ row: i + 1, id: r.id, code: "Eolent.Validation.Required", field: bk.textProperty }))
    );
    await unchanged(made);
  });

  test("only the listed properties can be changed together", async () => {
    const made = await some(2);
    await assertInvalid(await changeMany(made, { [bk.unlistedProperty]: fresh() }), "Eolent.Validation.UnknownValue", `/set/${bk.unlistedProperty}`);
    await unchanged(made);
  });

  test("a request that is wrong as a whole does nothing", async () => {
    const made = await some(2);
    const [a, b] = items(made);
    await assertInvalid(await many("delete-many", { items: [] }), "Eolent.Validation.Required", "/items");
    await assertInvalid(await many("delete-many", { items: [a, { id: b.id }] }), "Eolent.Validation.Required", "/items/1/version");
    await assertInvalid(await many("delete-many", { items: [a, b, a] }), "Eolent.Validation.Duplicate", "/items/2/id");
    await assertInvalid(await many("change-many", { items: [a, b], set: {} }), "Eolent.Validation.Required", "/set");
    await unchanged(made);
  });

  test("more records than the limit are refused", async () => {
    const list = (n) => Array.from({ length: n }, () => ({ id: randomUUID(), version: "1" }));
    const limit = bk.limit ?? 200;
    await assertInvalid(await many("delete-many", { items: list(limit + 1) }), "Eolent.Validation.OutOfRange", "/items");
    const res = await many("delete-many", { items: list(limit) });
    assert.equal(res.status, 200, `exactly the limit: ${res.status}`);
    assert.equal(res.json.errors.length, limit);
  });

  test("the permission for many is needed", { skip: needs(cfg, "bk.noMany") }, async () => {
    const made = await some(2);
    const as = { principal: "bk.noMany" };
    assertProblem(await deleteMany(made, as), { status: 403, code: "Eolent.Forbidden" });
    assertProblem(await changeMany(made, set(), as), { status: 403, code: "Eolent.Forbidden" });
    await unchanged(made);
  });

  test("the permission of the operation for one record is needed", { skip: needs(cfg, "bk.noSingle") }, async () => {
    const made = await some(2);
    const as = { principal: "bk.noSingle" };
    assertProblem(await deleteMany(made, as), { status: 403, code: "Eolent.Forbidden" });
    assertProblem(await changeMany(made, set(), as), { status: 403, code: "Eolent.Forbidden" });
    await unchanged(made);
  });

  test("a caller who may delete and not restore is refused the restore", { skip: needs(cfg, "bk.noRestore") }, async () => {
    const made = await some(2);
    const answered = done(await deleteMany(made, { principal: "bk.noRestore" }), 2);
    assertProblem(await restoreMany(answered, { principal: "bk.noRestore" }), { status: 403, code: "Eolent.Forbidden" });
    assert.equal((await get(made[0].id)).status, 404);
  });

  test("an undo after one of the records was restored restores nothing", async () => {
    const made = await some(2);
    const answered = done(await deleteMany(made), 2);
    const res = await request(cfg, { method: "POST", path: `${one(bk, made[0].id)}/actions/restore`, principal: "tenantA" });
    assert.equal(res.status, 200, `restoring one record: ${res.status}`);
    refused(await restoreMany(answered), [{ row: 1, id: made[0].id, code: "Eolent.NotFound" }]);
    assert.equal((await get(made[1].id)).status, 404, "nothing is restored");
  });

  test("an undo after one of the records was restored and deleted again restores nothing", async () => {
    const made = await some(2);
    const answered = done(await deleteMany(made), 2);
    const res = await request(cfg, { method: "POST", path: `${one(bk, made[0].id)}/actions/restore`, principal: "tenantA" });
    assert.equal(res.status, 200, `restoring one record: ${res.status}`);
    const again = await request(cfg, { method: "DELETE", path: one(bk, made[0].id), principal: "tenantA", headers: { "if-match": `"${(await read(made[0].id)).version}"` } });
    assert.equal(again.status, 204, `deleting it again: ${again.status}`);
    refused(await restoreMany(answered), [{ row: 1, id: made[0].id, code: "Eolent.PreconditionFailed" }]);
    assert.equal((await get(made[1].id)).status, 404, "nothing is restored");
  });

  test("each record has its audit entry and there is one action entry with the count", { skip: needs(cfg, "cap:audit") }, async () => {
    const made = await some(2);
    const run = async (kind, action, send) => {
      const { traceId, header: traceparent } = newTrace();
      const answered = done(await send({ headers: { traceparent } }), 2);
      const found = await entries(traceId, 3);
      assert.equal(found.length, 3, `entries of ${action}`);
      const actions = found.filter((e) => e.kind === "action");
      assert.equal(actions.length, 1, "action entries");
      assert.equal(actions[0].action, action);
      assert.equal(actions[0].resource.type, bk.resourceType);
      assert.equal(actions[0].resource.id, undefined);
      assert.equal(actions[0].count, 2);
      const records = found.filter((e) => e.kind !== "action");
      assert.deepEqual(records.map((e) => [e.kind, e.resource.type, e.resource.id]).sort(), made.map((r) => [kind, bk.resourceType, r.id]).sort());
      assert.ok(records.every((e) => e.operation === actions[0].operation), "the entries have the operation of the collection action");
      return answered;
    };
    const changed = await run("update", "change-many", (o) => changeMany(made, set(), o));
    const deleted = await run("delete", "delete-many", (o) => many("delete-many", { items: changed }, o));
    await run("restore", "restore-many", (o) => restoreMany(deleted, o));
  });

  test("a refused request writes no audit entry of a change", { skip: needs(cfg, "cap:audit") }, async () => {
    const made = [await create(), await create(bk.lockedRecord)];
    const { traceId, header: traceparent } = newTrace();
    refused(await deleteMany(made, { headers: { traceparent } }), [{ row: 2, id: made[1].id, code: bk.lockedCode }]);
    await new Promise((r) => setTimeout(r, 500));
    assert.deepEqual(await logged(traceId), []);
  });

  test("the same Idempotency-Key does it once", async () => {
    const made = await some(2);
    const headers = { "idempotency-key": randomUUID() };
    const first = await changeMany(made, set(), { headers });
    done(first, 2);
    const second = await changeMany(made, set(), { headers });
    assert.deepEqual(second.json, first.json);
    for (const [i, r] of made.entries()) assert.equal((await read(r.id)).version, first.json.items[i].version);
  });

  test("records without soft delete are removed for good", { skip: bk.plain ? false : "no bulk.plain fixtures" }, async () => {
    const kind = bk.plain;
    const made = await some(2, { kind });
    const answered = done(await deleteMany(made, { kind }), 2);
    assert.deepEqual(answered, made.map((r) => ({ id: r.id })), "a record removed for good has no version");
    for (const r of made) assert.equal((await get(r.id, { kind })).status, 404);
  });

  test("a record that the caller cannot write answers as one that is not there", { skip: needs(cfg, "bk.owner") }, async () => {
    const kind = bk.owned;
    const theirs = await create({}, { kind, principal: "bk.owner" });
    for (const principal of ["bk.other", "bk.auditor"]) {
      const mine = await create({}, { kind, principal });
      const expected = [{ row: 2, id: theirs.id, code: "Eolent.NotFound" }];
      refused(await changeMany([mine, theirs], set(kind), { kind, principal }), expected);
      refused(await deleteMany([mine, theirs], { kind, principal }), expected);
      await unchanged([mine], { kind, principal });
    }
    await unchanged([theirs], { kind, principal: "bk.owner" });
  });
});
