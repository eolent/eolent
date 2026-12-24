// Category: grants from an external source (spec/permissions.md, section 2; ADR 0016). Runs only against a deployment
// that claims the capability "externalGrants". The tests that change the source need the deployment to ask the
// permission service of conformance/permission-service, whose control operations are at EOLENT_PERMISSION_SERVICE_URL.

import { test, describe, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { loadConfig, needs, accessPath } from "../lib/config.mjs";
import { request, waitFor } from "../lib/http.mjs";
import { assertProblem } from "../lib/problem.mjs";

const cfg = loadConfig();
const x = cfg.fixtures.externalGrants;
const off = needs(cfg, "cap:externalGrants");
const source = x?.source;
const sourceOff =
  off ||
  (!source && "the fixtures have no externalGrants.source") ||
  (!cfg.permissionServiceUrl && "not available in this run: EOLENT_PERMISSION_SERVICE_URL") ||
  (!cfg.externalToken && `not available in this run: ${source.tokenEnv}`);

// A fixture body with every "{unique}" replaced by a new identifier, so that a create can be repeated.
const fresh = (body) => (body === undefined ? undefined : JSON.parse(JSON.stringify(body).replaceAll("{unique}", randomUUID())));

const managed = () => [...(x.managedOperations ?? []), { method: "POST", path: x.invitation.path, body: x.invitation.withRoles }];

async function control(action, body) {
  const res = await fetch(`${cfg.permissionServiceUrl}/control/${action}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(cfg.timeoutMs)
  });
  assert.equal(res.status, 204, `the permission service's control operation ${action} answered ${res.status}`);
}

const question = () => ({ subject: source.subject, resource: source.resource, verb: source.verb });

async function holds() {
  const res = await request(cfg, { path: accessPath, token: cfg.externalToken });
  assert.equal(res.status, 200, `the access endpoint answered ${res.status}: ${res.text.slice(0, 200)}`);
  return res.json.permissions.includes(source.permission);
}

describe("external grants", () => {
  test("the operations that change roles, and an invitation that names roles, answer 409 ExternallyManaged", { skip: off }, async () => {
    for (const op of managed()) {
      const res = await request(cfg, { method: op.method, path: op.path, principal: "tenantA", body: fresh(op.body) });
      assertProblem(res, { status: 409, code: "Eolent.ExternallyManaged" });
    }
  });

  test("without a token the answer is 401, and without the operation's permission 403, not 409", { skip: off || needs(cfg, "tenantALimited") }, async () => {
    for (const op of managed()) {
      assertProblem(await request(cfg, { method: op.method, path: op.path, body: fresh(op.body) }), { status: 401, code: "Eolent.Unauthenticated" });
      assertProblem(await request(cfg, { method: op.method, path: op.path, principal: "tenantALimited", body: fresh(op.body) }), { status: 403, code: "Eolent.Forbidden" });
    }
  });

  test("an invitation without roles succeeds", { skip: off }, async () => {
    const res = await request(cfg, { method: "POST", path: x.invitation.path, principal: "tenantA", body: fresh(x.invitation.withoutRoles) });
    assert.equal(res.status, 201, `expected 201, got ${res.status}: ${res.text.slice(0, 200)}`);
  });

  describe("the source", () => {
    after(() => (!sourceOff ? control("failing", { failing: false }) : undefined));

    test("a permission removed at the source stops passing within 60 seconds", { skip: sourceOff }, async () => {
      await control("allow", question());
      assert.ok(await waitFor(cfg, holds, { intervalMs: 500, waitMs: cfg.grantsWaitMs }), "a permission allowed at the source must be held");
      await control("deny", question());
      const removed = Date.now();
      assert.ok(await waitFor(cfg, async () => !(await holds()), { intervalMs: 500, waitMs: cfg.grantsWaitMs }), "a permission removed at the source must stop being held");
      assert.ok(Date.now() - removed <= 60000 + 2000, `the removal took ${Date.now() - removed} ms, more than 60 seconds`);
    });

    // The report of the mapping (spec/permissions.md, section 2, Checking the mapping): the row of the source's resource
    // and verb shows when the source last allowed it, absent for a row the source never allowed.
    const reporter = x?.reportPrincipal;
    test("the report of the mapping shows when the source last allowed a row", { skip: sourceOff || (!reporter && "the fixtures have no externalGrants.reportPrincipal") }, async () => {
      await control("allow", question());
      assert.ok(await waitFor(cfg, holds, { intervalMs: 500, waitMs: cfg.grantsWaitMs }), "a permission allowed at the source must be held");
      let row;
      assert.ok(
        await waitFor(cfg, async () => {
          const res = await request(cfg, { path: "/api/v1/group-mapping", principal: reporter });
          assert.equal(res.status, 200, `the report answered ${res.status}: ${res.text.slice(0, 200)}`);
          row = res.json.externalGrants?.find((r) => r.resource === source.resource && r.verb === source.verb);
          return row?.lastAllowedAt !== undefined;
        }, { intervalMs: 500, waitMs: cfg.grantsWaitMs }),
        "the row of the source's resource and verb must show lastAllowedAt once the source has allowed it"
      );
      assert.ok(row.answers >= 1 && row.grants.includes(source.permission), "the row has its answers and the permissions it grants");
      assert.ok(Number.isFinite(Date.parse(row.lastAllowedAt)), "lastAllowedAt is a date-time");
    });

    // The Everyone role (spec/permissions.md, section 2, the Everyone bullet, external grant source): a permission that every
    // active user holds is answered locally, so a source that cannot answer does not block it, while a check that needs the
    // source answers 503. The fixtures name a path whose permission the Everyone role holds (externalGrants.everyonePath).
    test("a source that cannot answer still passes a check for an Everyone permission, while another check answers 503", { skip: sourceOff || (!x?.everyonePath && "the fixtures have no externalGrants.everyonePath") }, async () => {
      const needsIt = () => request(cfg, { method: "POST", path: cfg.fixtures.resource.collectionPath, token: cfg.externalToken, body: fresh(cfg.fixtures.resource.createBody) });
      await control("allow", question());
      assert.ok(await waitFor(cfg, holds, { intervalMs: 500, waitMs: cfg.grantsWaitMs }), "a permission allowed at the source must be held");
      await control("failing", { failing: true });
      try {
        // Once the source's answers are no longer cached the other check is 503; an Everyone check passes at that time too, and before.
        const everyone = () => request(cfg, { path: x.everyonePath, token: cfg.externalToken });
        let last;
        const unavailable = await waitFor(
          cfg,
          async () => {
            const passed = await everyone();
            assert.equal(passed.status, 200, `a check for an Everyone permission must pass while the source is down, got ${passed.status}: ${passed.text.slice(0, 200)}`);
            last = await needsIt();
            assert.ok(last.status === 503 || last.status === 201, `expected 503 (or 201 from a cached answer), got ${last.status}: ${last.text.slice(0, 200)}`);
            return last.status === 503;
          },
          { intervalMs: 1000, waitMs: cfg.grantsWaitMs }
        );
        assert.ok(unavailable, `a check that needs the source must give 503 once nothing fresh is cached, the last answer was ${last?.status}`);
        assert.equal((await everyone()).status, 200, "a check for an Everyone permission still passes after the other answers 503");
      } finally {
        // The next test starts from a source that answers.
        await control("failing", { failing: false });
      }
    });

    test("a source that cannot answer gives 503 Unavailable, never a pass", { skip: sourceOff }, async () => {
      // The request needs the permission; while a fresh answer is cached it may still pass, after that it must be 503:
      // neither a pass nor a 403, because the source has not said no.
      const needsIt = () => request(cfg, { method: "POST", path: cfg.fixtures.resource.collectionPath, token: cfg.externalToken, body: fresh(cfg.fixtures.resource.createBody) });
      await control("allow", question());
      assert.ok(await waitFor(cfg, holds, { intervalMs: 500, waitMs: cfg.grantsWaitMs }), "a permission allowed at the source must be held");
      await control("failing", { failing: true });
      let last;
      const unavailable = await waitFor(
        cfg,
        async () => {
          last = await needsIt();
          assert.ok(last.status === 503 || last.status === 201, `expected 503 (or 201 from a cached answer), got ${last.status}: ${last.text.slice(0, 200)}`);
          return last.status === 503;
        },
        { intervalMs: 1000, waitMs: cfg.grantsWaitMs }
      );
      assert.ok(unavailable, `a source that cannot answer must give 503 once nothing fresh is cached, the last answer was ${last?.status}`);
      assertProblem(last, { status: 503, code: "Eolent.Unavailable" });
    });
  });
});
