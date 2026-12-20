// Category: sign-in reset (spec/permissions.md section 2, the reset bullet; ADR 0037 and its amendment; plan
// docs/plans/reset-new-address-permission.md, section 4). Runs when the deployment claims the capability "signInReset".
// The fixtures name two principals of tenant A: an administrator of the tenant, and a delegate who holds no role of
// their own. The tests give the delegate roles that they make and take them away at the end, so the delegate holds
// nothing between runs. The people that the tests reset are invited users that they make.

import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { loadConfig, needs } from "../lib/config.mjs";
import { request, waitFor } from "../lib/http.mjs";
import { assertProblem } from "../lib/problem.mjs";

const cfg = loadConfig();
// A deployment that does not claim the capability has no such fixtures: the category is skipped, never a crash.
const sr = cfg.fixtures.signInReset ?? { principals: { admin: { userId: "" }, delegate: { userId: "" } } };
const domain = sr.emailDomain ?? "conformance.example";
const who = (key) => `sr.${key}`;
const delegateId = sr.principals.delegate.userId;

const RESET = "Identity.Users.ResetSignIn";
const NEW_ADDRESS = "Identity.Users.ResetSignIn.NewAddress";
const DISABLE = "Identity.Users.Disable";
const watched = [RESET, NEW_ADDRESS, DISABLE];

const admin = (method, path, body) => request(cfg, { method, path, principal: who("admin"), body });
const unique = () => `sr-${randomUUID().slice(0, 12)}@${domain}`;
const reset = (principal, userId, body) => request(cfg, { method: "POST", path: `/api/v1/users/${userId}/actions/reset-sign-in`, principal: who(principal), ...(body === undefined ? {} : { body }) });

async function ok(res, status, what) {
  assert.equal(res.status, status, `${what}: ${res.status} ${res.text.slice(0, 300)}`);
  return res.json;
}

const roleIdsOfTests = []; // the roles the tests made, so the delegate's can be taken away
const givenToDelegate = [];
const assignmentsOfTests = []; // [userId, roleId] of the people invited with roles

// A role with exactly these permissions, made by the administrator.
async function makeRole(permissions) {
  const role = await ok(await admin("POST", "/api/v1/roles", { name: `Conformance reset ${randomUUID()}` }), 201, "creating a role");
  roleIdsOfTests.push(role.id);
  if (permissions.length > 0) await ok(await admin("POST", `/api/v1/roles/${role.id}/grants`, { permissions }), 200, `granting ${permissions.length} permissions`);
  return role.id;
}

// The delegate's permissions. Anything but a 200 with a list is an error, never "holds nothing": the caller of a wait
// treats a throw as "not yet" until its deadline.
async function access() {
  const res = await request(cfg, { path: "/api/v1/me/access", principal: who("delegate") });
  assert.equal(res.status, 200, `the delegate's access: ${res.status} ${res.text.slice(0, 200)}`);
  assert.ok(Array.isArray(res.json?.permissions), "the access answer has a permissions list");
  return res.json.permissions;
}

// Makes the delegate hold exactly these permissions (of the ones the tests watch: nothing else is looked at) and waits
// until the deployment says so, which can take the 60 seconds that it may cache effective permissions.
async function delegateHolds(permissions) {
  for (const id of givenToDelegate.splice(0)) await admin("DELETE", `/api/v1/users/${delegateId}/roles/${id}`);
  if (permissions.length > 0) {
    const id = await makeRole(permissions);
    await ok(await admin("PUT", `/api/v1/users/${delegateId}/roles/${id}`), 200, "giving the delegate a role");
    givenToDelegate.push(id);
  }
  const done = await waitFor(cfg, async () => {
    let held;
    try {
      held = new Set(await access());
    } catch {
      return false; // not an answer: try again until the deadline
    }
    return watched.every((p) => held.has(p) === permissions.includes(p));
  }, { waitMs: cfg.grantsWaitMs, intervalMs: 500 });
  assert.ok(done, `the delegate does not hold exactly ${JSON.stringify(permissions.filter((p) => watched.includes(p)))} of ${JSON.stringify(watched)} after ${cfg.grantsWaitMs} ms`);
}

// A person that the tests can reset: invited, with the roles named.
async function person(roleIds = []) {
  const email = unique();
  const user = await ok(await admin("POST", "/api/v1/users", { email, roleIds }), 201, "inviting a person");
  for (const roleId of roleIds) assignmentsOfTests.push([user.id, roleId]);
  return { id: user.id, email };
}

async function disabledPerson() {
  const p = await person();
  await ok(await admin("POST", `/api/v1/users/${p.id}/actions/disable`), 200, "disabling a person");
  return p;
}

// 403 Eolent.PermissionNotHeld with one item at /email that names the new address permission.
function assertNewAddressRefused(res) {
  const problem = assertProblem(res, { status: 403, code: "Eolent.PermissionNotHeld" });
  const item = problem.errors?.find((e) => e.pointer === "/email");
  assert.ok(item, `no item at /email in ${JSON.stringify(problem.errors)}`);
  assert.equal(item.code, "Eolent.PermissionNotHeld");
  assert.ok(String(item.detail).includes(NEW_ADDRESS), `the item does not name ${NEW_ADDRESS}: ${JSON.stringify(item)}`);
}

// The reset answers 200 for the same person, and the person read back by the administrator has the new address (the
// answer is not trusted: a reset that answers 200 and stores nothing must fail).
// The read-back is a named optional step: where the users read returns no `email` (the contract that fixes it is the
// identity module's, which this repository does not define), the step is skipped with a visible message.
async function assertMoved(res, person, address, t) {
  const user = await ok(res, 200, "the reset");
  assert.equal(user.id, person.id, "the same person");
  const stored = await ok(await admin("GET", `/api/v1/users/${person.id}`), 200, "reading the person back");
  assert.equal(stored.id, person.id);
  if (stored.email === undefined) {
    const message = "the users read returns no email: the read-back of the stored address is skipped";
    console.warn(`WARNING sign-in reset: ${message}`);
    t.diagnostic(message);
    return;
  }
  assert.equal(String(stored.email).toLowerCase(), address.toLowerCase(), "the stored address is the new one");
}

describe("sign-in reset", { skip: needs(cfg, "cap:signInReset") }, () => {
  // The delegate holds nothing between runs: roles left by an earlier run that was killed or failed are taken away first.
  before(async () => {
    const user = await ok(await admin("GET", `/api/v1/users/${delegateId}`), 200, "reading the delegate");
    assert.ok(Array.isArray(user.roleIds), "the user read has roleIds");
    for (const id of user.roleIds) {
      const res = await admin("DELETE", `/api/v1/users/${delegateId}/roles/${id}`);
      assert.ok([200, 204, 404].includes(res.status), `taking a leftover role from the delegate: ${res.status} ${res.text.slice(0, 200)}`);
    }
  });

  // Takes the assignments away first, then deletes the roles, and fails with a list of what is left, so that leftovers show.
  after(async () => {
    const left = [];
    const done = new Set([200, 204, 404]);
    const clean = async (what, method, path) => {
      const res = await admin(method, path);
      if (!done.has(res.status)) left.push(`${what}: ${method} ${path} answered ${res.status} ${res.text.slice(0, 120)}`);
    };
    for (const id of givenToDelegate.splice(0)) await clean("a role of the delegate", "DELETE", `/api/v1/users/${delegateId}/roles/${id}`);
    for (const [userId, roleId] of assignmentsOfTests) await clean("a role of an invited person", "DELETE", `/api/v1/users/${userId}/roles/${roleId}`);
    for (const id of roleIdsOfTests) await clean("a role", "DELETE", `/api/v1/roles/${id}`);
    assert.equal(left.length, 0, `the suite could not clean up ${left.length} item(s):\n${left.join("\n")}`);
  });

  // Case 1.
  test("the tenant administrator resets a person with a new address", async (t) => {
    // The administrator holds the permission by being the administrator: nothing was granted to them by the tests.
    assert.ok((await request(cfg, { path: "/api/v1/me/access", principal: who("admin") })).json.permissions.includes(NEW_ADDRESS), "the access endpoint lists the new address permission for the administrator");
    const p = await person();
    const address = unique();
    await assertMoved(await reset("admin", p.id, { email: address }), p, address, t);
  });

  // Case 2.
  test("a caller whose role holds only Identity.Users.ResetSignIn is refused a new address at /email and resets without one", async () => {
    await delegateHolds([RESET]);
    const p = await person();
    assertNewAddressRefused(await reset("delegate", p.id, { email: unique() }));
    // Nothing changed: the person is still the one invited, and can be reset without an address.
    await ok(await reset("delegate", p.id), 200, "the reset without an address");
  });

  // Case 3.
  test("a role that was given the new address permission passes with a new address", async (t) => {
    await delegateHolds([RESET, NEW_ADDRESS]);
    const p = await person();
    const address = unique();
    await assertMoved(await reset("delegate", p.id, { email: address }), p, address, t);
  });

  // Case 4 needs a caller that is an agent.
  test("an agent acting for the administrator needs the new address permission granted explicitly", { skip: "not expressible over HTTP in this suite: the fixtures give tokens of users, and the suite has no way to make an agent or to grant it permissions. Each implementation covers this case in its own tests (permission contract, section 2: an agent holds the permission only when it was granted it explicitly)" }, () => {});

  // Case 5.
  test("a caller without Identity.Users.ResetSignIn is forbidden whatever the body holds, also with the new address permission", async () => {
    const p = await person();
    for (const held of [[NEW_ADDRESS], []]) {
      await delegateHolds(held);
      for (const body of [undefined, { email: unique() }, { email: "not an address" }]) {
        assertProblem(await reset("delegate", p.id, body), { status: 403, code: "Eolent.Forbidden" });
      }
    }
  });

  // Not a case of the plan: the operation's permission is checked before its body is read.
  test("a malformed body from a caller without Identity.Users.ResetSignIn is 403 Forbidden, not a validation error", async () => {
    await delegateHolds([]);
    const p = await person();
    const res = await request(cfg, { method: "POST", path: `/api/v1/users/${p.id}/actions/reset-sign-in`, principal: who("delegate"), rawBody: "{not json" });
    assertProblem(res, { status: 403, code: "Eolent.Forbidden" });
  });

  // Case 6.
  test("granting the group Identity.Users does not give the new address permission", async () => {
    const listed = (await ok(await admin("GET", "/api/v1/permissions"), 200, "listing the permissions")).items;
    const byName = new Map(listed.map((x) => [x.name, x]));
    const own = byName.get(NEW_ADDRESS);
    assert.ok(own, `the permission list has no ${NEW_ADDRESS}`);
    assert.ok(own.parent === null || own.parent === undefined, `${NEW_ADDRESS} must have no parent, it has ${own.parent}`);
    // What an interface that grants the group Identity.Users gives: every permission below it, at any depth.
    const below = (x) => {
      for (let name = x.parent, steps = 0; name && steps < 20; name = byName.get(name)?.parent, steps++) if (name === "Identity.Users") return true;
      return false;
    };
    const group = listed.filter(below).map((x) => x.name);
    assert.ok(group.includes(RESET), `${RESET} is below the group Identity.Users`);
    assert.ok(!group.includes(NEW_ADDRESS), `${NEW_ADDRESS} is not below the group Identity.Users`);
    await delegateHolds(group);
    const p = await person();
    assertNewAddressRefused(await reset("delegate", p.id, { email: unique() }));
  });

  // Case 7.
  describe("the order of the refusals", () => {
    test("an unknown person is 404 before the new address refusal", async () => {
      await delegateHolds([RESET]);
      assertProblem(await reset("delegate", randomUUID(), { email: unique() }), { status: 404, code: "Eolent.NotFound" });
    });

    test("a permission of the person's roles that the caller lacks is refused before the new address refusal", async () => {
      await delegateHolds([RESET]);
      const disabler = await makeRole([DISABLE]);
      const p = await person([disabler]);
      const res = await reset("delegate", p.id, { email: unique() });
      const problem = assertProblem(res, { status: 403, code: "Eolent.PermissionNotHeld" });
      assert.ok(problem.errors?.some((e) => String(e.detail).includes(DISABLE)), `no item names ${DISABLE}: ${JSON.stringify(problem.errors)}`);
      assert.ok(!res.text.includes(NEW_ADDRESS), "the answer names the roles' permission, not the new address permission");
    });

    test("the new address refusal comes before the conflicts of oneself, a disabled person and a taken address", async () => {
      await delegateHolds([RESET]);
      assertNewAddressRefused(await reset("delegate", delegateId, { email: unique() }));
      const off = await disabledPerson();
      assertNewAddressRefused(await reset("delegate", off.id, { email: unique() }));
      const holder = await person();
      const plain = await person();
      assertNewAddressRefused(await reset("delegate", plain.id, { email: holder.email }));
      // The same callers without an address reach the conflicts, and one who may give an address gets the conflict of a taken one.
      assertProblem(await reset("delegate", delegateId), { status: 409, code: "Identity.Users.ResetSelf" });
      assertProblem(await reset("delegate", off.id), { status: 409, code: "Identity.Users.ResetDisabled" });
      assertProblem(await reset("admin", plain.id, { email: holder.email }), { status: 409, code: "Identity.Users.EmailTaken" });
      assertProblem(await reset("admin", off.id, { email: unique() }), { status: 409, code: "Identity.Users.ResetDisabled" });
    });
  });
});
