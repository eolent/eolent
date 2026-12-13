// Category: deployment mode and single mode (spec/tenancy.md, section 2a; ADR 0017). The first test runs in every
// deployment; the single-mode tests run when the fixtures say deployment.tenancy is "single", where tenant A is the
// built-in tenant.

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { loadConfig, needs, accessPath } from "../lib/config.mjs";
import { request } from "../lib/http.mjs";
import { assertProblem } from "../lib/problem.mjs";

const cfg = loadConfig();
const { collectionPath, createBody } = cfg.fixtures.resource;
const builtIn = cfg.fixtures.tenants.a.id;
const single = cfg.deployment.tenancy === "single";
const hostOnly = cfg.deployment.hostOnlyPaths;

describe("deployment mode", () => {
  test("the access endpoint names the deployment's tenancy mode", async () => {
    const res = await request(cfg, { path: accessPath, principal: "tenantA" });
    assert.equal(res.status, 200);
    assert.equal(res.json?.tenancy, cfg.deployment.tenancy, "the access endpoint must say the deployment's tenancy mode (spec/permissions.md, section 4)");
  });

  test("a multi deployment serves its host-only operations", { skip: (single && "the deployment is single") || (!hostOnly.length && "the fixtures name no deployment.hostOnlyPaths") }, async () => {
    // A tenant principal is refused, but the operation exists: never 404.
    for (const path of hostOnly) {
      const res = await request(cfg, { path, principal: "tenantA" });
      assert.notEqual(res.status, 404, `${path} must be served in a multi deployment; check deployment.hostOnlyPaths`);
    }
  });
});

describe("single mode", { skip: !single && "the deployment is multi" }, () => {
  test("a token without tenant_id acts in the built-in tenant", { skip: needs(cfg, "noTenantClaim") }, async () => {
    const access = await request(cfg, { path: accessPath, principal: "noTenantClaim" });
    assert.equal(access.status, 200, `a token without tenant_id must be accepted: ${access.status} ${access.text.slice(0, 200)}`);
    assert.equal(access.json?.tenantId, builtIn, "a token without tenant_id must act in the built-in tenant");
    const created = await request(cfg, { method: "POST", path: collectionPath, principal: "noTenantClaim", body: createBody });
    assert.equal(created.status, 201, `a create with a token without tenant_id failed: ${created.status} ${created.text.slice(0, 200)}`);
    const seen = await request(cfg, { path: `${collectionPath}/${created.json.id}`, principal: "tenantA" });
    assert.equal(seen.status, 200, "data created with a token without tenant_id must be in the built-in tenant");
  });

  test("a token whose tenant_id names another tenant is refused with 401", { skip: needs(cfg, "otherTenantClaim") }, async () => {
    for (const path of [accessPath, collectionPath]) {
      const res = await request(cfg, { path, principal: "otherTenantClaim" });
      assertProblem(res, { status: 401, code: "Eolent.Unauthenticated" });
    }
  });

  test("a token whose tenant_id names another tenant is ignored on an operation that needs no authentication", { skip: needs(cfg, "otherTenantClaim", "cap:localization") }, async () => {
    // The public localization operation needs no caller, so only the tenant check is skipped (spec/tenancy.md, section 2a).
    const res = await request(cfg, { path: "/api/v1/localization/resources/en", principal: "otherTenantClaim" });
    assert.equal(res.status, 200, `a token naming another tenant must not be refused where no caller is needed: ${res.status} ${res.text.slice(0, 200)}`);
  });

  test("a tenant header changes nothing, whatever it names", async () => {
    for (const value of [randomUUID(), builtIn, "not-a-tenant-id"]) {
      const res = await request(cfg, { path: accessPath, principal: "tenantA", headers: { "x-eolent-tenant": value } });
      assert.equal(res.status, 200, `X-Eolent-Tenant: ${value} must be ignored, got ${res.status} ${res.text.slice(0, 200)}`);
      assert.equal(res.json?.tenantId, builtIn, `X-Eolent-Tenant: ${value} must not change the tenant`);
    }
  });

  test("no host-only operation is served", { skip: !hostOnly.length && "the fixtures name no deployment.hostOnlyPaths" }, async () => {
    // With a token only: the contract does not say whether an unauthenticated request to a path that is not served
    // gets 404 or 401 (spec/error-format.md requires 404 for an unknown path, and the suite checks it with a token).
    for (const path of hostOnly) {
      const res = await request(cfg, { path, principal: "tenantA" });
      assertProblem(res, { status: 404, code: "Eolent.NotFound" });
    }
  });
});
