// Category: soft delete (spec/soft-delete.md). Runs when the deployment claims the capability "softDelete". The fixtures
// name an entity with softDelete true and the principals that hold its permissions in different combinations. Every test
// creates records of its own and purges what it deletes, so a run leaves no deleted record behind.

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { loadConfig, needs, multiOnly } from "../lib/config.mjs";
import { request, listAll, waitFor } from "../lib/http.mjs";
import { assertProblem } from "../lib/problem.mjs";

const cfg = loadConfig();
// A deployment that does not claim the capability has no such fixtures: the category is skipped, never a crash.
const sd = cfg.fixtures.softDelete ?? { collectionPath: "/", createBody: {}, uniqueProperty: "x", principals: {} };
const base = sd.collectionPath;
const who = (key) => (key === "admin" ? "tenantA" : key === "other" ? "tenantB" : `sd.${key}`);

const notFound = (res) => assertProblem(res, { status: 404, code: "Eolent.NotFound" });
const forbidden = (res) => assertProblem(res, { status: 403, code: "Eolent.Forbidden" });

// A unique value for the entity's unique property, with a prefix that q finds.
const fresh = () => `sd${randomUUID().replaceAll("-", "").slice(0, 16)}`;

async function create(principal = "admin", value = fresh()) {
  const res = await request(cfg, { method: "POST", path: base, principal: who(principal), body: { ...sd.createBody, [sd.uniqueProperty]: value } });
  assert.equal(res.status, 201, `creating a record: ${res.status} ${res.text.slice(0, 200)}`);
  return { id: res.json.id, path: `${base}/${res.json.id}`, value, body: res.json, etag: res.headers.get("etag") };
}

const get = (path, principal = "admin") => request(cfg, { path, principal: who(principal) });
const etagOf = async (path, principal = "admin") => {
  const res = await get(path, principal);
  assert.equal(res.status, 200, `reading ${path}: ${res.status}`);
  return res.headers.get("etag");
};
async function del(record, principal = "admin") {
  const etag = await etagOf(record.path, principal);
  return request(cfg, { method: "DELETE", path: record.path, principal: who(principal), headers: etag ? { "if-match": etag } : {} });
}
async function deleted(record, principal = "admin") {
  const res = await del(record, principal);
  assert.equal(res.status, 204, `deleting: ${res.status} ${res.text.slice(0, 200)}`);
}
const restore = (record, principal = "admin") => request(cfg, { method: "POST", path: `${record.path}/actions/restore`, principal: who(principal) });
const purge = (record, principal = "admin") => request(cfg, { method: "POST", path: `${record.path}/actions/purge`, principal: who(principal) });
const deletedList = (principal = "admin", query = "") => listAll(cfg, `${base}?filter[deleted]=true${query}`, who(principal));
const live = (principal = "admin", query = "") => listAll(cfg, query ? `${base}?${query}` : base, who(principal));

// Removes a deleted record for good, whatever a failed test left.
async function cleanup(...records) {
  for (const r of records) {
    const open = await get(r.path);
    if (open.status === 200) await request(cfg, { method: "DELETE", path: r.path, principal: "tenantA", headers: open.headers.get("etag") ? { "if-match": open.headers.get("etag") } : {} });
    await purge(r);
  }
}

async function entries(id, principal = "admin") {
  const res = await request(cfg, { path: `/api/v1/audit-logs?filter[resource.id]=${id}`, principal: who(principal) });
  return res.status === 200 ? (res.json.items ?? []) : [];
}
const entry = (id, match) => waitFor(cfg, async () => (await entries(id)).find(match));

function upload(recordPath, name, content, principal = "admin") {
  const form = new FormData();
  form.append("file", new Blob([content], { type: "application/octet-stream" }), name);
  const encoded = new Response(form);
  return encoded.arrayBuffer().then((buffer) => request(cfg, { method: "POST", path: `${recordPath}/files`, principal: who(principal), rawBody: Buffer.from(buffer), headers: { "content-type": encoded.headers.get("content-type") } }));
}
const listFiles = (recordPath, principal = "admin") => request(cfg, { path: `${recordPath}/files`, principal: who(principal) });

describe("soft delete", { skip: needs(cfg, "cap:softDelete") }, () => {
  test("a deleted record is not listed, counted or found by search", async () => {
    // Other test files write records of the same collection at the same time, so the counts are of this test's own
    // records: the two share a text that q finds and nothing else does.
    const own = fresh().slice(0, -1);
    const r = await create("admin", `${own}a`);
    const keep = await create("admin", `${own}b`);
    const counted = () => request(cfg, { path: `${base}?q=${own}&includeTotal=true&limit=1`, principal: "tenantA" });
    const before = await counted();
    assert.equal(before.status, 200);
    assert.equal(before.json.totalCount, 2, "totalCount of the two records of this test");
    await deleted(r);
    try {
      assert.ok(!(await live()).items.some((x) => x.id === r.id), "the list still has the deleted record");
      assert.ok((await live()).items.some((x) => x.id === keep.id), "the list lost a record that was not deleted");
      assert.equal((await counted()).json.totalCount, 1, "totalCount still counts the deleted record");
      const found = await live("admin", `q=${encodeURIComponent(r.value)}`);
      assert.equal(found.items.length, 0, "a search finds the deleted record");
      assert.equal((await live("admin", `q=${encodeURIComponent(keep.value)}`)).items.length, 1, "a search does not find a record that is not deleted");
    } finally {
      await cleanup(r);
    }
  });

  test("a deleted record is not found by id or changed, and a second delete is not found", async () => {
    const r = await create();
    const etag = await etagOf(r.path);
    await deleted(r);
    try {
      notFound(await get(r.path));
      notFound(await get(r.path, "restorer"));
      notFound(await request(cfg, { method: "PATCH", path: r.path, principal: "tenantA", headers: { "if-match": etag, "content-type": "application/merge-patch+json" }, body: { title: "changed" } }));
      notFound(await request(cfg, { method: "DELETE", path: r.path, principal: "tenantA", headers: { "if-match": etag } }));
    } finally {
      await cleanup(r);
    }
  });

  test("the files of a deleted record are not found, and are back after a restore", { skip: sd.files ? false : "the entity of these fixtures has no files" }, async () => {
    const r = await create();
    const added = await upload(r.path, "note.txt", "hello");
    assert.equal(added.status, 201, `adding a file: ${added.status} ${added.text.slice(0, 200)}`);
    await deleted(r);
    try {
      notFound(await listFiles(r.path));
      assert.equal((await restore(r)).status, 200);
      const back = await listFiles(r.path);
      assert.equal(back.status, 200);
      assert.deepEqual(back.json.items.map((f) => f.id), [added.json.id], "the files after the restore are not the files before the delete");
    } finally {
      await cleanup(r);
    }
  });

  test("a restore brings back the same record, and the delete and the restore are audited", { skip: needs(cfg, "cap:audit") }, async () => {
    const r = await create();
    await deleted(r);
    try {
      const res = await restore(r);
      assert.equal(res.status, 200, `restoring: ${res.status} ${res.text.slice(0, 200)}`);
      assert.equal(res.json.id, r.id, "the restored record has another id");
      assert.equal(res.json[sd.uniqueProperty], r.value);
      const back = await get(r.path);
      assert.equal(back.status, 200, "the restored record is not found");
      assert.equal(back.json.id, r.id);
      assert.equal(back.json[sd.uniqueProperty], r.value, "the values of the restored record differ");
      assert.ok((await live()).items.some((x) => x.id === r.id), "the restored record is not in the list");
      assert.ok(!(await deletedList()).items.some((x) => x.id === r.id), "the restored record is still in the list of deleted ones");
      const removed = await entry(r.id, (e) => e.kind === "delete" && e.action !== "purge");
      assert.ok(removed, "a delete has no entry of kind delete");
      assert.equal(removed.outcome, "succeeded");
      const rest = await entry(r.id, (e) => e.kind === "restore");
      assert.ok(rest, "a restore has no entry of kind restore");
      assert.equal(rest.outcome, "succeeded");
    } finally {
      await cleanup(r);
    }
  });

  test("restoring or purging a record that is not deleted is not found", async () => {
    const r = await create();
    try {
      notFound(await restore(r));
      notFound(await purge(r));
      assert.equal((await get(r.path)).status, 200, "the record changed");
    } finally {
      await cleanup(r);
    }
  });

  test("a caller who holds neither Restore nor Purge cannot restore, purge or list the deleted records", { skip: needs(cfg, "sd.plain") }, async () => {
    const r = await create();
    await deleted(r);
    try {
      forbidden(await restore(r, "plain"));
      forbidden(await purge(r, "plain"));
      forbidden(await request(cfg, { path: `${base}?filter[deleted]=true`, principal: who("plain") }));
      assert.ok((await deletedList()).items.some((x) => x.id === r.id), "a refused call changed the record");
    } finally {
      await cleanup(r);
    }
  });

  test("Restore alone lists and restores but does not purge, and Purge alone lists and purges but does not restore", { skip: needs(cfg, "sd.restorer", "sd.purger") }, async () => {
    const r = await create();
    await deleted(r);
    try {
      assert.ok((await deletedList("restorer")).items.some((x) => x.id === r.id), "Restore does not open the list of deleted records");
      assert.ok((await deletedList("purger")).items.some((x) => x.id === r.id), "Purge does not open the list of deleted records");
      forbidden(await purge(r, "restorer"));
      forbidden(await restore(r, "purger"));
      assert.equal((await restore(r, "restorer")).status, 200, "Restore does not restore");
      await deleted(r);
      assert.equal((await purge(r, "purger")).status, 204, "Purge does not purge");
    } catch (e) {
      await cleanup(r);
      throw e;
    }
  });

  test("the list of deleted records holds only deleted records, with when and by whom, and filter[deleted]=false is the plain list", async () => {
    const gone = await create();
    const kept = await create();
    await deleted(gone);
    try {
      const list = await deletedList();
      const item = list.items.find((x) => x.id === gone.id);
      assert.ok(item, "the deleted record is not in the list of deleted records");
      assert.ok(!list.items.some((x) => x.id === kept.id), "a record that is not deleted is in the list of deleted records");
      assert.ok(Number.isFinite(Date.parse(item.deletedAt)), `deletedAt is not a time: ${item.deletedAt}`);
      assert.ok(typeof item.deletedBy === "string" && item.deletedBy !== "", "deletedBy is missing");
      const plain = await live();
      const filtered = await live("admin", "filter[deleted]=false");
      assert.deepEqual(filtered.items.map((x) => x.id), plain.items.map((x) => x.id), "filter[deleted]=false is not the plain list");
    } finally {
      await cleanup(gone);
    }
  });

  test("the list of deleted records names the caller itself as deletedBy: a user, and an agent, which is not the user it acts for", { skip: needs(cfg, "sd.agent") || (!sd.agent && "the fixtures have no agent") }, async () => {
    // tenantA's user deletes one record and the agent, which acts for that user, deletes another.
    const made = [];
    try {
      const byUser = await create();
      made.push(byUser);
      const byAgent = await create();
      made.push(byAgent);
      await deleted(byUser);
      await deleted(byAgent, "agent");
      const list = await deletedList();
      const user = list.items.find((x) => x.id === byUser.id);
      const agent = list.items.find((x) => x.id === byAgent.id);
      assert.ok(user && agent, "a deleted record is not in the list of deleted records");
      assert.equal(user.deletedBy, sd.agent.onBehalfOf, "a record that a user deleted does not name that user as deletedBy");
      assert.notEqual(agent.deletedBy, sd.agent.onBehalfOf, "a record that an agent deleted names the user it acts for as deletedBy: the agent is the caller");
      assert.equal(agent.deletedBy, sd.agent.id, "a record that an agent deleted does not name the agent as deletedBy");
      // The user an agent acts for is in the audit entry, next to the actor (spec/audit.md section 4).
      const audit = await entry(byAgent.id, (x) => x.kind === "delete" && x.outcome === "succeeded");
      assert.ok(audit, "the delete by the agent is not in the audit log");
      assert.equal(audit.actor?.type, "agent", "the audit entry of the agent's delete does not have the agent as actor");
      assert.equal(audit.actor?.id, sd.agent.id, "the audit entry of the agent's delete names another actor");
      assert.equal(audit.onBehalfOf?.id, sd.agent.onBehalfOf, "the audit entry of the agent's delete does not name the user it acted for");
    } finally {
      await cleanup(...made);
    }
  });

  test("another tenant cannot list, restore or purge a deleted record", { skip: multiOnly(cfg) || needs(cfg, "tenantB") }, async () => {
    const r = await create();
    await deleted(r);
    try {
      assert.ok(!(await deletedList("other")).items.some((x) => x.id === r.id), "another tenant lists the deleted record");
      notFound(await restore(r, "other"));
      notFound(await purge(r, "other"));
      assert.ok((await deletedList()).items.some((x) => x.id === r.id), "a call of another tenant changed the record");
    } finally {
      await cleanup(r);
    }
  });

  test("a deleted record keeps its unique value: a duplicate is refused without naming the record, and a restore never clashes", async () => {
    const r = await create();
    await deleted(r);
    try {
      const dup = await request(cfg, { method: "POST", path: base, principal: "tenantA", body: { ...sd.createBody, [sd.uniqueProperty]: r.value } });
      assert.ok(dup.status === 409 || dup.status === 422, `a duplicate of a deleted record's value is ${dup.status}, not 409 or 422`);
      assert.ok(!dup.text.includes(r.id), "the answer names the deleted record");
      const plain = await request(cfg, { method: "POST", path: base, principal: who("plain"), body: { ...sd.createBody, [sd.uniqueProperty]: r.value } });
      if (plain.status !== 403) assert.ok(!plain.text.includes(r.id), "the answer to a caller without Restore names the deleted record");
      const back = await restore(r);
      assert.equal(back.status, 200, `a restore clashed: ${back.status} ${back.text.slice(0, 200)}`);
    } finally {
      await cleanup(r);
    }
  });

  test("a purge by hand removes the record for good, frees its value and is audited as a purge", { skip: needs(cfg, "cap:audit") }, async () => {
    const r = await create();
    if (sd.files) assert.equal((await upload(r.path, "note.txt", "hello")).status, 201);
    await deleted(r);
    const res = await purge(r);
    assert.equal(res.status, 204, `purging: ${res.status} ${res.text.slice(0, 200)}`);
    assert.ok(!(await deletedList()).items.some((x) => x.id === r.id), "the purged record is still in the list of deleted records");
    notFound(await restore(r));
    notFound(await get(r.path));
    if (sd.files) notFound(await listFiles(r.path));
    const again = await create("admin", r.value);
    await cleanup(again);
    const e = await entry(r.id, (x) => x.kind === "delete" && x.action === "purge");
    assert.ok(e, "a purge has no entry of kind delete with action purge");
    assert.equal(e.outcome, "succeeded");
    assert.equal(e.actor?.type, "user");
    assert.ok((await entries(r.id)).some((x) => x.kind === "create"), "a purge removed the earlier audit entries");
  });

  test("the retention job purges a record deleted longer than the period and keeps a newer one", { skip: sd.retention ? needs(cfg, "cap:audit") : "the fixtures have no retention operations" }, async () => {
    const old = await create();
    const recent = await create();
    try {
      await deleted(old);
      await deleted(recent);
      const back = (id, daysAgo) => request(cfg, { method: "POST", path: sd.retention.backdatePath, principal: "tenantA", body: { id, daysAgo } });
      assert.equal((await back(old.id, sd.retention.days + 1)).status, 204, "the test-only operation could not set deletedAt");
      assert.equal((await back(recent.id, 1)).status, 204);
      const run = await request(cfg, { method: "POST", path: sd.retention.runPath, principal: "tenantA" });
      assert.equal(run.status, 204, `running the retention job: ${run.status} ${run.text.slice(0, 200)}`);
      const list = (await deletedList()).items;
      assert.ok(!list.some((x) => x.id === old.id), "the job left a record that was deleted longer than the period ago");
      assert.ok(list.some((x) => x.id === recent.id), "the job purged a record that was deleted a day ago");
      const e = await entry(old.id, (x) => x.kind === "delete" && x.action === "purge");
      assert.ok(e, "the job wrote no entry of kind delete with action purge");
      assert.equal(e.actor?.type, "system", "the actor of the job is not the system");
    } finally {
      await cleanup(old, recent);
    }
  });

  test("an entity without softDelete still deletes for good", { skip: sd.hardCollection ? false : "the fixtures name no entity without softDelete" }, async () => {
    const hard = sd.hardCollection;
    const made = await request(cfg, { method: "POST", path: hard.collectionPath, principal: "tenantA", body: hard.createBody });
    assert.equal(made.status, 201, `creating: ${made.status} ${made.text.slice(0, 200)}`);
    const path = `${hard.collectionPath}/${made.json.id}`;
    const res = await request(cfg, { method: "DELETE", path, principal: "tenantA", headers: made.headers.get("etag") ? { "if-match": made.headers.get("etag") } : {} });
    assert.equal(res.status, 204);
    notFound(await request(cfg, { path, principal: "tenantA" }));
    notFound(await request(cfg, { method: "POST", path: `${path}/actions/restore`, principal: "tenantA" }));
    notFound(await request(cfg, { method: "POST", path: `${path}/actions/purge`, principal: "tenantA" }));
  });
});
