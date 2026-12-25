// Category: own records (spec/record-access.md). Runs when the deployment claims the capability "recordAccess". The
// fixtures name a collection of each rule (person, department) and six principals of tenant A; the tests make the
// departments and the memberships they need and take them away at the end, so that the principals belong to no
// department of the suite between runs.

import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { loadConfig, needs } from "../lib/config.mjs";
import { request, listAll, waitFor } from "../lib/http.mjs";
import { assertProblem } from "../lib/problem.mjs";

const cfg = loadConfig();
// A deployment that does not claim the capability has no such fixtures: the category is skipped, never a crash.
const ra = cfg.fixtures.recordAccess ?? { principals: {}, person: {}, department: {} };
const who = (key) => `ra.${key}`;
const userId = (key) => ra.principals[key].userId;

const created = []; // departments to clean up
let d1; // the department of member1 and member2
let d2; // the department of the outsider

async function department(name) {
  const res = await request(cfg, { method: "POST", path: "/api/v1/departments", principal: who("admin"), body: { name: `${name} ${randomUUID()}` } });
  assert.equal(res.status, 201, `creating a department: ${res.status} ${res.text.slice(0, 200)}`);
  created.push(res.json.id);
  return res.json;
}

const member = (departmentId, key, method = "PUT") => request(cfg, { method, path: `/api/v1/departments/${departmentId}/members/${userId(key)}`, principal: who("admin") });

async function makeMember(departmentId, key) {
  const res = await member(departmentId, key);
  assert.equal(res.status, 204, `adding ${key} to a department: ${res.status} ${res.text.slice(0, 200)}`);
}

const departmentRecords = ra.department.collectionPath;
const personRecords = ra.person.collectionPath;

// Creates a record as a principal; returns the response.
const create = (collectionPath, principal, body) => request(cfg, { method: "POST", path: collectionPath, principal: who(principal), body });

async function created201(collectionPath, principal, body) {
  const res = await create(collectionPath, principal, body);
  assert.equal(res.status, 201, `creating a record as ${principal}: ${res.status} ${res.text.slice(0, 200)}`);
  return { path: `${collectionPath}/${res.json.id}`, id: res.json.id, body: res.json, etag: res.headers.get("etag") };
}

const register = (principal, extra = {}) => created201(departmentRecords, principal, { ...ra.department.createBody, departmentId: d1.id, ...extra });
const get = (path, principal) => request(cfg, { path, principal: who(principal) });
const change = (path, principal, etag, body) => request(cfg, { method: "PATCH", path, principal: who(principal), headers: { "if-match": etag, "content-type": "application/merge-patch+json" }, body });
const remove = (path, principal, etag) => request(cfg, { method: "DELETE", path, principal: who(principal), headers: { "if-match": etag } });
const notFound = (res) => assertProblem(res, { status: 404, code: "Eolent.NotFound" });
const absent = `${departmentRecords}/${randomUUID()}`;

function validationItem(res, code, pointer) {
  assertProblem(res, { status: 400, code: "Eolent.Validation" });
  const item = res.json.errors.find((e) => e.code === code);
  assert.ok(item, `no item ${code} in ${JSON.stringify(res.json.errors)}`);
  assert.equal(item.pointer, pointer);
}

describe("own records", { skip: needs(cfg, "cap:recordAccess") }, () => {
  before(async () => {
    d1 = await department("Conformance department one");
    d2 = await department("Conformance department two");
    await makeMember(d1.id, "member1");
    await makeMember(d1.id, "member2");
    await makeMember(d2.id, "outsider");
  });

  after(async () => {
    for (const id of created) {
      for (const key of ["member1", "member2", "outsider"]) await member(id, key, "DELETE");
      const res = await request(cfg, { path: `/api/v1/departments/${id}`, principal: who("admin") });
      if (res.status === 200) await request(cfg, { method: "PATCH", path: `/api/v1/departments/${id}`, principal: who("admin"), headers: { "if-match": res.headers.get("etag"), "content-type": "application/merge-patch+json" }, body: { isActive: false } });
    }
  });

  test("a record of a department is listed and opened by its members and by nobody else", async () => {
    const r = await register("member1");
    assert.equal(r.body.departmentId, d1.id);
    assert.equal((await get(r.path, "member2")).status, 200, "a member of the same department opens it");
    const own = await listAll(cfg, departmentRecords, who("member2"));
    assert.ok(own.items.some((x) => x.id === r.id), "a member of the same department lists it");
    const other = await listAll(cfg, departmentRecords, who("outsider"));
    assert.ok(!other.items.some((x) => x.id === r.id), "a person of another department lists it");
    notFound(await get(r.path, "outsider"));
  });

  test("the answer for a record the caller cannot see is the answer for an id that does not exist", async () => {
    const r = await register("member1");
    const hiddenAnswer = await get(r.path, "outsider");
    const missingAnswer = await get(absent, "outsider");
    const a = assertProblem(hiddenAnswer, { status: 404, code: "Eolent.NotFound" });
    const b = assertProblem(missingAnswer, { status: 404, code: "Eolent.NotFound" });
    assert.equal(a.title, b.title);
    assert.equal(a.detail, b.detail);
    assert.deepEqual(Object.keys(a).sort(), Object.keys(b).sort());
  });

  test("a count and a total leave a record the caller cannot see out", async () => {
    const r = await register("member1");
    const asAdmin = await request(cfg, { path: `${departmentRecords}?includeTotal=true&limit=1`, principal: who("admin") });
    const asOutsider = await request(cfg, { path: `${departmentRecords}?includeTotal=true&limit=1`, principal: who("outsider") });
    assert.equal(asAdmin.status, 200);
    assert.equal(asOutsider.status, 200);
    const all = await listAll(cfg, departmentRecords, who("outsider"));
    assert.equal(asOutsider.json.totalCount, all.items.length, "the total counts what the caller can list");
    assert.ok(asAdmin.json.totalCount > asOutsider.json.totalCount, `the total of a caller who sees all (${asAdmin.json.totalCount}) must exceed that of the outsider (${asOutsider.json.totalCount}); ${r.id}`);
  });

  test("a caller who holds readAll sees the record and needs writeAll to change one that is not theirs", async () => {
    const r = await register("member1");
    assert.equal((await get(r.path, "reader")).status, 200);
    assertProblem(await change(r.path, "reader", r.etag, { title: "changed by the reader" }), { status: 403, code: "Eolent.Forbidden" });
    assertProblem(await remove(r.path, "reader", r.etag), { status: 403, code: "Eolent.Forbidden" });
    const done = await change(r.path, "admin", r.etag, { title: "changed by the administrator" });
    assert.equal(done.status, 200, `the administrator holds writeAll: ${done.status} ${done.text.slice(0, 200)}`);
  });

  test("a change or a removal of a record the caller cannot see is not found", async () => {
    const r = await register("member1");
    notFound(await change(r.path, "outsider", r.etag, { title: "taken" }));
    notFound(await remove(r.path, "outsider", r.etag));
    assert.equal((await get(r.path, "member1")).status, 200, "the record is unchanged and still there");
  });

  test("a department the caller may not name is refused like a department that does not exist", async () => {
    const refused = await create(departmentRecords, "member1", { ...ra.department.createBody, departmentId: d2.id });
    validationItem(refused, "Eolent.Validation.UnknownValue", "/departmentId");
    const missing = await create(departmentRecords, "member1", { ...ra.department.createBody, departmentId: randomUUID() });
    validationItem(missing, "Eolent.Validation.UnknownValue", "/departmentId");
    assert.deepEqual(refused.json.errors, missing.json.errors, "the two answers are the same");
    const allowed = await create(departmentRecords, "admin", { ...ra.department.createBody, departmentId: d2.id });
    assert.equal(allowed.status, 201, "a caller who holds writeAll may name any department");
  });

  test("a caller who belongs to no department and names none cannot create a record of a department", async () => {
    validationItem(await create(departmentRecords, "auditor", ra.department.createBody), "Eolent.Validation.Required", "/departmentId");
  });

  test("a department that is no longer active cannot be named", async () => {
    const d3 = await department("Conformance inactive department");
    await makeMember(d3.id, "member1");
    const fresh = await request(cfg, { path: `/api/v1/departments/${d3.id}`, principal: who("admin") });
    const off = await request(cfg, { method: "PATCH", path: `/api/v1/departments/${d3.id}`, principal: who("admin"), headers: { "if-match": fresh.headers.get("etag"), "content-type": "application/merge-patch+json" }, body: { isActive: false } });
    assert.equal(off.status, 200, `deactivating: ${off.status} ${off.text.slice(0, 200)}`);
    validationItem(await create(departmentRecords, "member1", { ...ra.department.createBody, departmentId: d3.id }), "Eolent.Validation.UnknownValue", "/departmentId");
    const mine = await get("/api/v1/me/departments", "member1");
    assert.ok(!mine.json.items.some((x) => x.id === d3.id), "my departments lists active departments only");
    await member(d3.id, "member1", "DELETE");
  });

  test("giving a record to another department needs writeAll", async () => {
    const r = await register("member1");
    assertProblem(await change(r.path, "member1", r.etag, { departmentId: d2.id }), { status: 403, code: "Eolent.Forbidden" });
    const moved = await change(r.path, "admin", r.etag, { departmentId: d2.id });
    assert.equal(moved.status, 200, `giving away: ${moved.status} ${moved.text.slice(0, 200)}`);
    assert.equal((await get(r.path, "outsider")).status, 200, "the new department sees it");
    notFound(await get(r.path, "member1"));
  });

  test("a record of a person belongs to the person who created it", async () => {
    const r = await created201(personRecords, "member1", ra.person.createBody);
    assert.equal(r.body.ownerUserId, userId("member1"));
    notFound(await get(r.path, "member2"));
    const others = await listAll(cfg, personRecords, who("member2"));
    assert.ok(!others.items.some((x) => x.id === r.id), "another person lists it");
    assert.equal((await get(r.path, "reader")).status, 200, "readAll sees it");
    assert.equal((await get(r.path, "member1")).status, 200);
  });

  test("the owner of a record of a person is not taken from the body", async () => {
    const r = await created201(personRecords, "member1", { ...ra.person.createBody, ownerUserId: userId("member2") });
    assert.equal(r.body.ownerUserId, userId("member1"));
  });

  test("the unique value of a record the caller cannot see is the ordinary 409, without naming the record", { skip: ra.department.uniqueProperty === undefined && "the fixtures name no uniqueProperty" }, async () => {
    const value = `N-${randomUUID()}`;
    const first = await register("member1", { [ra.department.uniqueProperty]: value });
    const visible = await create(departmentRecords, "member2", { ...ra.department.createBody, departmentId: d1.id, [ra.department.uniqueProperty]: value });
    const hidden = await create(departmentRecords, "outsider", { ...ra.department.createBody, departmentId: d2.id, [ra.department.uniqueProperty]: value });
    assert.equal(visible.status, 409, `a clash with a visible record: ${visible.status}`);
    assert.equal(hidden.status, 409, `a clash with an invisible record: ${hidden.status}`);
    assert.equal(hidden.json.code, visible.json.code, "the same code for both");
    assert.ok(!hidden.text.includes(first.id), "the answer names no record");
    assert.ok(!hidden.text.includes(first.body.title ?? "\u0000"), "the answer holds nothing of the record");
  });

  test("adding and removing a member can be repeated, and a person of no tenant is not found", async () => {
    const d = await department("Conformance member department");
    for (const method of ["PUT", "PUT", "DELETE", "DELETE"]) {
      const res = await member(d.id, "member2", method);
      assert.equal(res.status, 204, `${method} a member: ${res.status}`);
    }
    const stranger = await request(cfg, { method: "PUT", path: `/api/v1/departments/${d.id}/members/${randomUUID()}`, principal: who("admin") });
    notFound(stranger);
  });

  test("my departments lists the active departments of the caller", async () => {
    const res = await get("/api/v1/me/departments", "member1");
    assert.equal(res.status, 200);
    const ids = res.json.items.map((x) => x.id);
    assert.ok(ids.includes(d1.id), "its own department");
    assert.ok(!ids.includes(d2.id), "not another person's department");
    const none = await get("/api/v1/me/departments", "auditor");
    assert.equal(none.status, 200);
    assert.deepEqual(none.json.items, []);
  });

  test("the files of a record the caller cannot see are not found", { skip: ra.department.files !== true && "the fixtures say the collection has no files" }, async () => {
    const r = await register("member1");
    assert.equal((await get(`${r.path}/files`, "member2")).status, 200);
    notFound(await get(`${r.path}/files`, "outsider"));
  });

  test("the audit log leaves out the entries about a record of an owned entity for a reader without readAll", { skip: needs(cfg, "cap:audit") }, async () => {
    const r = await register("member1");
    const filter = `/api/v1/audit-logs?filter[resource.id]=${r.id}`;
    const entry = await waitFor(cfg, async () => {
      const res = await request(cfg, { path: filter, principal: who("admin") });
      return res.status === 200 && res.json.items.length > 0 ? res.json.items[0] : undefined;
    });
    assert.ok(entry, "the administrator sees the entry of the create");
    const asAuditor = await request(cfg, { path: filter, principal: who("auditor") });
    assert.equal(asAuditor.status, 200);
    assert.deepEqual(asAuditor.json.items, [], "a reader without readAll sees no entry about the record");
    notFound(await request(cfg, { path: `/api/v1/audit-logs/${entry.id}`, principal: who("auditor") }));
  });
});
