// Category: assignments from groups (spec/permissions.md, section 2; ADR 0016). Runs only against a deployment that
// claims the capability "groups"; its tokens with a groups claim come from EOLENT_GROUP_TOKEN_URL (lib/groups.mjs).
//
// What a principal holds is read from GET /api/v1/me/access (tenant principals) and from the fixtures' host probe
// (host principals). An implementation may cache effective permissions for up to 60 seconds, so a change is waited
// for (EOLENT_GRANTS_WAIT_MS); a check that something did NOT change is made once, right after the token.

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { loadConfig, needs, accessPath } from "../lib/config.mjs";
import { request, waitFor } from "../lib/http.mjs";
import { randomUUID } from "node:crypto";
import { groupToken } from "../lib/groups.mjs";

const cfg = loadConfig();
const g = cfg.fixtures.groups;
const off = needs(cfg, "cap:groups") || (!cfg.groupTokenUrl && "not available in this run: EOLENT_GROUP_TOKEN_URL");
const tenantA = cfg.fixtures.tenants.a.id;

const member = (groups, tenantId = tenantA) => groupToken(cfg, { subject: g.member.subject, tenantId, groups });
const host = (groups) => groupToken(cfg, { subject: g.host.subject ?? g.member.subject, tenantId: null, groups });

// Whether the token's principal holds the permission, by the access endpoint.
async function holds(token, permission) {
  const res = await request(cfg, { path: accessPath, token });
  assert.equal(res.status, 200, `the access endpoint answered ${res.status}: ${res.text.slice(0, 200)}`);
  return res.json.permissions.includes(permission);
}

// Waits until the token's principal holds the permission (wanted true) or no longer holds it (wanted false).
const becomes = (token, permission, wanted) => waitFor(cfg, async () => (await holds(token, permission)) === wanted, { intervalMs: 500, waitMs: cfg.grantsWaitMs });

// The status of the host probe, an operation only the mapped host role allows.
const probe = async (token) => (await request(cfg, { path: g.host.probePath, token })).status;
const probeBecomes = (token, status) => waitFor(cfg, async () => (await probe(token)) === status, { intervalMs: 500, waitMs: cfg.grantsWaitMs });

describe("assignments from groups", () => {
  test("a mapped group gives the role, and a later token without the group takes it away", { skip: off }, async () => {
    const permission = g.role.permission;
    assert.ok(await becomes(await member([]), permission, false), "a token with an empty groups claim must leave the member without the role");
    assert.ok(await becomes(await member([g.role.group, "conformance-unmapped-group"]), permission, true), "the mapped group must give the role");
    assert.ok(await becomes(await member([]), permission, false), "a later token without the group must take the role away");
  });

  test("a token without the groups claim removes nothing", { skip: off }, async () => {
    const permission = g.role.permission;
    assert.ok(await becomes(await member([g.role.group]), permission, true), "the mapped group must give the role");
    assert.ok(await holds(await member(undefined), permission), "a token without the groups claim must leave the role");
  });

  test("a token issued no later than the last one reconciled changes nothing", { skip: off }, async () => {
    const permission = g.role.permission;
    const older = await member([g.role.group]);
    assert.ok(await becomes(older, permission, true), "the mapped group must give the role");
    assert.ok(await becomes(await member([]), permission, false), "a later token without the group must take the role away");
    assert.ok(!(await holds(older, permission)), "an older token that still has the group must not give the role back");
  });

  test("a group removal takes the administrator role, also from the tenant's last administrator", { skip: off }, async () => {
    // The fixtures' tenant has no administrator but the member's assignment from groups, so this removal takes the last one.
    const permission = cfg.fixtures.resource.permission;
    const tenantId = g.administrator.tenantId;
    assert.ok(permission, "the fixtures must name resource.permission, which a tenant administrator holds");
    assert.ok(await becomes(await member([g.administrator.group], tenantId), permission, true), "the administrators' group must give the administrator role");
    assert.ok(await becomes(await member([], tenantId), permission, false), "a later token without the group must take the administrator role away, even from the last administrator");
  });

  const reporter = g?.administrator?.reportPrincipal;
  test("a tenant left without an administrator is reported to host operators", { skip: off || (!reporter && "the fixtures have no groups.administrator.reportPrincipal") }, async () => {
    const permission = cfg.fixtures.resource.permission;
    const { group, tenantId } = g.administrator;
    const reported = async () => {
      const res = await request(cfg, { path: `/api/v1/tenants/${tenantId}`, principal: reporter });
      assert.equal(res.status, 200, `the tenant read answered ${res.status}: ${res.text.slice(0, 200)}`);
      return res.json.administrator;
    };
    assert.ok(await becomes(await member([group], tenantId), permission, true), "the administrators' group must give the administrator role");
    assert.equal(await reported(), "active", "a tenant with an active administrator");
    assert.ok(await becomes(await member([], tenantId), permission, false), "a later token without the group must take the administrator role away");
    assert.equal(await reported(), "none", "a tenant whose last administrator a group removal took");
  });

  // The report of the mapping (spec/permissions.md, section 2, Checking the mapping). Recording is in the background and
  // may be throttled, so a count is a lower bound and a sighting is waited for; a name that no token has carried before
  // is recorded at its first sighting, which is why the unmapped group here is new in every run.
  const mapping = g?.mappingReport?.principal;
  const mappingOff = off || (!mapping && "the fixtures have no groups.mappingReport");
  const report = async (principal = mapping) => request(cfg, { path: "/api/v1/group-mapping", principal });
  const readReport = async () => {
    const res = await report();
    assert.equal(res.status, 200, `the report answered ${res.status}: ${res.text.slice(0, 200)}`);
    return res.json;
  };
  const recent = (value) => Number.isFinite(Date.parse(value)) && Date.now() - Date.parse(value) < 90 * 24 * 3600 * 1000 + 60000;

  test("the report of the mapping shows a mapped group and a group nothing maps, with when they were seen", { skip: mappingOff }, async () => {
    const unmapped = `conformance-unmapped-${randomUUID()}`;
    // The token is presented once; whether the role is given is the first test's business.
    await holds(await member([g.role.group, unmapped]), g.role.permission);
    let found;
    assert.ok(
      await waitFor(cfg, async () => {
        found = await readReport();
        return found.unmappedGroups?.some((x) => x.name === unmapped);
      }, { intervalMs: 500, waitMs: cfg.grantsWaitMs }),
      "a group that no row maps must show in unmappedGroups"
    );
    assert.ok(Number.isFinite(Date.parse(found.since)), "since must be a date-time");
    assert.equal(found.windowDays, 90, "the window is 90 days");
    assert.equal(typeof found.unmappedTruncated, "boolean", "unmappedTruncated must say whether names were dropped");
    const entry = found.unmappedGroups.find((x) => x.name === unmapped);
    assert.ok(entry.tokens >= 1 && recent(entry.lastSeenAt), "an unmapped group has a count of at least one and a recent lastSeenAt");
    assert.ok(!found.rows.some((x) => x.group === unmapped) && !found.unmappedGroups.some((x) => x.name === g.role.group), "a mapped group is a row, never an unmapped group");
    const row = found.rows.find((x) => x.group === g.role.group);
    assert.ok(row, "the mapped group must be a row");
    assert.equal(row.scope, "tenant");
    assert.equal(typeof row.role, "string");
    assert.ok(Number.isInteger(row.holders) && row.holders >= 0, "holders is a count");
    assert.ok(recent(row.lastSeenAt), "a mapped group a token carried has a recent lastSeenAt");
    if (!cfg.deployment.capabilities.includes("externalGrants")) assert.equal(found.externalGrants, undefined, "externalGrants is absent in a deployment that takes no grants from outside");
  });

  test("the report of the mapping counts tokens without the groups claim", { skip: mappingOff }, async () => {
    await holds(await groupToken(cfg, { subject: g.member.subject, tenantId: tenantA, groups: undefined }), g.role.permission);
    let found;
    assert.ok(
      await waitFor(cfg, async () => {
        found = (await readReport()).tokensWithoutGroups;
        return found?.count >= 1;
      }, { intervalMs: 500, waitMs: cfg.grantsWaitMs }),
      "a token without the groups claim must be counted"
    );
    assert.equal(typeof found.claim, "string", "the claim name looked for");
    assert.ok(recent(found.lastSeenAt), "lastSeenAt of the last one");
  });

  test("the report of the mapping is a host operation", { skip: mappingOff }, async () => {
    assert.equal((await request(cfg, { path: "/api/v1/group-mapping" })).status, 401, "without a token");
    assert.equal((await request(cfg, { path: "/api/v1/group-mapping", token: await member([]) })).status, 403, "a tenant principal is refused");
  });

  test("a role assigned by hand stays when the group goes", { skip: off || (!g?.handAssigned && "the fixtures have no groups.handAssigned") }, async () => {
    const permission = g.role.permission;
    const hand = (groups) => groupToken(cfg, { subject: g.handAssigned.subject, tenantId: tenantA, groups });
    assert.ok(await becomes(await hand([g.role.group]), permission, true), "the member assigned by hand must hold the role");
    assert.ok(await holds(await hand([]), permission), "a token without the group must leave a role assigned by hand");
  });

  test("a host principal's group gives a host role, and a later token without it takes it away", { skip: off || (!g?.host && "the fixtures have no groups.host") }, async () => {
    assert.ok(await probeBecomes(await host([]), 403), "a host token with an empty groups claim must leave the host principal without the host role");
    assert.ok(await probeBecomes(await host([g.host.group]), 200), "the mapped group must give the host role");
    assert.ok(await probeBecomes(await host([]), 403), "a later token without the group must take the host role away");
  });

  test("a tenant principal's token never gives a host role", { skip: off || (!g?.host && "the fixtures have no groups.host") }, async () => {
    assert.ok(await probeBecomes(await host([]), 403), "a host token with an empty groups claim must leave the host principal without the host role");
    const tenantToken = await groupToken(cfg, { subject: g.host.subject ?? g.member.subject, tenantId: tenantA, groups: [g.host.group] });
    assert.equal((await request(cfg, { path: accessPath, token: tenantToken })).status, 200, "the tenant principal must sign in");
    assert.equal(await probe(await host(undefined)), 403, "a tenant principal's token with the host group must not give the host role");
  });

  test("a change from groups is audited with a system actor", { skip: off || needs(cfg, "cap:audit") }, async () => {
    const since = Date.now() - 1000;
    assert.ok(await becomes(await member([]), g.role.permission, false));
    assert.ok(await becomes(await member([g.role.group]), g.role.permission, true));
    const entry = await waitFor(cfg, async () => {
      const res = await request(cfg, { path: "/api/v1/audit-logs?filter[actor.type]=system", principal: "tenantA" });
      // A job's changes are system entries too; they carry x-jobRun (spec/jobs.md, section 7) and are not reconciliations.
      return res.status === 200 && res.json.items.find((e) => e.actor?.type === "system" && e.actor?.["x-jobRun"] === undefined && Date.parse(e.occurredAt) >= since);
    });
    assert.ok(entry, "the change must be recorded in the tenant's log with a system actor");
  });
});
