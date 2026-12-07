// Category: imported entities (ADR 0018). Runs when the fixtures have an importedModule: entities mapped onto the
// tables of an existing database, such as the sample shop (fixtures/sample-shop), read in their bound tenant.

import { test, describe, before } from "node:test";
import assert from "node:assert/strict";
import { loadConfig, needs } from "../lib/config.mjs";
import { request, listAll } from "../lib/http.mjs";
import { assertProblem } from "../lib/problem.mjs";
import { uuidRe, fill, newMarker, referencedId, createInBoundTenant, runSql } from "../lib/imported.mjs";

const cfg = loadConfig();
const mod = cfg.fixtures.importedModule;
const merge = { "content-type": "application/merge-patch+json" };
const camel = (s) => s.replace(/_([a-z0-9])/g, (m, c) => c.toUpperCase());

// Every page of a list with limit=1: the items in order, and the cursors.
async function pageByOne(path) {
  const ids = [];
  const cursors = [];
  let cursor;
  for (let page = 0; page < 1000; page++) {
    const res = await request(cfg, { path: `${path}?limit=1${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`, principal: "tenantA" });
    assert.equal(res.status, 200, `${path}: ${res.status} ${res.text.slice(0, 200)}`);
    ids.push(...res.json.items.map((i) => i.id));
    cursor = res.json.nextCursor;
    if (!cursor) return { ids, cursors };
    cursors.push(cursor);
  }
  assert.fail(`${path}: more than 1000 pages; reset the test deployment`);
}

describe("imported entities", { skip: !mod && "the fixtures have no importedModule" }, () => {
  let ref;
  let created;

  before(async () => {
    ref = await referencedId(cfg, mod);
    ({ row: created } = await createInBoundTenant(cfg, mod, ref));
  });

  test("identifiers of imported rows are UUIDs, also for rows the other application inserted", async () => {
    for (const path of [mod.collectionPath, mod.reference.collectionPath]) {
      const { res, items, truncated } = await listAll(cfg, path, "tenantA");
      assert.ok(!truncated, "the list has more pages than the runner reads");
      assert.equal(res.status, 200);
      assert.ok(items.length > 0, `${path} has no rows; load the sample shop's seed data`);
      for (const i of items) assert.match(String(i.id), uuidRe, `${path}: id ${JSON.stringify(i.id)} is not a UUID`);
    }
    assert.match(String(created.id), uuidRe);
  });

  test("the table's own key appears neither in a row nor in a cursor", async () => {
    const names = new Set([mod.tableKey, camel(mod.tableKey)]);
    const { items } = await listAll(cfg, mod.collectionPath, "tenantA");
    const one = await request(cfg, { path: `${mod.collectionPath}/${created.id}`, principal: "tenantA" });
    for (const row of [...items, one.json]) {
      for (const k of Object.keys(row)) assert.ok(!names.has(k), `a row has the property "${k}", the table's own key`);
    }
    // A black-box test can only see plain forms of the key: a cursor that is a bare number, or whose base64url form
    // decodes to one or names the key column. An encoded or encrypted key inside a cursor is not detected.
    const { cursors } = await pageByOne(mod.collectionPath);
    assert.ok(cursors.length > 0, "the list must have more than one page at limit=1");
    for (const c of cursors) {
      const decoded = Buffer.from(c, "base64url").toString("latin1");
      assert.ok(!/^\d+$/.test(c) && !/^\d+$/.test(decoded), `the cursor ${JSON.stringify(c)} is the table's key`);
      assert.ok(![...names].some((n) => decoded.includes(n)), `the cursor ${JSON.stringify(c)} names the table's key`);
    }
  });

  test("a reference is a UUID on the wire and names the referenced row", async () => {
    const value = created[mod.reference.property];
    assert.match(String(value), uuidRe, `${mod.reference.property} must be a UUID on the wire, got ${JSON.stringify(value)}`);
    assert.equal(value, ref);
    const target = await request(cfg, { path: `${mod.reference.collectionPath}/${value}`, principal: "tenantA" });
    assert.equal(target.status, 200, `${mod.reference.property} must name a row of ${mod.reference.collectionPath}`);
  });

  test("pages of one item return every row once, in the order of the full list", async () => {
    // Other test files may create rows meanwhile, so the pages must hold every row of a list read before them, and be
    // in the order of a list read after them.
    const listBefore = (await listAll(cfg, mod.collectionPath, "tenantA")).items.map((i) => i.id);
    const { ids } = await pageByOne(mod.collectionPath);
    const listAfter = (await listAll(cfg, mod.collectionPath, "tenantA")).items.map((i) => i.id);
    assert.equal(new Set(ids).size, ids.length, "a row appeared on two pages");
    for (const id of listBefore) assert.ok(ids.includes(id), `the row ${id} of the full list is missing from the pages`);
    const positions = ids.map((id) => listAfter.indexOf(id));
    assert.ok(positions.every((p) => p >= 0), "a row of the pages is missing from the full list");
    assert.ok(positions.every((p, i) => i === 0 || p > positions[i - 1]), "paging by one must give the rows in the order of the full list");
    assert.ok(ids.includes(created.id), "the row created earlier is missing from the pages");
  });

  test(
    "a change made directly in the database changes the version, and an edit with the old one gets 412",
    { skip: !mod?.directUpdate ? "the fixtures have no importedModule.directUpdate" : !cfg.sqlCommand ? `not available in this run: ${mod.directUpdate.commandEnv}` : needs(cfg, "cap:concurrency") },
    async () => {
      const path = `${mod.collectionPath}/${created.id}`;
      const rowBefore = await request(cfg, { path, principal: "tenantA" });
      const oldTag = rowBefore.headers.get("etag");
      assert.ok(oldTag, "an imported row must have an ETag when the deployment claims concurrency");
      const value = `changed in SQL ${newMarker()}`;
      runSql(cfg, fill(mod.directUpdate.statement, { id: created.id, value }));
      const rowAfter = await request(cfg, { path, principal: "tenantA" });
      assert.equal(rowAfter.json?.[mod.directUpdate.property], value, "the direct change is not visible through the API; check the SQL command");
      assert.notEqual(rowAfter.headers.get("etag"), oldTag, "a direct change in the database must change the version");
      const stale = await request(cfg, { method: "PATCH", path, principal: "tenantA", body: fill(mod.createBody, { marker: newMarker(), ref }), headers: { ...merge, "if-match": oldTag } });
      assertProblem(stale, { status: 412, code: "Eolent.PreconditionFailed" });
      const current = await request(cfg, { method: "PATCH", path, principal: "tenantA", body: { [mod.directUpdate.property]: `changed through the API ${newMarker()}` }, headers: { ...merge, "if-match": rowAfter.headers.get("etag") } });
      assert.equal(current.status, 200, `an edit with the current version must succeed: ${current.status} ${current.text.slice(0, 200)}`);
    }
  );
});
