// Category: history (spec/history.md). Runs when the deployment claims the capability "history". The fixtures name an
// entity with history, soft delete and a sensitive property, and optionally a linked record, lines, an entity without
// soft delete and one with own records. Every test makes records of its own.

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { loadConfig, needs, multiOnly } from "../lib/config.mjs";
import { request, waitFor, newTrace } from "../lib/http.mjs";
import { assertProblem } from "../lib/problem.mjs";

const cfg = loadConfig();
// A deployment that does not claim the capability has no such fixtures: the category is skipped, never a crash.
const hs = cfg.fixtures.history ?? { collectionPath: "/", record: {}, textProperty: "x", resourceType: "x", sensitiveProperty: "x", actorName: "x", principals: {} };

const fresh = () => `hs${randomUUID().replaceAll("-", "").slice(0, 16)}`;
const one = (kind, id) => `${kind.collectionPath}/${id}`;
const historyPath = (kind, id) => `${one(kind, id)}/history`;

async function read(id, { kind = hs, principal = "tenantA" } = {}) {
  const res = await request(cfg, { path: one(kind, id), principal });
  assert.equal(res.status, 200, `reading the record: ${res.status} ${res.text.slice(0, 200)}`);
  return res.json;
}

async function create(extra = {}, { kind = hs, principal = "tenantA" } = {}) {
  const res = await request(cfg, { method: "POST", path: kind.collectionPath, principal, body: { ...kind.record, [kind.textProperty]: fresh(), ...extra } });
  assert.equal(res.status, 201, `creating a record: ${res.status} ${res.text.slice(0, 300)}`);
  return read(res.json.id, { kind, principal });
}

const patch = (record, value, { kind = hs, principal = "tenantA", headers = {} } = {}) =>
  request(cfg, {
    method: "PATCH",
    path: one(kind, record.id),
    principal,
    headers: { "content-type": "application/merge-patch+json", "if-match": `"${record.version}"`, ...headers },
    body: value
  });

async function change(record, value, options) {
  const res = await patch(record, value, options);
  assert.equal(res.status, 200, `updating the record: ${res.status} ${res.text.slice(0, 300)}`);
  return read(record.id, options);
}

async function remove(record, { kind = hs, principal = "tenantA" } = {}) {
  const res = await request(cfg, { method: "DELETE", path: one(kind, record.id), principal, headers: { "if-match": `"${record.version}"` } });
  assert.equal(res.status, 204, `deleting: ${res.status} ${res.text.slice(0, 200)}`);
}

const get = (id, { kind = hs, principal = "tenantA", query = "" } = {}) => request(cfg, { path: `${historyPath(kind, id)}${query}`, principal });

async function page(id, options) {
  const res = await get(id, options);
  assert.equal(res.status, 200, `the history: ${res.status} ${res.text.slice(0, 300)}`);
  assert.ok(Array.isArray(res.json.items), "the history has no items array");
  return res.json;
}

async function all(id, options = {}) {
  const items = [];
  let cursor;
  for (let i = 0; i < 50; i++) {
    const answer = await page(id, { ...options, query: `?limit=200${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}` });
    items.push(...answer.items);
    cursor = answer.nextCursor;
    if (!cursor) return items;
  }
  assert.fail("the history does not end");
}

// The whole history once it has at least n entries: the log is written after the change.
async function history(id, n, options) {
  assert.ok(await waitFor(cfg, async () => (await all(id, options)).length >= n), `fewer than ${n} entries in the history`);
  await new Promise((r) => setTimeout(r, 300));
  return all(id, options);
}

const changeOf = (entry, property) => (entry?.changes ?? []).find((c) => c.path === `/${property}`);
const notFound = (res) => assertProblem(res, { status: 404, code: "Eolent.NotFound" });
const forbidden = (res) => assertProblem(res, { status: 403, code: "Eolent.Forbidden" });
const ALLOWED = new Set(["id", "occurredAt", "actor", "onBehalfOf", "kind", "action", "resource", "parent", "changes", "changesTruncated", "count"]);
const ACTOR = new Set(["type", "id", "level", "name"]);
const me = async (principal) => (await request(cfg, { path: "/api/v1/me/access", principal })).json.userId;

describe("history", { skip: needs(cfg, "cap:history") }, () => {
  test("the history shows what was done to a record, newest first, with old and new values", async () => {
    const made = await create();
    const value = fresh();
    const changed = await change(made, { [hs.textProperty]: value });
    const last = fresh();
    await change(changed, { [hs.textProperty]: last });
    const entries = await history(made.id, 3);
    assert.deepEqual(entries.map((e) => e.kind), ["update", "update", "create"]);
    const times = entries.map((e) => Date.parse(e.occurredAt));
    assert.deepEqual(times, [...times].sort((a, b) => b - a), "not newest first");
    assert.deepEqual([changeOf(entries[0], hs.textProperty)?.old, changeOf(entries[0], hs.textProperty)?.new], [value, last]);
    assert.deepEqual([changeOf(entries[1], hs.textProperty)?.old, changeOf(entries[1], hs.textProperty)?.new], [made[hs.textProperty], value]);
    for (const e of entries) assert.deepEqual(e.resource, { type: hs.resourceType, id: made.id });
    const userId = await me("tenantA");
    for (const e of entries) assert.equal(e.actor.id, userId, "the entry does not say who");
  });

  test("an entry has what a history shows and nothing else", async () => {
    const made = await create();
    await change(made, { [hs.textProperty]: fresh() });
    for (const e of await history(made.id, 2)) {
      assert.deepEqual(Object.keys(e).filter((k) => !ALLOWED.has(k)), [], "an entry has a property a history does not show");
      assert.deepEqual(Object.keys(e.actor).filter((k) => !ACTOR.has(k)), []);
    }
  });

  test("only the changes of that record are in it: no other record, no read and no refused attempt", { skip: needs(cfg, "hs.noHistory") }, async () => {
    const other = await create();
    const made = await create();
    await change(other, { [hs.textProperty]: fresh() });
    await read(made.id);
    forbidden(await patch(made, { [hs.textProperty]: fresh() }, { principal: "hs.noHistory" }));
    // A change after them is waited for, so that their entries had the time to arrive.
    await change(made, { [hs.textProperty]: fresh() });
    const entries = await history(made.id, 2);
    assert.deepEqual(entries.map((e) => `${e.resource.id} ${e.kind}`), [`${made.id} update`, `${made.id} create`]);
  });

  test("the history is paged by a cursor, twenty entries to a page", async () => {
    let record = await create();
    for (let i = 0; i < 22; i++) record = await change(record, { [hs.textProperty]: fresh() });
    const whole = await history(record.id, 23);
    assert.equal(whole.length, 23);
    const first = await page(record.id);
    assert.equal(first.items.length, 20, "not twenty entries by default");
    assert.ok(first.nextCursor, "no cursor for the rest");
    const rest = await page(record.id, { query: `?cursor=${encodeURIComponent(first.nextCursor)}` });
    assert.equal(rest.nextCursor, null);
    assert.deepEqual([...first.items, ...rest.items].map((e) => e.id), whole.map((e) => e.id), "the pages do not make the whole history");
    assert.equal((await page(record.id, { query: "?limit=2" })).items.length, 2);
  });

  test("the query takes a limit and a cursor only", async () => {
    const made = await create();
    for (const query of ["?limit=0", "?limit=201", "?sort=occurredAt", "?filter[kind]=create", "?q=a"]) {
      const res = await get(made.id, { query });
      assertProblem(res, { status: 400, code: "Eolent.Validation" });
    }
  });

  test("a sensitive value is never in the history", async () => {
    const [first, second] = [fresh(), fresh()];
    const made = await create({ [hs.sensitiveProperty]: first });
    await change(made, { [hs.sensitiveProperty]: second });
    const entries = await history(made.id, 2);
    const item = changeOf(entries[0], hs.sensitiveProperty);
    assert.ok(item, "the history does not say that the sensitive property changed");
    assert.equal(item.redacted, true);
    const text = JSON.stringify(entries);
    assert.ok(!text.includes(first) && !text.includes(second), "a sensitive value is in the history");
  });

  test("the history needs no permission of the audit log", { skip: needs(cfg, "hs.reader") }, async () => {
    const made = await create();
    forbidden(await request(cfg, { path: "/api/v1/audit-logs", principal: "hs.reader" }));
    assert.equal((await history(made.id, 1, { principal: "hs.reader" })).length, 1);
  });

  test("without the history permission or the read permission it is refused", { skip: needs(cfg, "hs.noHistory", "hs.noRead") }, async () => {
    const made = await create();
    forbidden(await get(made.id, { principal: "hs.noHistory" }));
    forbidden(await get(made.id, { principal: "hs.noRead" }));
    forbidden(await get(randomUUID(), { principal: "hs.noHistory" }));
  });

  test("a record that was never there is 404", async () => {
    notFound(await get(randomUUID()));
  });

  test("a record of another tenant is 404", { skip: multiOnly(cfg) || needs(cfg, "tenantB") }, async () => {
    const made = await create();
    await history(made.id, 1);
    notFound(await get(made.id, { principal: "tenantB" }));
  });

  test("a person is named to a caller who may see names", async () => {
    const made = await create();
    const [entry] = await history(made.id, 1);
    assert.equal(entry.actor.name, hs.actorName);
  });

  test("a caller who may not see names gets the id alone", { skip: needs(cfg, "hs.noNames") }, async () => {
    const made = await create();
    const [entry] = await history(made.id, 1, { principal: "hs.noNames" });
    assert.equal(entry.actor.id, await me("tenantA"));
    assert.equal(entry.actor.name, undefined, "a name is given to a caller who may not see names");
  });

  test("a linked record is named to a caller who may see it", { skip: !hs.reference && "the fixtures name no linked record" }, async () => {
    const ref = hs.reference;
    const linked = async () => {
      const name = fresh();
      const res = await request(cfg, { method: "POST", path: ref.collectionPath, principal: "tenantA", body: { ...ref.createBody, [ref.nameProperty]: name } });
      assert.equal(res.status, 201, `creating a linked record: ${res.status}`);
      return { id: res.json.id, name };
    };
    const [a, b] = [await linked(), await linked()];
    const made = await create({ [ref.idProperty]: a.id });
    await change(made, { [ref.idProperty]: b.id });
    const item = changeOf((await history(made.id, 2))[0], ref.idProperty);
    assert.deepEqual([item?.old, item?.new, item?.oldName, item?.newName], [a.id, b.id, a.name, b.name]);
    if (!cfg.tokens["hs.noReference"]) return;
    const blind = changeOf((await history(made.id, 2, { principal: "hs.noReference" }))[0], ref.idProperty);
    assert.deepEqual([blind?.old, blind?.new, blind?.oldName, blind?.newName], [a.id, b.id, undefined, undefined], "a name is given to a caller who may not see the linked record");
  });

  test("a deleted record has no history until it is restored", { skip: needs(cfg, "hs.reader") }, async () => {
    const made = await create();
    await history(made.id, 1);
    await remove(made);
    // tenantA may restore the record and gets no more than anybody else.
    notFound(await get(made.id));
    notFound(await get(made.id, { principal: "hs.reader" }));
    const res = await request(cfg, { method: "POST", path: `${one(hs, made.id)}/actions/restore`, principal: "tenantA" });
    assert.equal(res.status, 200, `restore: ${res.status}`);
    assert.deepEqual((await history(made.id, 3, { principal: "hs.reader" })).map((e) => e.kind), ["restore", "delete", "create"]);
  });

  test("a record deleted for good has no history", { skip: !hs.plain && "the fixtures name no entity without soft delete" }, async () => {
    const kind = hs.plain;
    const made = await create({}, { kind });
    await history(made.id, 1, { kind });
    await remove(made, { kind });
    notFound(await get(made.id, { kind }));
  });

  test("the changes of lines are in the history of their record", { skip: !hs.lines && "the fixtures name no lines" }, async () => {
    const { line, textProperty, resourceType } = hs.lines ?? {};
    const a = () => ({ ...line, [textProperty]: fresh() });
    const other = await create({ lines: [a()] });
    const made = await create({ lines: [a(), a()] });
    const [kept, removed] = made.lines;
    const value = fresh();
    await change(made, { lines: [{ ...kept, [textProperty]: value }] });
    const entries = await history(made.id, 6);
    const ofLines = entries.filter((e) => e.resource.type === resourceType);
    assert.deepEqual(
      ofLines.map((e) => `${e.resource.id} ${e.kind}`).sort(),
      [`${kept.id} create`, `${kept.id} update`, `${removed.id} create`, `${removed.id} delete`].sort()
    );
    for (const e of ofLines) assert.deepEqual(e.parent, { type: hs.resourceType, id: made.id }, "an entry of a line does not name its record");
    for (const e of entries.filter((x) => x.resource.type !== resourceType)) assert.equal(e.parent, undefined);
    assert.equal(changeOf(ofLines.find((e) => e.kind === "update"), textProperty)?.new, value);
    assert.ok(!entries.some((e) => e.resource.id === other.id || e.resource.id === other.lines[0].id), "another record's lines are in it");
  });

  describe("history of own records", { skip: (!hs.owned && "the fixtures name no entity with own records") || needs(cfg, "hs.owner", "hs.other") }, () => {
    const kind = hs.owned ?? {};

    test("the owner of a record reads its history without readAll", async () => {
      const made = await create({}, { kind, principal: "hs.owner" });
      await change(made, { [kind.textProperty]: fresh() }, { kind });
      const entries = await history(made.id, 2, { kind, principal: "hs.owner" });
      assert.deepEqual(entries.map((e) => e.kind), ["update", "create"], "the change of another person is not in it");
    });

    test("the history of another person's record is 404", async () => {
      const made = await create({}, { kind, principal: "hs.owner" });
      await history(made.id, 1, { kind });
      notFound(await get(made.id, { kind, principal: "hs.other" }));
    });
  });
});
