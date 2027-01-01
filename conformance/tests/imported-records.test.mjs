// Category: records over several tables (ADR 0018, decisions 13, 14 and 18). Runs when the deployment claims
// importedRecords: two imported entities over one root and its parts, and a read-only entity over the root, such as the
// parties of the sample shop (fixtures/sample-shop), bound to tenant A.

import { test, describe, before } from "node:test";
import assert from "node:assert/strict";
import { execSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { loadConfig, needs } from "../lib/config.mjs";
import { request, listAll, waitFor } from "../lib/http.mjs";
import { assertProblem } from "../lib/problem.mjs";
import { uuidRe, fill, newMarker } from "../lib/imported.mjs";

const cfg = loadConfig();
const skip = needs(cfg, "cap:importedRecords");
const rec = skip ? undefined : cfg.fixtures.importedRecords;
const merge = { "content-type": "application/merge-patch+json" };

const bySql = () => !cfg.recordsSqlCommand && `not available in this run: ${rec?.commandEnv}`;
const withVersions = () => needs(cfg, "cap:concurrency");

// Runs one statement the way the other application would write.
function sql(statement) {
  execSync(cfg.recordsSqlCommand, { input: statement, stdio: ["pipe", "ignore", "pipe"], timeout: cfg.timeoutMs, env: process.env });
}

const get = (path) => request(cfg, { path, principal: "tenantA" });
const post = (path, body) => request(cfg, { method: "POST", path, principal: "tenantA", body });
const patch = (path, body, etag) => request(cfg, { method: "PATCH", path, principal: "tenantA", body, headers: { ...merge, ...(etag ? { "if-match": etag } : {}) } });

async function create(entity, marker = newMarker()) {
  const res = await post(entity.collectionPath, fill(entity.createBody, { marker }));
  assert.equal(res.status, 201, `creating in ${entity.collectionPath} failed: ${res.status} ${res.text.slice(0, 200)}`);
  assert.match(String(res.json?.id), uuidRe);
  return res.json;
}

async function read(path) {
  const res = await get(path);
  assert.equal(res.status, 200, `GET ${path}: ${res.status} ${res.text.slice(0, 200)}`);
  return { row: res.json, etag: res.headers.get("etag") };
}

// Every value of the name property in a list, to see that nothing was written.
async function names(path) {
  const { items, truncated } = await listAll(cfg, path, "tenantA");
  assert.ok(!truncated, "the list has more pages than the runner reads");
  return items.map((i) => i[rec.entity.nameProperty]);
}

function assertRefusedProperty(res, property) {
  const p = assertProblem(res, { status: 400, code: "Eolent.Validation" });
  assert.ok(p.errors?.some((e) => e.pointer === `/${property}`), `the refusal must name /${property}: ${res.text.slice(0, 200)}`);
}

describe("records over several tables", { skip }, () => {
  let path;
  let second;
  let root;

  before(() => {
    path = rec.entity.collectionPath;
    second = rec.secondEntity.collectionPath;
    root = rec.rootEntity.collectionPath;
  });

  test("a record is created and read as one, with one identifier", async () => {
    const body = fill(rec.entity.createBody, { marker: newMarker() });
    const res = await post(path, body);
    assert.equal(res.status, 201, `creating in ${path} failed: ${res.status} ${res.text.slice(0, 200)}`);
    const { row } = await read(`${path}/${res.json.id}`);
    for (const [k, v] of Object.entries(body)) assert.equal(row[k], v, `the property "${k}" of the record`);
    assert.ok(!(rec.entity.tableKey in row), "the key that the tables share must not appear in the API");
    const party = await read(`${root}/${row.id}`);
    assert.equal(party.row[rec.entity.nameProperty], row[rec.entity.nameProperty], "the root has the record's identifier");
    const listed = (await listAll(cfg, path, "tenantA")).items.filter((i) => i.id === row.id);
    assert.equal(listed.length, 1, "the record is one item of the list");
  });

  test("a root row without the entity's part is not shown", async () => {
    const supplier = await create(rec.secondEntity);
    await read(`${root}/${supplier.id}`);
    assertProblem(await get(`${path}/${supplier.id}`), { status: 404, code: "Eolent.NotFound" });
    assertProblem(await patch(`${path}/${supplier.id}`, fill(rec.entity.updateBody, { marker: newMarker() }), '"1"'), { status: 404, code: "Eolent.NotFound" });
    const bare = rec.rootEntity.rowWithoutPart;
    assert.ok((await names(root)).includes(bare), `the root row "${bare}" of the seed data is missing`);
    for (const p of [path, second]) assert.ok(!(await names(p)).includes(bare), `${p} shows a root row without its part`);
  });

  test("two entities on one root share the identifier and the root's values", { skip: bySql() }, async () => {
    const row = await create(rec.entity);
    assertProblem(await get(`${second}/${row.id}`), { status: 404, code: "Eolent.NotFound" });
    sql(fill(rec.secondEntity.addPart, { id: row.id }));
    const other = await read(`${second}/${row.id}`);
    assert.equal(other.row.id, row.id);
    assert.equal(other.row[rec.entity.nameProperty], row[rec.entity.nameProperty]);
    const name = `changed by the second entity ${newMarker()}`;
    const res = await patch(`${second}/${row.id}`, { [rec.entity.nameProperty]: name }, other.etag);
    assert.equal(res.status, 200, `${res.status} ${res.text.slice(0, 200)}`);
    assert.equal((await read(`${path}/${row.id}`)).row[rec.entity.nameProperty], name);
  });

  test("an update changes the record and keeps its identifier", async () => {
    const row = await create(rec.entity);
    const before = await read(`${path}/${row.id}`);
    const body = fill(rec.entity.updateBody, { marker: newMarker() });
    const res = await patch(`${path}/${row.id}`, body, before.etag);
    assert.equal(res.status, 200, `${res.status} ${res.text.slice(0, 200)}`);
    const after = await read(`${path}/${row.id}`);
    assert.equal(after.row.id, row.id);
    for (const [k, v] of Object.entries(body)) assert.equal(after.row[k], v, `the property "${k}" after the update`);
    if (before.etag) assert.notEqual(after.etag, before.etag, "an update changes the version");
  });

  test("a change by SQL to any table of the record refuses a stale edit with 412", { skip: bySql() || withVersions() }, async () => {
    const row = await create(rec.entity);
    for (const change of rec.directChanges) {
      const before = await read(`${path}/${row.id}`);
      assert.ok(before.etag, "a record must have an ETag when the deployment claims concurrency");
      const value = fill(change.value, { marker: newMarker() });
      sql(fill(change.statement, { id: row.id, value }));
      const after = await read(`${path}/${row.id}`);
      assert.equal(after.row[change.property], value, `${change.table}: the direct change is not visible through the API`);
      assert.notEqual(after.etag, before.etag, `${change.table}: a direct change must change the version`);
      const stale = await patch(`${path}/${row.id}`, fill(rec.entity.updateBody, { marker: newMarker() }), before.etag);
      assertProblem(stale, { status: 412, code: "Eolent.PreconditionFailed" });
      assert.equal((await read(`${path}/${row.id}`)).row[change.property], value, `${change.table}: a refused edit must write nothing`);
    }
  });

  test("nothing is written when one insert fails", async () => {
    const marker = newMarker();
    const body = fill(rec.entity.failingCreateBody, { marker });
    const res = await post(path, body);
    // The API accepts the body and a rule of the existing database refuses it (spec/error-format.md section 4b).
    assertProblem(res, { status: 409, code: "Eolent.RefusedByDatabase" });
    // Neither the value nor a name of the database's: the sample shop's tables are all in the schema shop.
    // A value as short as "C" is in any text by chance, so it proves nothing.
    const value = String(body[rec.entity.chosenProperty]);
    for (const text of [...(value.length > 3 ? [value] : []), rec.entity.tableKey, "shop.", "party_"]) {
      assert.ok(!res.text.includes(text), `the answer gives away "${text}": ${res.text.slice(0, 300)}`);
    }
    for (const p of [root, path]) assert.ok(!(await names(p)).includes(body[rec.entity.nameProperty]), `${p} has a row of the failed create`);
  });

  test("the value that chooses a part is validated and cannot be changed", async () => {
    const { property, otherValue, unknownValue } = rec.entity.chooser;
    const unknown = fill(rec.entity.createBody, { marker: newMarker() });
    assertRefusedProperty(await post(path, { ...unknown, [property]: unknownValue }), property);
    assert.ok(!(await names(root)).includes(unknown[rec.entity.nameProperty]), "a refused create must write nothing");
    const incomplete = fill(rec.entity.createBody, { marker: newMarker() });
    delete incomplete[rec.entity.chosenProperty];
    assertRefusedProperty(await post(path, incomplete), rec.entity.chosenProperty);

    const row = await create(rec.entity);
    const before = await read(`${path}/${row.id}`);
    assertRefusedProperty(await patch(`${path}/${row.id}`, { [property]: otherValue }, before.etag), property);
    assert.equal((await read(`${path}/${row.id}`)).row[property], row[property]);
  });

  test("a chosen part that the database lacks is added by an update of it", { skip: bySql() }, async () => {
    const row = await create(rec.entity);
    sql(fill(rec.removeChosenPart, { id: row.id }));
    const without = await read(`${path}/${row.id}`);
    assert.equal(without.row[rec.entity.chosenProperty] ?? null, null, "a property of a part without a row is absent");
    const value = `ADD-${newMarker()}`;
    const res = await patch(`${path}/${row.id}`, { [rec.entity.chosenProperty]: value }, without.etag);
    assert.equal(res.status, 200, `${res.status} ${res.text.slice(0, 200)}`);
    assert.equal((await read(`${path}/${row.id}`)).row[rec.entity.chosenProperty], value);
  });

  test("no request changes the identifier of a record", async () => {
    const wanted = randomUUID();
    const made = await post(path, { ...fill(rec.entity.createBody, { marker: newMarker() }), id: wanted, eolent_id: wanted });
    if (made.status === 201) assert.notEqual(made.json.id, wanted, "a create must not set the identifier");
    else assertProblem(made, { status: 400 });
    const row = await create(rec.entity);
    const before = await read(`${path}/${row.id}`);
    const other = randomUUID();
    const res = await patch(`${path}/${row.id}`, { id: other, eolent_id: other }, before.etag);
    assert.ok(res.status === 200 || res.status === 400, `${res.status} ${res.text.slice(0, 200)}`);
    assert.equal((await read(`${path}/${row.id}`)).row.id, row.id);
    assertProblem(await get(`${path}/${other}`), { status: 404, code: "Eolent.NotFound" });
  });

  test("a read-only entity refuses writes with 405, and delete is off", async () => {
    const row = await create(rec.entity);
    const item = await read(`${root}/${row.id}`);
    const attempts = [
      ["POST", root, fill(rec.entity.createBody, { marker: newMarker() })],
      ["PATCH", `${root}/${row.id}`, { [rec.entity.nameProperty]: "refused" }],
      ["DELETE", `${root}/${row.id}`],
      ["DELETE", `${path}/${row.id}`]
    ];
    for (const [method, p, body] of attempts) {
      const res = await request(cfg, { method, path: p, principal: "tenantA", body, headers: { ...(method === "PATCH" ? merge : {}), "if-match": item.etag ?? '"1"' } });
      assertProblem(res, { status: 405, code: "Eolent.MethodNotAllowed" });
      const allow = (res.headers.get("allow") ?? "").split(/\s*,\s*/);
      assert.ok(!allow.includes(method), `${method} ${p}: the Allow header lists the refused method`);
    }
    assert.equal((await read(`${path}/${row.id}`)).row[rec.entity.nameProperty], row[rec.entity.nameProperty]);
  });

  test("a create and an update of a record each write one audit entry", { skip: needs(cfg, "cap:audit") }, async () => {
    const row = await create(rec.entity);
    const before = await read(`${path}/${row.id}`);
    const res = await patch(`${path}/${row.id}`, fill(rec.entity.updateBody, { marker: newMarker() }), before.etag);
    assert.equal(res.status, 200, `${res.status} ${res.text.slice(0, 200)}`);
    const entries = async () => (await listAll(cfg, `/api/v1/audit-logs?filter%5Bresource.id%5D=${row.id}`, "tenantA")).items.filter((e) => e.resource?.id === row.id);
    assert.ok(await waitFor(cfg, async () => (await entries()).some((e) => e.kind === "update")), "no audit entry for the update");
    const all = await entries();
    assert.deepEqual(all.map((e) => e.kind).sort(), ["create", "update"], `one entry for each change of the record, got ${JSON.stringify(all.map((e) => [e.kind, e.resource?.type]))}`);
  });

  test("the description marks imported entities and declares no write on a read-only one", async () => {
    const res = await request(cfg, { path: "/openapi/v1.json" });
    assert.equal(res.status, 200);
    const paths = res.json?.paths ?? {};
    const itemOf = (collection) => Object.entries(paths).find(([p]) => p.startsWith(`${collection}/{`) && p.endsWith("}") && p.split("/").length === collection.split("/").length + 1)?.[1];
    for (const collection of [path, second, root]) {
      const list = paths[collection];
      const item = itemOf(collection);
      assert.equal(list?.get?.["x-eolent-imported"], true, `the list of ${collection} is not marked x-eolent-imported`);
      assert.equal(item?.get?.["x-eolent-imported"], true, `the read of ${collection} is not marked x-eolent-imported`);
    }
    assert.ok(paths[path].post && itemOf(path).patch, `${path} is writable`);
    for (const op of [paths[root].post, itemOf(root).patch, itemOf(root).put, itemOf(root).delete, itemOf(path).delete]) assert.equal(op, undefined, "a write operation that must not be declared");
  });
});
