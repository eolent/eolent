// Category: people lookup (spec/permissions.md section 2, the "Picking a person" bullet; plan docs/plans/people-picker.md,
// the eight conformance cases of section 4). Runs when the deployment claims the capability "peopleLookup".
//
// The suite cannot make an active user (a user becomes active by signing in), so the people it looks at are the two
// active users it has tokens for: tenantA's and tenantALimited's. The tests give them display names with a marker of
// this run in them (a lower-case ASCII word, so that a query for it matches the same way in every implementation) and put
// the names back at the end. They invite and disable people of their own to see that those are not returned.
//
// Names that decide case folding or the order are chosen so that the implementations agree: the case-insensitive match
// is tested with ASCII names only; the order is by Unicode code point (spec/permissions.md), tested with a few names in
// the Basic Multilingual Plane and, in a test of its own, one name above it against U+FF21, where UTF-16 order would
// differ.
//
// Not expressible over HTTP in this suite, and each backend keeps them in its own tests: an agent (cases 2 and 7) and an
// invited user's token (case 2), because the fixtures give tokens of users, and an invited user has none.

import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { loadConfig, needs, multiOnly } from "../lib/config.mjs";
import { request, listAll } from "../lib/http.mjs";
import { assertProblem } from "../lib/problem.mjs";

const cfg = loadConfig();
const skip = needs(cfg, "cap:peopleLookup", "tenantALimited");
const pl = cfg.fixtures.peopleLookup ?? {};
const domain = pl.emailDomain ?? "conformance.example";
const marker = `cfx${randomUUID().replaceAll("-", "").slice(0, 10)}`;
const PEOPLE = "Identity.People.Read";

const admin = (method, path, body, headers) => request(cfg, { method, path, principal: "tenantA", body, headers });
const people = (principal, query = "") => request(cfg, { path: `/api/v1/user-lookup${query}`, principal });
const q = (text) => `?q=${encodeURIComponent(text)}`;

async function ok(res, status, what) {
  assert.equal(res.status, status, `${what}: ${res.status} ${res.text.slice(0, 300)}`);
  return res.json;
}

// Every person the caller may pick, by following the cursor with the largest page.
async function everyone(principal, query = "") {
  const { res, items, truncated } = await listAll(cfg, `/api/v1/user-lookup${query}`, principal);
  assert.ok(!truncated, "the people list does not end");
  assert.equal(res?.status, 200, `listing people: ${res?.status} ${res?.text.slice(0, 300)}`);
  return items;
}

const ids = (items) => items.map((i) => i.id);
const low = (list) => list.map((x) => x.toLowerCase()); // ids are compared as the lower case canonical text
const names = (items) => items.map((i) => i.displayName);

// Code point order, the same as UTF-8 byte order (spec/permissions.md): what the contract names.
function byCodePoint(a, b) {
  const x = Array.from(a);
  const y = Array.from(b);
  for (let i = 0; i < Math.min(x.length, y.length); i++) {
    const d = x[i].codePointAt(0) - y[i].codePointAt(0);
    if (d !== 0) return d;
  }
  return x.length - y.length;
}
const sortKey = (item) => [item.displayName === null ? 1 : 0, item.displayName ?? "", item.id.toLowerCase()];
function compareKeys(a, b) {
  return a[0] - b[0] || byCodePoint(a[1], b[1]) || byCodePoint(a[2], b[2]);
}
// The list is in the contract's order, and the order is total: no two rows have the same key.
function assertTotalOrder(items, what) {
  for (let i = 1; i < items.length; i++) {
    assert.ok(compareKeys(sortKey(items[i - 1]), sortKey(items[i])) < 0, `${what}: row ${i} (${JSON.stringify(items[i])}) must come after row ${i - 1} (${JSON.stringify(items[i - 1])})`);
  }
}

let aId;
let lId;
const original = new Map(); // user id -> the display name before the tests, or null

async function setName(userId, name) {
  const read = await admin("GET", `/api/v1/users/${userId}`);
  await ok(read, 200, "reading a user");
  const etag = read.headers.get("etag") ?? (read.json.version === undefined ? undefined : `"${read.json.version}"`);
  const res = await admin("PATCH", `/api/v1/users/${userId}`, { displayName: name }, { "content-type": "application/merge-patch+json", ...(etag ? { "if-match": etag } : {}) });
  await ok(res, 200, `setting a display name to ${JSON.stringify(name)}`);
  const back = await ok(await admin("GET", `/api/v1/users/${userId}`), 200, "reading the user back");
  assert.equal(back.displayName ?? null, name, "the users read must return the display name that was set");
}

async function readUser(userId) {
  const user = await ok(await admin("GET", `/api/v1/users/${userId}`), 200, "reading a user");
  assert.ok("displayName" in user, "the users read must return displayName, so that the suite can set and restore it");
  return user;
}

const accessOf = async (principal) => {
  const res = await request(cfg, { path: "/api/v1/me/access", principal });
  await ok(res, 200, `the access endpoint of ${principal}`);
  return res.json;
};

// A person that is invited (and, if asked, disabled), with a display name of the run.
async function invited(label, { disable = false } = {}) {
  const email = `pl-${marker}-${label.toLowerCase().replace(/[^a-z0-9]+/g, "-")}@${domain}`;
  const user = await ok(await admin("POST", "/api/v1/users", { email, displayName: `${marker} ${label}` }), 201, "inviting a person");
  await setName(user.id, `${marker} ${label}`);
  if (disable) await ok(await admin("POST", `/api/v1/users/${user.id}/actions/disable`), 200, "disabling a person");
  return { id: user.id, email };
}

describe("people lookup", { skip }, () => {
  before(async () => {
    if (skip) return;
    aId = (await accessOf("tenantA")).userId;
    lId = (await accessOf("tenantALimited")).userId;
    assert.ok(aId && lId, "the access endpoint must return userId for tenantA and tenantALimited");
    assert.notEqual(aId, lId, "tenantA and tenantALimited must be two users");
    for (const id of [aId, lId]) original.set(id, (await readUser(id)).displayName ?? null);
    // Clearing a name is how the tests make an unnamed user: it must work.
    await setName(lId, null);
  });

  after(async () => {
    if (skip) return;
    for (const [id, name] of original) {
      try {
        await setName(id, name);
      } catch (error) {
        console.error(`could not put the display name of ${id} back: ${error.message}`);
      }
    }
  });

  // Case 1.
  test("any active user gets the active people as an id and a display name and nothing else", async () => {
    await setName(aId, `${marker} Alice Alpha`);
    await setName(lId, `${marker} Lena Limited`);
    const emails = [(await readUser(aId)).email, (await readUser(lId)).email].filter(Boolean);
    const lists = {};
    for (const principal of ["tenantA", "tenantALimited"]) {
      const first = await people(principal, "?limit=200");
      await ok(first, 200, `the lookup for ${principal}`);
      for (const email of emails) assert.ok(!first.text.toLowerCase().includes(email.toLowerCase()), `the answer must not contain the address ${email}`);
      const items = await everyone(principal);
      for (const item of items) {
        assert.deepEqual(Object.keys(item).sort(), ["displayName", "id"], `an item is exactly { id, displayName }: ${JSON.stringify(item)}`);
        assert.equal(typeof item.id, "string");
        assert.ok(item.displayName === null || typeof item.displayName === "string", "displayName is a string or null");
      }
      assert.ok(items.some((i) => i.id === aId && i.displayName === `${marker} Alice Alpha`), `${principal} must see tenantA's user with its name`);
      assert.ok(items.some((i) => i.id === lId && i.displayName === `${marker} Lena Limited`), `${principal} must see tenantALimited's user with its name`);
      lists[principal] = ids(items);
    }
    assert.deepEqual(lists.tenantALimited, lists.tenantA, "a user with no role and the administrator get the same people");
  });

  // Case 2.
  test("a disabled user is refused with 403 Eolent.Forbidden", { skip: needs(cfg, "pl.disabledMember") }, async () => {
    assertProblem(await people("pl.disabledMember"), { status: 403, code: "Eolent.Forbidden" });
    assertProblem(await people("pl.disabledMember", q(marker)), { status: 403, code: "Eolent.Forbidden" });
  });

  test("an unauthenticated request is 401", async () => {
    assertProblem(await request(cfg, { path: "/api/v1/user-lookup" }), { status: 401, code: "Eolent.Unauthenticated" });
  });

  test("an invited user and an agent without an explicit grant are refused with 403 Eolent.Forbidden", { skip: "not expressible over HTTP in this suite: an invited user has no token, and the fixtures give tokens of users, so the suite has no way to make an agent or to grant it a permission (the backends' own tests cover both)" }, () => {});

  test("the group Identity.Users does not contain the permission: it is a tenant permission with no parent", async () => {
    const listed = (await ok(await admin("GET", "/api/v1/permissions"), 200, "listing the permissions")).items;
    const byName = new Map(listed.map((x) => [x.name, x]));
    const own = byName.get(PEOPLE);
    assert.ok(own, `the permission list has no ${PEOPLE}`);
    assert.ok(own.parent === null || own.parent === undefined, `${PEOPLE} must have no parent, it has ${own.parent}`);
    for (let name = own.parent, steps = 0; name && steps < 20; name = byName.get(name)?.parent, steps++) assert.notEqual(name, "Identity.Users", `${PEOPLE} must not be below the group Identity.Users`);
    // What an interface that grants the group Identity.Users gives: every permission below it, at any depth.
    const below = (x) => {
      for (let name = x.parent, steps = 0; name && steps < 20; name = byName.get(name)?.parent, steps++) if (name === "Identity.Users") return true;
      return false;
    };
    assert.ok(!listed.filter(below).some((x) => x.name === PEOPLE), `${PEOPLE} is not below the group Identity.Users`);
  });

  // Case 3.
  test("q matches the display name without regard to case, and never an e-mail address", async () => {
    await setName(aId, `${marker} Alice Alpha`);
    await setName(lId, `${marker} Lena Limited`);
    const both = low([aId, lId]).sort();
    const found = async (text) => {
      const items = await everyone("tenantALimited", q(text));
      for (const item of items) assert.ok(item.displayName !== null && item.displayName.toLowerCase().includes(text.toLowerCase()), `q=${text} returned ${JSON.stringify(item)}, whose name does not contain it`);
      return items;
    };
    assert.deepEqual(low(ids(await found(marker))).sort(), both);
    assert.deepEqual(low(ids(await found(marker.toUpperCase()))).sort(), both);
    assert.deepEqual(low(ids(await found(`${marker} ALICE`))), low([aId]));
    assert.deepEqual(low(ids(await found(`${marker} alice aLpHa`))), low([aId]));
    assert.deepEqual(low(ids(await found(`${marker} lena`))), low([lId]));
    assert.deepEqual(low(ids(await found(`${marker} LENA lIMiTeD`))), low([lId]));
    assert.deepEqual(ids(await found(`${marker} nobody`)), []);

    // Nothing of an address finds its person: the whole address, its local part and its domain.
    for (const [id, name] of [[aId, "alice alpha"], [lId, "lena limited"]]) {
      const email = (await readUser(id)).email;
      assert.ok(email, "the users read must return email, so that the suite can look for it");
      const [local, host] = email.split("@");
      assert.deepEqual(await everyone("tenantALimited", q(email)), [], `the address ${email} as q finds nobody`);
      for (const text of [local, host, `@${host}`]) {
        if (name.includes(text.toLowerCase())) continue; // the name happens to contain it: a legitimate match
        assert.ok(!ids(await found(text)).includes(id), `q=${text}, a part of the address, found the user by its address`);
      }
    }
  });

  // Case 4.
  test("an invited user and a disabled user are not returned", async () => {
    await setName(aId, `${marker} Alice Alpha`);
    const ivan = await invited("Ivan Invited");
    const dora = await invited("Dora Disabled", { disable: true });
    for (const principal of ["tenantA", "tenantALimited"]) {
      const named = await everyone(principal, q(marker));
      assert.ok(named.some((i) => i.id === aId), "the active user is returned");
      for (const person of [ivan, dora]) assert.ok(!ids(named).includes(person.id), `${person.id} is invited or disabled and must not be returned`);
      assert.deepEqual(await everyone(principal, q(`${marker} Ivan`)), []);
      assert.deepEqual(await everyone(principal, q(`${marker} Dora`)), []);
      const all = await everyone(principal);
      for (const person of [ivan, dora]) assert.ok(!ids(all).includes(person.id), `${person.id} must not be in the list without a query either`);
    }
  });

  // Case 5.
  test("another tenant's people are never returned", { skip: needs(cfg, "tenantB") || multiOnly(cfg) }, async () => {
    await setName(aId, `${marker} Alice Alpha`);
    const bId = (await accessOf("tenantB")).userId;
    assert.ok(bId, "the access endpoint must return userId for tenantB");
    const theirs = await everyone("tenantB");
    const mine = await everyone("tenantA");
    assert.ok(ids(theirs).includes(bId), "tenant B's own user is in tenant B's list");
    for (const id of ids(mine)) assert.ok(!ids(theirs).includes(id), `tenant A's person ${id} appears in tenant B's list`);
    assert.ok(!ids(mine).includes(bId), "tenant B's user appears in tenant A's list");
    assert.deepEqual(await everyone("tenantB", q(marker)), [], "tenant B cannot find tenant A's names");
    const counted = await ok(await people("tenantB", "?includeTotal=true&limit=200"), 200, "tenant B's list with a total");
    assert.equal(counted.totalCount, theirs.length, "tenant B's total counts only tenant B's people");
  });

  // Case 6.
  describe("limits, order and paging", () => {
    test("a limit outside 1 to 200, another sort, a descending sort, a filter and a cursor that is none are 400 Eolent.Validation", async () => {
      for (const query of ["?limit=201", "?limit=0", "?limit=-1", "?limit=abc", "?sort=createdAt", "?sort=-displayName", "?filter%5Bstatus%5D=active", "?cursor=not-a-cursor"]) {
        const problem = assertProblem(await people("tenantALimited", query), { status: 400, code: "Eolent.Validation" });
        assert.ok(Array.isArray(problem.errors) && problem.errors.length > 0, `${query}: a validation error has items`);
        if (query.startsWith("?limit=")) assert.ok(problem.errors.some((e) => e.parameter === "limit"), `${query}: an item names the parameter limit: ${JSON.stringify(problem.errors)}`);
      }
      for (const query of ["?limit=1", "?limit=200", "?sort=displayName", `${q(marker)}&limit=20`]) await ok(await people("tenantALimited", query), 200, `the lookup with ${query}`);
    });

    test("the order is the masked display name, by code point with no case folding, then the id", async () => {
      const first = async (a, l, expected, what) => {
        await setName(aId, a ? `${marker} ${a}` : null);
        await setName(lId, l ? `${marker} ${l}` : null);
        const items = await everyone("tenantALimited", q(marker));
        assert.deepEqual(low(ids(items)), low(expected), `${what}: ${JSON.stringify(names(items))}`);
        assertTotalOrder(items, what);
      };
      await first("b", "B", [lId, aId], "an upper case letter comes before a lower case one (no case folding)");
      await first("Z", "a", [aId, lId], "Z before a: code point order, not the alphabet");
      await first("Álvaro", "zoe", [lId, aId], "z before an accented A: no locale collation");
      const same = [aId, lId].sort((x, y) => byCodePoint(x.toLowerCase(), y.toLowerCase()));
      await first("same", "same", same, "equal names are ordered by the lower case id");
      await setName(aId, `${marker} Alice Alpha`);
      await setName(lId, `${marker} Lena Limited`);
      assertTotalOrder(await everyone("tenantA"), "the whole list");
    });

    test("names are ordered by code point, not by UTF-16 unit: U+FF21 comes before a character above U+FFFF", async () => {
      await setName(aId, `${marker} \u{1F600}`);
      await setName(lId, `${marker} Ａ`);
      const items = await everyone("tenantALimited", q(marker));
      assert.deepEqual(low(ids(items)), low([lId, aId]), JSON.stringify(names(items)));
      assertTotalOrder(await everyone("tenantA"), "the whole list");
    });

    test("an unnamed user comes after every named user, by id, and its name is null", async () => {
      await setName(aId, `${marker} Named`);
      await setName(lId, null);
      const items = await everyone("tenantALimited");
      const firstUnnamed = items.findIndex((i) => i.displayName === null);
      assert.ok(firstUnnamed >= 0, "an unnamed user is returned when the query is empty");
      for (const item of items.slice(firstUnnamed)) assert.equal(item.displayName, null, "after the first unnamed user every row is unnamed");
      const tail = ids(items.slice(firstUnnamed)).map((x) => x.toLowerCase());
      assert.deepEqual(tail, [...tail].sort(byCodePoint), "the unnamed users are ordered by id");
      const unnamed = items.find((i) => i.id === lId);
      assert.ok(unnamed, "the user whose name was cleared is returned");
      assert.ok("displayName" in unnamed, "the name of an unnamed user is present, as null");
      assert.ok(items.findIndex((i) => i.id === aId) < items.findIndex((i) => i.id === lId), "a named user comes before an unnamed one");
      assertTotalOrder(items, "the whole list");
    });

    test("a page carries nextCursor, paging neither skips nor repeats a row, and totalCount appears only with includeTotal=true", async () => {
      await setName(aId, `${marker} p1`);
      await setName(lId, `${marker} p2`);
      // The two people of the run, one at a time.
      const one = await ok(await people("tenantALimited", `${q(marker)}&limit=1&includeTotal=true`), 200, "the first page");
      assert.deepEqual(low(ids(one.items)), low([aId]));
      assert.equal(one.totalCount, 2);
      assert.ok(typeof one.nextCursor === "string" && one.nextCursor.length > 0, "a page with more rows has a nextCursor");
      const two = await ok(await people("tenantALimited", `${q(marker)}&limit=1&includeTotal=true&cursor=${encodeURIComponent(one.nextCursor)}`), 200, "the second page");
      assert.deepEqual(low(ids(two.items)), low([lId]));
      assert.equal(two.totalCount, 2);
      assert.ok(two.nextCursor === null || two.nextCursor === undefined, "the last page has no nextCursor");

      // Everybody, walked in pages of a third of the list: the same rows in the same order as one long page, none twice.
      const whole = await everyone("tenantALimited");
      const size = Math.max(1, Math.ceil(whole.length / 3));
      const walked = [];
      let cursor;
      let pages = 0;
      do {
        const res = await ok(await people("tenantALimited", `?limit=${size}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`), 200, "a page of the walk");
        assert.ok(res.items.length >= 1 && res.items.length <= size, `a page of limit ${size} has 1 to ${size} rows, not ${res.items.length}`);
        assert.ok(!("totalCount" in res), "totalCount is left out unless includeTotal=true");
        walked.push(...res.items);
        cursor = res.nextCursor ?? undefined;
      } while (cursor && ++pages < 1000);
      assert.deepEqual(low(ids(walked)), low(ids(whole)), "paging returns the rows of the whole list, none skipped or repeated");
      for (const query of ["", "?includeTotal=false"]) assert.ok(!("totalCount" in (await ok(await people("tenantALimited", query), 200, "a list without a total"))), `no totalCount for "${query}"`);
      const total = await ok(await people("tenantALimited", "?includeTotal=true&limit=1"), 200, "a list with a total");
      assert.equal(total.totalCount, whole.length, "totalCount counts every person that the caller may pick");
    });
  });

  // Case 7.
  test("an agent holds the permission only when it was granted explicitly", { skip: "not expressible over HTTP in this suite: the fixtures give tokens of users, and the suite has no way to make an agent or to grant it a permission (the backends' own tests cover it)" }, () => {});

  // Case 8.
  test("a display name that is an address is returned as no name and found by no query, and an address as q finds nobody", async () => {
    const address = `${marker}-ann@elsewhere.example`;
    await setName(aId, address);
    await setName(lId, `${marker} Lena`);
    // Nothing that matches the text of the name finds the user, not even the whole address or the part before the @.
    for (const text of [address, `${marker}-ann@`, `${marker}-ann`, "@", "ann@elsewhere", "elsewhere.example"]) {
      const items = await everyone("tenantALimited", q(text));
      assert.ok(!ids(items).includes(aId), `q=${text} must not find a user whose display name is an address`);
      if (text.includes("@")) assert.deepEqual(items, [], `q=${text} contains an @ and matches no name`);
    }
    // The name of the run is held by one person only: the other one.
    assert.deepEqual(low(ids(await everyone("tenantALimited", q(marker)))), low([lId]));
    // Without a query the user is returned, with a null name, like an unnamed user, and the address is shown nowhere.
    const res = await people("tenantALimited", "?limit=200");
    await ok(res, 200, "the list");
    assert.ok(!res.text.includes("elsewhere.example"), "the address that was typed as a name must not be in the answer");
    const all = await everyone("tenantALimited");
    const masked = all.find((i) => i.id === aId);
    assert.ok(masked, "the user is returned when the query is empty");
    assert.equal(masked.displayName, null);
    assertTotalOrder(all, "the whole list");

    // An address typed as q finds nobody: nobody's name contains an @ that is shown.
    for (const id of [aId, lId]) {
      const email = (await readUser(id)).email;
      assert.ok(email, "the users read must return email");
      assert.deepEqual(await everyone("tenantALimited", q(email)), [], `the address ${email} as q finds nobody`);
    }

    // An unnamed user is never matched by a query.
    await setName(aId, null);
    await setName(lId, null);
    for (const text of [marker, "a", "e", "-", "0"]) {
      const items = await everyone("tenantALimited", q(text));
      for (const item of items) assert.notEqual(item.displayName, null, `q=${text} returned an unnamed user: ${JSON.stringify(item)}`);
      assert.ok(!ids(items).includes(aId) && !ids(items).includes(lId), `q=${text} must not find an unnamed user`);
    }
    const all2 = await everyone("tenantALimited");
    assert.ok(ids(all2).includes(aId) && ids(all2).includes(lId), "the unnamed users are in the list when the query is empty");
  });
});
