// Category: permissions (spec/permissions.md, section 6).

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { loadConfig, needs, accessPath } from "../lib/config.mjs";
import { request } from "../lib/http.mjs";
import { assertProblem, assertValidationItems } from "../lib/problem.mjs";

const cfg = loadConfig();
const { collectionPath, createBody, permission } = cfg.fixtures.resource;
const limited = needs(cfg, "tenantALimited");
const invitation = cfg.fixtures.userInvitation;
// Where grants come from an external source, an invitation that names roles is 409 (the external grants category).
const invitationOff =
  (!invitation && "the fixtures have no userInvitation") ||
  (cfg.deployment.capabilities.includes("externalGrants") && "the deployment takes its grants from an external source");

describe("permissions", () => {
  test("a caller without the permission of a change is refused with 403 Forbidden", { skip: limited }, async () => {
    const res = await request(cfg, { method: "POST", path: collectionPath, principal: "tenantALimited", body: createBody });
    assertProblem(res, { status: 403, code: "Eolent.Forbidden" });
  });

  test("a caller without the permission of a read is refused with 403 Forbidden", { skip: limited }, async () => {
    const res = await request(cfg, { path: collectionPath, principal: "tenantALimited" });
    assertProblem(res, { status: 403, code: "Eolent.Forbidden" });
  });

  test("the 403 does not name the missing permission", { skip: limited }, async () => {
    const res = await request(cfg, { method: "POST", path: collectionPath, principal: "tenantALimited", body: createBody });
    const text = JSON.stringify(res.json);
    assert.ok(!(permission && text.includes(permission)), "a 403 must not name the missing permission");
  });

  test("a caller with the permission succeeds", async () => {
    const res = await request(cfg, { method: "POST", path: collectionPath, principal: "tenantA", body: createBody });
    assert.equal(res.status, 201);
  });

  test("an unauthenticated request is 401 before any permission check", async () => {
    const res = await request(cfg, { method: "POST", path: collectionPath, body: createBody });
    assertProblem(res, { status: 401, code: "Eolent.Unauthenticated" });
  });

  test("the access endpoint lists the caller's own permissions, sorted, and is not cacheable", async () => {
    const res = await request(cfg, { path: accessPath, principal: "tenantA" });
    assert.equal(res.status, 200);
    assert.equal(res.json.tenantId, cfg.fixtures.tenants.a.id);
    assert.ok(Array.isArray(res.json.permissions), "permissions must be an array");
    assert.deepEqual(res.json.permissions, [...new Set(res.json.permissions)].sort(), "permissions must be sorted without duplicates");
    if (permission) assert.ok(res.json.permissions.includes(permission), `permissions must include ${permission}`);
    assert.equal(typeof res.json.features, "object");
    // userId is optional; when it is there it is a UUID (the caller's own user record, spec/permissions.md section 4).
    if ("userId" in res.json) assert.match(res.json.userId, /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i, "userId, when present, must be a UUID");
    // tenantName is optional; when it is there it is the tenant's name, a non-empty string.
    if ("tenantName" in res.json) assert.ok(typeof res.json.tenantName === "string" && res.json.tenantName.length > 0, "tenantName, when present, must be a non-empty string");
    assert.match(res.headers.get("cache-control") ?? "", /no-store/);
    assert.match(res.headers.get("cache-control") ?? "", /private/);
  });

  test("the access endpoint of a caller without the permission does not list it", { skip: limited || !permission }, async () => {
    const res = await request(cfg, { path: accessPath, principal: "tenantALimited" });
    assert.equal(res.status, 200);
    assert.ok(!res.json.permissions.includes(permission));
  });

  test("an invitation that names a role id that is no role is 400 at that id", { skip: invitationOff }, async () => {
    // The last case: the pointer is the position in the array, here the second.
    const cases = [
      [[""], 0, "Eolent.Validation.Invalid"],
      [["not-a-uuid"], 0, "Eolent.Validation.Invalid"],
      [[randomUUID()], 0, "Eolent.Validation.UnknownValue"],
      [[randomUUID(), "not-a-uuid"], 1, "Eolent.Validation.Invalid"]
    ];
    for (const [roleIds, index, code] of cases) {
      const body = { ...JSON.parse(JSON.stringify(invitation.body).replaceAll("{unique}", randomUUID())), roleIds };
      const res = await request(cfg, { method: "POST", path: invitation.path, principal: "tenantA", body });
      const p = assertProblem(res, { status: 400, code: "Eolent.Validation" });
      assertValidationItems(p);
      const pointer = `/roleIds/${index}`;
      assert.ok(p.errors.some((e) => e.pointer === pointer && e.code === code), `roleIds ${JSON.stringify(roleIds)}: expected a ${code} item for ${pointer}`);
    }
  });
});
