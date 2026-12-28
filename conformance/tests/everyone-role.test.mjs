// Category: the Everyone role (spec/permissions.md, section 2, the Everyone bullet; ADR 0038; plan
// docs/plans/everyone-role.md). Two parts, each with its own capability.
//
// Part 1 runs when the deployment claims "everyoneRole": the role in the roles API, the roles list, the role by id, and
// the refusals.
//
// Part 2 ("everyone role: the permissions") runs when it claims "everyoneRole" and "peopleLookup": the cases that need a
// permission that carries `heldByEveryone`, of which Identity.People.Read is the only one on the spec's list. It needs
// tenantALimited, an active user of tenant A whose own roles do not give Identity.People.Read (the tests read the roles
// it holds, and what is left in the access endpoint is what the Everyone role gives), and, optionally, peopleLookup.principals.disabledMember. What it cannot express over HTTP:
// the agent rule (case 5: the suite has no agent), an upgrade that adds a permission (case 7), the refusals at
// declaration of a host permission or of one used by an operation that changes a boundTenant entity (cases 6 and 9:
// checked on the manifests by scripts/manifest-checks.mjs and in each backend's own tests), and a deployment with a source
// of grants that is down (case 10: the external grants category, with `externalGrants.everyonePath`, because a deployment
// that takes its grants from a source cannot claim "everyoneRole").
//
// The tests make roles of their own and delete them at the end. tenantA must hold the permissions of every roles
// operation (as the tenant administrator does); fixtures.everyoneRole.userId names a user of tenant A on whom the
// tests try to give the Everyone role and from whom they try to take it. That user is not changed.

import { test, describe, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { loadConfig, needs } from "../lib/config.mjs";
import { request } from "../lib/http.mjs";
import { assertProblem } from "../lib/problem.mjs";

const cfg = loadConfig();
const skip = needs(cfg, "cap:everyoneRole");
const EVERYONE = "e0000000-0000-4000-8000-000000000001";
const userId = cfg.fixtures.everyoneRole?.userId;
const SYSTEM_ROLE = "Identity.Roles.SystemRole";

const made = [];
const admin = (method, path, body, headers) => request(cfg, { method, path, principal: "tenantA", body, headers });

async function makeRole(label) {
  const res = await admin("POST", "/api/v1/roles", { name: `Conformance ${label} ${randomUUID()}` });
  assert.equal(res.status, 201, `creating a role: ${res.status} ${res.text.slice(0, 300)}`);
  made.push(res.json.id);
  return res.json;
}

// Every role of the tenant, by following the cursor with a page size; the page sizes are never longer than asked.
async function pages(limit) {
  const items = [];
  let cursor;
  let totalCount;
  let steady = true; // false when totalCount changed between two pages of this walk
  for (let page = 0; page < 1000; page++) {
    const q = `/api/v1/roles?limit=${limit}&includeTotal=true${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`;
    const res = await admin("GET", q);
    assert.equal(res.status, 200, `listing roles: ${res.status} ${res.text.slice(0, 300)}`);
    assert.ok(Array.isArray(res.json.items), "the list has items");
    assert.ok(res.json.items.length >= 1 && res.json.items.length <= limit, `a page of limit ${limit} holds 1 to ${limit} roles, not ${res.json.items.length}`);
    items.push(...res.json.items);
    if (page > 0 && res.json.totalCount !== totalCount) steady = false;
    totalCount = res.json.totalCount;
    cursor = res.json.nextCursor;
    if (!cursor) return { items, totalCount, steady };
  }
  assert.fail("the roles list does not end");
}

describe("everyone role", { skip }, () => {
  after(async () => {
    if (skip) return;
    for (const id of made) await admin("DELETE", `/api/v1/roles/${id}`);
  });

  test("the roles list shows Everyone once, with the fixed id, read-only, and no other role carries the flag", async () => {
    await makeRole("listed");
    const { items } = await pages(200);
    const flagged = items.filter((r) => r.isEveryone === true);
    assert.equal(flagged.length, 1, "exactly one role has isEveryone true");
    const one = flagged[0];
    assert.equal(one.id, EVERYONE);
    assert.equal(one.name, "Everyone");
    assert.equal(one.isAdministrator, false);
    assert.equal(items.filter((r) => r.id === EVERYONE).length, 1, "the fixed id appears once");
    for (const r of items.filter((x) => x.id !== EVERYONE)) assert.equal(r.isEveryone, false, `role ${r.id} must say isEveryone false`);
  });

  test("a role by the fixed id returns Everyone", async () => {
    const res = await admin("GET", `/api/v1/roles/${EVERYONE}`);
    assert.equal(res.status, 200, `${res.status} ${res.text.slice(0, 300)}`);
    assert.equal(res.json.id, EVERYONE);
    assert.equal(res.json.name, "Everyone");
    assert.equal(res.json.isEveryone, true);
    assert.equal(res.json.isAdministrator, false);
  });

  test("paging by a small limit never repeats or skips a row, and totalCount counts Everyone", async () => {
    const roles = [await makeRole("paging"), await makeRole("paging"), await makeRole("paging")];
    // Other test files run at the same time against the same tenant and may add or remove a role while the pages are
    // read (the sign-in reset tests do). A walk is judged only when the set of roles was the same before and after it,
    // so a role of someone else never makes the walk look wrong; a walk that cannot be judged is made again.
    let two;
    let three;
    for (let attempt = 1; ; attempt++) {
      // A snapshot on each side of each walk: the three are equal only when no role was added or removed that is still
      // in the way at a snapshot. A role added AND removed inside one walk leaves no trace in any snapshot and is not
      // detected here (only a moved totalCount below can show it); the retry does not cover that case.
      const snapshot = async () => (await pages(200)).items.map((r) => r.id);
      const first = await snapshot();
      two = await pages(2);
      const second = await snapshot();
      three = await pages(3);
      const third = await snapshot();
      // Each walk must also have seen one totalCount on all its pages, equal to the size of the snapshots; a role added
      // and removed between two pages of one walk is caught when the total moved, which is all that can be seen over HTTP.
      const same = JSON.stringify(first) === JSON.stringify(second) && JSON.stringify(second) === JSON.stringify(third);
      if (same && two.steady && three.steady && two.totalCount === first.length && three.totalCount === first.length) break;
      assert.ok(attempt < 10, "the roles of the tenant kept changing during ten reads of the pages; another client is changing roles all the time");
    }
    const ids = two.items.map((r) => r.id);
    assert.equal(new Set(ids).size, ids.length, "a page must not repeat a role of an earlier one");
    for (const r of roles) assert.ok(ids.includes(r.id), `the role ${r.id} must be listed`);
    assert.equal(ids.filter((id) => id === EVERYONE).length, 1, "Everyone is listed once in all the pages");
    assert.equal(two.totalCount, ids.length, "totalCount counts every role, Everyone included");
    // The order is total: another page size gives the same sequence.
    assert.deepEqual(three.items.map((r) => r.id), ids);
    assert.equal(three.totalCount, two.totalCount);
  });

  // Each operation that would change the Everyone role is refused with 409 Identity.Roles.SystemRole. The refusal
  // comes before a check of the body or the user, so the requests are well formed and name a user that exists.
  const refused = [
    ["changing it", "PATCH", `/api/v1/roles/${EVERYONE}`, { name: "All" }, true],
    ["deleting it", "DELETE", `/api/v1/roles/${EVERYONE}`],
    ["granting a permission to it", "POST", `/api/v1/roles/${EVERYONE}/grants`, { permissions: ["Identity.Roles.Read"] }],
    ["taking a permission from it", "DELETE", `/api/v1/roles/${EVERYONE}/grants/Identity.Roles.Read`],
    ["giving it to a user", "PUT", `/api/v1/users/${userId}/roles/${EVERYONE}`],
    ["taking it from a user", "DELETE", `/api/v1/users/${userId}/roles/${EVERYONE}`]
  ];
  for (const [what, method, path, body, merge] of refused) {
    test(`${what} answers 409 ${SYSTEM_ROLE}`, async () => {
      const read = await admin("GET", `/api/v1/roles/${EVERYONE}`);
      const etag = read.headers.get("etag");
      const headers = { ...(merge ? { "content-type": "application/merge-patch+json" } : {}), ...(method === "PATCH" ? { "if-match": etag ?? '"1"' } : {}) };
      const res = await admin(method, path, body, headers);
      assertProblem(res, { status: 409, code: SYSTEM_ROLE });
    });
  }

  test("a new role named Everyone, in any case, answers 409 Identity.Roles.NameTaken", async () => {
    for (const name of ["Everyone", "EVERYONE", "everyone", "eVeRyOnE"]) {
      const res = await admin("POST", "/api/v1/roles", { name });
      if (res.status === 201) made.push(res.json?.id);
      assertProblem(res, { status: 409, code: "Identity.Roles.NameTaken" });
    }
  });
});

// Part 2. The permissions that declare heldByEveryone, as the contract lists them: spec/permissions.md, section 2, the
// Everyone bullet, "The list". Keep the two equal (scripts/manifest-checks.mjs keeps its own copy of the same list).
const SPEC_LIST = ["Identity.People.Read"];
const PEOPLE = "Identity.People.Read";
const skipPermissions = needs(cfg, "cap:everyoneRole", "cap:peopleLookup", "tenantALimited");

describe("everyone role: the permissions", { skip: skipPermissions }, () => {
  // What tenantALimited holds, and what its own roles give it (the roles' stored grants), so that the Everyone role's share is what is left.
  async function limitedUser() {
    const own = await request(cfg, { path: "/api/v1/me/access", principal: "tenantALimited" });
    assert.equal(own.status, 200, `the access endpoint of tenantALimited: ${own.status} ${own.text.slice(0, 200)}`);
    assert.ok(own.json.userId, "the access endpoint must return userId for tenantALimited");
    const user = await admin("GET", `/api/v1/users/${own.json.userId}`);
    assert.equal(user.status, 200, `reading tenantALimited's user: ${user.status} ${user.text.slice(0, 200)}`);
    assert.ok(Array.isArray(user.json.roleIds), "the users read must return roleIds");
    const fromRoles = new Set();
    let administrator = false;
    for (const roleId of user.json.roleIds) {
      const role = await admin("GET", `/api/v1/roles/${roleId}`);
      assert.equal(role.status, 200, `reading the role ${roleId}: ${role.status} ${role.text.slice(0, 200)}`);
      if (role.json.isAdministrator === true) administrator = true;
      for (const p of role.json.permissions ?? []) fromRoles.add(p);
    }
    return { permissions: own.json.permissions, fromRoles, administrator };
  }

  async function everyonePermissions() {
    const res = await admin("GET", `/api/v1/roles/${EVERYONE}`);
    assert.equal(res.status, 200, `the Everyone role: ${res.status} ${res.text.slice(0, 200)}`);
    assert.ok(Array.isArray(res.json.permissions), "the Everyone role lists its permissions");
    return res.json.permissions;
  }

  // Case 8.
  test("the permissions that the Everyone role holds are the spec's list", async () => {
    assert.deepEqual([...(await everyonePermissions())].sort(), [...SPEC_LIST].sort());
    // The list shows the same.
    const { items } = await pages(200);
    assert.deepEqual([...items.find((r) => r.id === EVERYONE).permissions].sort(), [...SPEC_LIST].sort());
  });

  // Case 1.
  test("a user whose roles do not give it holds the Everyone permission, the access endpoint lists it and the operation answers", async (t) => {
    const { permissions, fromRoles, administrator } = await limitedUser();
    if (administrator || fromRoles.has(PEOPLE)) return t.skip(`tenantALimited holds ${PEOPLE} through a role of its own, so it cannot be shown to come from the Everyone role`);
    assert.ok(permissions.includes(PEOPLE), `the access endpoint of a user with no role must list ${PEOPLE}: ${JSON.stringify(permissions)}`);
    const res = await request(cfg, { path: "/api/v1/user-lookup?limit=1", principal: "tenantALimited" });
    assert.equal(res.status, 200, `the operation that needs ${PEOPLE}: ${res.status} ${res.text.slice(0, 200)}`);
  });

  // Case 4.
  test("a user holds only what its roles and the Everyone role give: any other permission is held only through a role", async (t) => {
    const { permissions, fromRoles, administrator } = await limitedUser();
    if (administrator) return t.skip("tenantALimited is an administrator");
    const everyone = await everyonePermissions();
    const extra = permissions.filter((p) => !everyone.includes(p) && !fromRoles.has(p));
    assert.deepEqual(extra, [], `a user holds only what its roles and the Everyone role give, not ${JSON.stringify(extra)}`);
  });

  // Case 2.
  test("a disabled user holds none of the Everyone permissions", { skip: needs(cfg, "pl.disabledMember") }, async () => {
    const res = await request(cfg, { path: "/api/v1/user-lookup?limit=1", principal: "pl.disabledMember" });
    assertProblem(res, { status: 403, code: "Eolent.Forbidden" });
  });

  // Case 5.
  test("an agent passes a check for an Everyone permission only when it was granted explicitly", { skip: "not expressible over HTTP in this suite: the fixtures give tokens of users, and the suite has no way to make an agent or to grant it a permission (the backends' own tests cover it)" }, () => {});
});
