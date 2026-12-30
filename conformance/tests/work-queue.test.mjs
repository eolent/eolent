// Category: work queue (spec/jobs.md, section 9). Runs when the deployment claims the capability "workQueue"; the
// fixtures name a queued job and an operation of the conformance build that adds its entries with a change. The claim
// across instances, takeover and fairness are tested by each implementation.

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { loadConfig, needs } from "../lib/config.mjs";
import { request, waitFor } from "../lib/http.mjs";
import { assertProblem } from "../lib/problem.mjs";

const cfg = loadConfig();
const queue = cfg.fixtures.workQueue;
const tenantA = cfg.fixtures.tenants.a;
const ended = new Set(["succeeded", "failed"]);

const add = (keys, principal = "tenantA", refuse = false) => request(cfg, { method: "POST", path: queue.addPath, principal, body: { keys, refuse } });

// Every entry of the queued job that the principal sees, over all pages.
async function entries(principal = "tenantA", filter = "") {
  const items = [];
  let cursor;
  for (let page = 0; page < 100; page++) {
    const res = await request(cfg, { path: `/api/v1/job-runs?filter[job]=${encodeURIComponent(queue.job)}${filter}&limit=200${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`, principal });
    assert.equal(res.status, 200, `listing the entries: ${res.status} ${res.text.slice(0, 200)}`);
    items.push(...res.json.items);
    cursor = res.json.nextCursor;
    if (!cursor) return items;
  }
  throw new Error("more than 100 pages of entries: reset the test deployment");
}

// Waits until the entries of these keys have all ended, and returns them by key.
const finished = (keys, principal = "tenantA") =>
  waitFor(
    cfg,
    async () => {
      const mine = (await entries(principal)).filter((r) => keys.includes(r.key));
      return mine.length >= keys.length && mine.every((r) => ended.has(r.status)) ? Object.fromEntries(mine.map((r) => [r.key, r])) : undefined;
    },
    { waitMs: cfg.jobsWaitMs }
  );

const addAndFinish = async (keys, principal = "tenantA") => {
  const res = await add(keys, principal);
  assert.equal(res.status, 200, `adding entries: ${res.status} ${res.text.slice(0, 200)}`);
  const done = await finished(keys, principal);
  assert.ok(done, "the entries did not end within the wait time");
  return done;
};

const retry = (id, principal = "tenantA") => request(cfg, { method: "POST", path: `/api/v1/job-runs/${id}/actions/retry`, principal });
const act = (action, principal = "tenantA") => request(cfg, { method: "POST", path: `/api/v1/jobs/${encodeURIComponent(queue.job)}/actions/${action}`, principal, headers: { "idempotency-key": randomUUID() } });
const key = (prefix = "ok-") => prefix + randomUUID();

describe("work queue", { skip: needs(cfg, "cap:workQueue") }, () => {
  test("the entries added with a change run once each, in the tenant, under their keys", async () => {
    const keys = [key(), key(), key()];
    const done = await addAndFinish(keys);
    const all = (await entries()).filter((r) => keys.includes(r.key));
    assert.equal(all.length, keys.length, "each key must have exactly one entry");
    for (const k of keys) {
      assert.equal(done[k].status, "succeeded", `the entry ended ${done[k].status}: ${done[k].error ?? ""}`);
      assert.equal(done[k].trigger, "queue");
      assert.equal(done[k].tenantId, tenantA.id);
      assert.equal(done[k].attempt, 1);
    }
    assert.ok(!(await entries("tenantB")).some((r) => keys.includes(r.key)), "another tenant lists the entries");
    assertProblem(await request(cfg, { path: `/api/v1/job-runs/${done[keys[0]].id}`, principal: "tenantB" }), { status: 404, code: "Eolent.NotFound" });
  });

  test("a change that is refused adds no entry", async () => {
    const lost = key();
    const res = await add([lost], "tenantA", true);
    assert.equal(res.status, 400, `the refused change: ${res.status} ${res.text.slice(0, 200)}`);
    // A later entry is done, so an earlier one would have been listed by now.
    await addAndFinish([key()]);
    assert.ok(!(await entries()).some((r) => r.key === lost), "the entry of a refused change was added");
  });

  test("an entry that fails every attempt ends failed and does not stop the others", async () => {
    const bad = key("fail-");
    const good = key();
    const done = await addAndFinish([bad, good]);
    assert.equal(done[good].status, "succeeded");
    assert.equal(done[bad].status, "failed");
    assert.equal(done[bad].attempt, queue.maxAttempts, "the entry must be attempted maxAttempts times");
    assert.ok(done[bad].error, "a failed entry has an error summary");
    const failed = await entries("tenantA", "&filter[status]=failed");
    assert.ok(failed.some((r) => r.key === bad), "the failed entry is not in the list of failed ones");
    assert.ok(!failed.some((r) => r.key === good));
  });

  test("a failed entry is run again with the permission and keeps its identifier", async () => {
    const k = key("later-");
    const first = (await addAndFinish([k]))[k];
    assert.equal(first.status, "failed");
    const res = await retry(first.id);
    assert.equal(res.status, 202, `running again: ${res.status} ${res.text.slice(0, 200)}`);
    assert.equal(res.json.id, first.id);
    const again = (await finished([k]))[k];
    assert.equal(again.status, "succeeded", `the entry ended ${again.status}: ${again.error ?? ""}`);
    assert.equal(again.id, first.id);
    assert.ok(again.attempt <= queue.maxAttempts, "attempts are counted from the first again");
    assert.equal((await entries()).filter((r) => r.key === k).length, 1, "running again must not add an entry");
    assertProblem(await retry(first.id), { status: 409, code: "Jobs.Runs.NotFailed" });
  });

  test("running again without the job's run permission returns 403 Forbidden", { skip: needs(cfg, "tenantALimited") }, async () => {
    const k = key("fail-");
    const entry = (await addAndFinish([k]))[k];
    assertProblem(await retry(entry.id, "tenantALimited"), { status: 403, code: "Eolent.Forbidden" });
    assertProblem(await act("retry-failed", "tenantALimited"), { status: 403, code: "Eolent.Forbidden" });
  });

  test("the queued job is listed with queue, and with canRetry only for who may run an entry again", async () => {
    const listed = async (principal) => request(cfg, { path: "/api/v1/jobs", principal });
    const res = await listed("tenantA");
    assert.equal(res.status, 200, `listing the jobs: ${res.status} ${res.text.slice(0, 200)}`);
    const job = res.json.items.find((j) => j.name === queue.job);
    assert.equal(job?.queue, true, "the queued job must be listed with queue true");
    assert.equal(job.canRetry, true, "a caller with the run permission may run entries again");
    if (needs(cfg, "tenantALimited")) return;
    const limited = await listed("tenantALimited");
    if (limited.status === 403) return;
    assert.notEqual(limited.json.items.find((j) => j.name === queue.job)?.canRetry, true, "a caller without the run permission is offered to run entries again");
  });

  test("another tenant cannot run an entry again, and running all again stays in the caller's tenant", async () => {
    const mine = key("later-");
    const theirs = key("later-");
    const a = (await addAndFinish([mine]))[mine];
    const b = (await addAndFinish([theirs], "tenantB"))[theirs];
    assertProblem(await retry(a.id, "tenantB"), { status: 404, code: "Eolent.NotFound" });
    const res = await act("retry-failed");
    assert.equal(res.status, 202, `running all failed again: ${res.status} ${res.text.slice(0, 200)}`);
    assert.ok(res.json.count >= 1);
    // An entry that fails every time fails again; the one that waited for a second run succeeds.
    const done = await waitFor(cfg, async () => (await entries()).find((r) => r.id === a.id && r.status === "succeeded"), { waitMs: cfg.jobsWaitMs });
    assert.ok(done, "the tenant's own entry was not run again");
    const other = await request(cfg, { path: `/api/v1/job-runs/${b.id}`, principal: "tenantB" });
    assert.equal(other.json?.status, "failed", "another tenant's entry was run again");
  });

  test("a paused queued job starts no entry and runs what waited when resumed", async () => {
    const k = key();
    const paused = await act("pause");
    assert.equal(paused.status, 200, `pausing: ${paused.status} ${paused.text.slice(0, 200)}`);
    try {
      assert.equal((await add([k])).status, 200);
      // Long enough for a job that is not paused to have run it.
      await new Promise((r) => setTimeout(r, 1500));
      assert.equal((await entries()).find((r) => r.key === k)?.status, "queued", "the entry of a paused job must wait");
    } finally {
      await act("resume");
    }
    const done = await finished([k]);
    assert.equal(done?.[k].status, "succeeded");
  });

  test("a queued job cannot be started by hand", async () => {
    assertProblem(await act("run"), { status: 409, code: "Jobs.Runs.QueuedJob" });
  });
});
