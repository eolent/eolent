// Category: bound tenant (spec/tenancy.md, section 4; ADR 0017). Runs when the fixtures have an importedModule,
// whose entities are bound to tenant A. Tenant B holds every permission of the module, so each refusal below can
// come only from the bound tenant.

import { test, describe, before } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { loadConfig, multiOnly, accessPath } from "../lib/config.mjs";
import { request, listAll } from "../lib/http.mjs";
import { assertProblem } from "../lib/problem.mjs";
import { fill, newMarker, referencedId, createInBoundTenant } from "../lib/imported.mjs";

const cfg = loadConfig();
const mod = cfg.fixtures.importedModule;
const merge = { "content-type": "application/merge-patch+json" };

describe("bound tenant", { skip: (!mod && "the fixtures have no importedModule") || multiOnly(cfg) }, () => {
  let ref;
  let created;

  before(async () => {
    ref = await referencedId(cfg, mod);
    ({ row: created } = await createInBoundTenant(cfg, mod, ref));
  });

  test("the bound tenant creates and reads a row of a bound-tenant entity", async () => {
    const res = await request(cfg, { path: `${mod.collectionPath}/${created.id}`, principal: "tenantA" });
    assert.equal(res.status, 200);
    assert.equal(res.json.id, created.id);
  });

  test("another tenant's list of a bound-tenant entity is empty", async () => {
    for (const path of [mod.collectionPath, mod.reference.collectionPath]) {
      const { res, items, truncated } = await listAll(cfg, path, "tenantB");
      assert.ok(!truncated, "the list has more pages than the runner reads");
      assert.equal(res.status, 200, `${path}: tenant B's list must succeed and be empty, got ${res.status}`);
      assert.deepEqual(items, [], `${path}: tenant B sees rows of the bound tenant`);
    }
  });

  test("another tenant reading or changing a bound-tenant row gets the answer for a nonexistent one", async () => {
    const rowBefore = await request(cfg, { path: `${mod.collectionPath}/${created.id}`, principal: "tenantA" });
    const etag = rowBefore.headers.get("etag");
    const headers = { ...merge, ...(etag ? { "if-match": etag } : {}) };
    const update = fill(mod.createBody, { marker: newMarker(), ref });
    for (const [method, body] of [["GET"], ["PATCH", update]]) {
      const other = await request(cfg, { method, path: `${mod.collectionPath}/${created.id}`, principal: "tenantB", body, headers: body ? headers : {} });
      const missing = await request(cfg, { method, path: `${mod.collectionPath}/${randomUUID()}`, principal: "tenantB", body, headers: body ? headers : {} });
      const a = assertProblem(other, { status: 404, code: "Eolent.NotFound" });
      const b = assertProblem(missing, { status: 404, code: "Eolent.NotFound" });
      assert.deepEqual([a.type, a.title, a.status, a.code], [b.type, b.title, b.status, b.code], `${method}: the answers differ`);
    }
    const rowAfter = await request(cfg, { path: `${mod.collectionPath}/${created.id}`, principal: "tenantA" });
    assert.deepEqual(rowAfter.json, rowBefore.json, "tenant B's update changed the row");
  });

  test("another tenant's access does not list the permission of a create it would be refused", { skip: !mod?.createPermission && "the fixtures have no importedModule.createPermission" }, async () => {
    const bound = await request(cfg, { path: accessPath, principal: "tenantA" });
    assert.equal(bound.status, 200);
    assert.ok(bound.json.permissions.includes(mod.createPermission), "the bound tenant's access lists the create permission");
    const other = await request(cfg, { path: accessPath, principal: "tenantB" });
    assert.equal(other.status, 200);
    assert.ok(!other.json.permissions.includes(mod.createPermission), "another tenant's access must not list it");
  });

  test("another tenant's create is refused with 403 Forbidden and writes no row", async () => {
    const marker = newMarker();
    const res = await request(cfg, { method: "POST", path: mod.collectionPath, principal: "tenantB", body: fill(mod.createBody, { marker, ref }) });
    assertProblem(res, { status: 403, code: "Eolent.Forbidden" });
    // The table has no tenant column, so a row written by the refused create would be in the bound tenant's list;
    // tenant B's list is checked too, for an implementation that keeps such a row apart.
    for (const principal of ["tenantA", "tenantB"]) {
      const { items, truncated } = await listAll(cfg, mod.collectionPath, principal);
      assert.ok(!truncated, "the list has more pages than the runner reads");
      assert.ok(!items.some((i) => JSON.stringify(i).includes(marker)), `the refused create wrote a row that ${principal} sees`);
    }
  });

  test("a reference to a bound-tenant row from another tenant's data is an UnknownValue", { skip: !mod?.referrer && "the fixtures have no importedModule.referrer" }, async () => {
    const body = fill(mod.referrer.body, { id: created.id });
    const own = await request(cfg, { method: "POST", path: mod.referrer.collectionPath, principal: "tenantA", body });
    assert.equal(own.status, 201, `the bound tenant must be able to refer to its own row: ${own.status} ${own.text.slice(0, 200)}`);
    const res = await request(cfg, { method: "POST", path: mod.referrer.collectionPath, principal: "tenantB", body });
    const p = assertProblem(res, { status: 400, code: "Eolent.Validation" });
    assert.ok(
      p.errors?.some((e) => e.code === "Eolent.Validation.UnknownValue" && e.pointer === mod.referrer.pointer),
      `expected an Eolent.Validation.UnknownValue item for ${mod.referrer.pointer}`
    );
  });
});
