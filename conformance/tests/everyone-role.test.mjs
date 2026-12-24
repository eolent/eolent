// Category: the Everyone role in the roles API (spec/permissions.md, section 2, the Everyone bullet, "In the roles API";
// ADR 0038; plan docs/plans/everyone-role.md). Runs when the deployment claims the capability "everyoneRole".
//
// Only the cases that a real backend can run today are here: the roles list, the role by id, and the refusals. The cases
// that need a permission that carries `heldByEveryone` (held by every active user, not by an invited or a disabled one,
// the agent rule, an upgrade, an external source that is down, the list equal to the spec's, the refusals at declaration)
// follow with the people picker (plan P5), because no module declares such a permission in production yet.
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
  for (let page = 0; page < 1000; page++) {
    const q = `/api/v1/roles?limit=${limit}&includeTotal=true${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`;
    const res = await admin("GET", q);
    assert.equal(res.status, 200, `listing roles: ${res.status} ${res.text.slice(0, 300)}`);
    assert.ok(Array.isArray(res.json.items), "the list has items");
    assert.ok(res.json.items.length >= 1 && res.json.items.length <= limit, `a page of limit ${limit} holds 1 to ${limit} roles, not ${res.json.items.length}`);
    items.push(...res.json.items);
    totalCount = res.json.totalCount;
    cursor = res.json.nextCursor;
    if (!cursor) return { items, totalCount };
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
    const two = await pages(2);
    const ids = two.items.map((r) => r.id);
    assert.equal(new Set(ids).size, ids.length, "a page must not repeat a role of an earlier one");
    for (const r of roles) assert.ok(ids.includes(r.id), `the role ${r.id} must be listed`);
    assert.equal(ids.filter((id) => id === EVERYONE).length, 1, "Everyone is listed once in all the pages");
    assert.equal(two.totalCount, ids.length, "totalCount counts every role, Everyone included");
    // The order is total: another page size gives the same sequence.
    const three = await pages(3);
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
