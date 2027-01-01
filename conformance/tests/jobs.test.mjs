// Category: jobs (spec/jobs.md, section 8). Runs when the deployment claims the capability "jobs"; the fixtures name
// jobs that the deployment provides for the run. Runs are started by hand through the jobs module's operations;
// schedules, missed runs, daylight saving and the claim across instances are tested by each implementation.

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { loadConfig, needs } from "../lib/config.mjs";
import { request, waitFor } from "../lib/http.mjs";
import { assertProblem } from "../lib/problem.mjs";

const cfg = loadConfig();
const jobs = cfg.fixtures.jobs;
const tenantA = cfg.fixtures.tenants.a;
const ended = new Set(["succeeded", "failed", "skipped"]);

// Starts a run of a tenant job (or, with host, of a host job) and returns the response.
const start = (name, principal, { key = randomUUID(), host = false } = {}) =>
  request(cfg, { method: "POST", path: `/api/v1/${host ? "host-jobs" : "jobs"}/${encodeURIComponent(name)}/actions/run`, principal, headers: { "idempotency-key": key } });

// Waits until a run has ended and returns it.
const finished = (id, principal, { host = false } = {}) =>
  waitFor(
    cfg,
    async () => {
      const res = await request(cfg, { path: `/api/v1/${host ? "host-job-runs" : "job-runs"}/${id}`, principal });
      return res.status === 200 && ended.has(res.json?.status) ? res.json : undefined;
    },
    { waitMs: cfg.jobsWaitMs }
  );

const traceIdOf = (run) => /^00-([0-9a-f]{32})-/.exec(run.traceparent ?? "")?.[1];

describe("jobs", { skip: needs(cfg, "cap:jobs") }, () => {
  test("starting a job creates one run, and the same Idempotency-Key returns that run", async () => {
    const key = randomUUID();
    const first = await start(jobs.succeeds, "tenantA", { key });
    assert.equal(first.status, 202, `starting the job: ${first.status} ${first.text.slice(0, 200)}`);
    const again = await start(jobs.succeeds, "tenantA", { key });
    // Every run started here ends before the checks, so a wrong answer cannot leave a run in progress for later tests.
    const run = await finished(first.json.id, "tenantA");
    if (again.status === 202 && again.json?.id && again.json.id !== first.json.id) await finished(again.json.id, "tenantA");
    assert.equal(first.json?.job, jobs.succeeds);
    assert.equal(first.json?.trigger, "manual");
    assert.equal(again.status, 202, `the repeated request: ${again.status} ${again.text.slice(0, 200)}`);
    assert.equal(again.json?.id, first.json.id, "the same Idempotency-Key must return the first run");
    assert.ok(run, "the run did not end within the wait time");
    const list = await request(cfg, { path: "/api/v1/job-runs", principal: "tenantA" });
    assert.equal(list.status, 200);
    assert.equal(list.json.items.filter((r) => r.id === first.json.id).length, 1, "the run must be listed exactly once");
  });

  test("a run of a perTenant job succeeds in the tenant that started it", async () => {
    const res = await start(jobs.succeeds, "tenantA");
    assert.equal(res.status, 202);
    const run = await finished(res.json.id, "tenantA");
    assert.ok(run, "the run did not end within the wait time");
    assert.equal(run.status, "succeeded", `the run ended ${run.status}: ${run.error ?? ""}`);
    assert.equal(run.tenantId, tenantA.id, "a run of a perTenant job names its tenant (spec/jobs.md, section 4)");
  });

  test("starting a job that has a run in progress returns 409 Jobs.Runs.AlreadyRunning", async () => {
    const started = [];
    try {
      const first = await start(jobs.slow, "tenantA");
      assert.equal(first.status, 202, `starting the slow job: ${first.status} ${first.text.slice(0, 200)}`);
      started.push([first.json.id, "tenantA"]);
      const second = await start(jobs.slow, "tenantA");
      if (second.status === 202) started.push([second.json.id, "tenantA"]);
      assertProblem(second, { status: 409, code: "Jobs.Runs.AlreadyRunning" });
      // The slow job of another tenant is not in progress, so tenant B can start its own.
      const other = await start(jobs.slow, "tenantB");
      if (other.status === 202) started.push([other.json.id, "tenantB"]);
      assert.equal(other.status, 202, `tenant B's run must not be blocked by tenant A's: ${other.status}`);
    } finally {
      // Every run started here ends before the next test, also when an assertion failed.
      for (const [id, principal] of started) await finished(id, principal);
    }
  });

  test("starting a job without its run permission returns 403 Forbidden", async () => {
    const res = await start(jobs.restricted, "tenantA");
    assertProblem(res, { status: 403, code: "Eolent.Forbidden" });
  });

  test("a listed job says canBeStarted only to a caller who holds its run permission", async () => {
    const res = await request(cfg, { path: "/api/v1/jobs", principal: "tenantA" });
    assert.equal(res.status, 200, `listing the jobs: ${res.status} ${res.text.slice(0, 200)}`);
    const listed = (name) => res.json.items.find((j) => j.name === name);
    assert.equal(listed(jobs.succeeds)?.canBeStarted, true, "a caller who holds the job's run permission may start it");
    assert.ok(listed(jobs.restricted), "the job the caller may not start is still listed");
    assert.notEqual(listed(jobs.restricted).canBeStarted, true, "a caller without the job's run permission is told it may start the job");
  });

  test("another tenant does not see a run, and its identifier looks like a nonexistent one", async () => {
    const res = await start(jobs.succeeds, "tenantA");
    assert.equal(res.status, 202);
    await finished(res.json.id, "tenantA");
    const list = await request(cfg, { path: "/api/v1/job-runs", principal: "tenantB" });
    assert.equal(list.status, 200);
    assert.ok(!list.json.items.some((r) => r.id === res.json.id), "tenant B lists tenant A's run");
    const other = await request(cfg, { path: `/api/v1/job-runs/${res.json.id}`, principal: "tenantB" });
    const missing = await request(cfg, { path: `/api/v1/job-runs/${randomUUID()}`, principal: "tenantB" });
    const a = assertProblem(other, { status: 404, code: "Eolent.NotFound" });
    const b = assertProblem(missing, { status: 404, code: "Eolent.NotFound" });
    assert.deepEqual([a.type, a.title, a.status, a.code], [b.type, b.title, b.status, b.code], "the answers differ");
  });

  test("host jobs and their runs are invisible to tenant principals", { skip: needs(cfg, "host") || (!jobs?.host && "the fixtures name no host job") }, async () => {
    const res = await start(jobs.host, "host", { host: true });
    assert.equal(res.status, 202, `the host principal starting the host job: ${res.status} ${res.text.slice(0, 200)}`);
    const run = await finished(res.json.id, "host", { host: true });
    assert.ok(run, "the host run did not end within the wait time");
    const jobList = await request(cfg, { path: "/api/v1/jobs", principal: "tenantA" });
    assert.equal(jobList.status, 200);
    assert.ok(!jobList.json.items.some((j) => j.name === jobs.host), "a tenant principal lists the host job");
    const runList = await request(cfg, { path: "/api/v1/job-runs", principal: "tenantA" });
    assert.ok(!runList.json.items.some((r) => r.id === res.json.id), "a tenant principal lists the host run");
    assertProblem(await request(cfg, { path: `/api/v1/job-runs/${res.json.id}`, principal: "tenantA" }), { status: 404, code: "Eolent.NotFound" });
    assertProblem(await start(jobs.host, "tenantA"), { status: 404, code: "Eolent.NotFound" });
    assertProblem(await request(cfg, { path: "/api/v1/host-job-runs", principal: "tenantA" }), { status: 403, code: "Eolent.Forbidden" });
  });

  test("a run's changes are audited in its tenant with the system actor naming the job", { skip: needs(cfg, "cap:audit") }, async () => {
    const res = await start(jobs.succeeds, "tenantA");
    assert.equal(res.status, 202);
    const run = await finished(res.json.id, "tenantA");
    assert.equal(run?.status, "succeeded");
    const traceId = traceIdOf(run);
    assert.ok(traceId, "the run must carry a traceparent");
    const entry = await waitFor(cfg, async () => {
      const log = await request(cfg, { path: `/api/v1/audit-logs?filter[traceId]=${traceId}`, principal: "tenantA" });
      return log.status === 200 ? log.json.items?.find((e) => e.traceId === traceId && e.kind !== "read") : undefined;
    });
    assert.ok(entry, "no audit entry of the run's change appeared in its tenant");
    assert.equal(entry.tenantId, tenantA.id);
    assert.equal(entry.actor?.type, "system", "a job's change is made by the system actor");
    assert.equal(entry.actor?.["x-component"], jobs.succeeds, "x-component must name the job");
    const other = await request(cfg, { path: `/api/v1/audit-logs?filter[traceId]=${traceId}`, principal: "tenantB" });
    assert.equal(other.status, 200);
    assert.deepEqual(other.json.items, [], "the run's audit entry is visible in another tenant");
  });

  test("a job that fails every attempt ends failed after maxAttempts attempts", async () => {
    const res = await start(jobs.fails.name, "tenantA");
    assert.equal(res.status, 202);
    const run = await finished(res.json.id, "tenantA");
    assert.ok(run, "the run did not end within the wait time");
    assert.equal(run.status, "failed");
    assert.equal(run.attempt, jobs.fails.maxAttempts, "the run must be attempted maxAttempts times");
    assert.ok(typeof run.error === "string" && run.error.length > 0, "a failed run has an error summary");
    assert.ok(!/\n\s+at\s/.test(run.error), "the error summary must not contain a stack trace");
  });

  test("a holiday override of one tenant is not seen by another", async () => {
    const res = await request(cfg, { method: "POST", path: "/api/v1/holidays", principal: "tenantA", body: { date: "2027-12-30", calendar: "workingDays:CZ", kind: "add" } });
    assert.equal(res.status, 201, `creating the override: ${res.status} ${res.text.slice(0, 200)}`);
    const own = await request(cfg, { path: "/api/v1/holidays", principal: "tenantA" });
    assert.equal(own.status, 200, `the tenant's own list: ${own.status}`);
    assert.ok(own.json?.items?.some((h) => h.id === res.json.id), "the tenant does not list its own override");
    const other = await request(cfg, { path: "/api/v1/holidays", principal: "tenantB" });
    assert.equal(other.status, 200);
    assert.ok(!other.json.items.some((h) => h.id === res.json.id), "another tenant lists the override");
  });
});
