// The jobs module of the stub (spec/jobs.md): a few conformance jobs, their runs, and holiday overrides. Runs are
// started by hand only; the stub has no scheduler, since time-dependent behaviour is tested by each implementation.
//
// Jobs:
//   Conformance.Jobs.Touch       perTenant, makes one audited change and succeeds
//   Conformance.Jobs.Slow        perTenant, runs for about 1.5 seconds and succeeds
//   Conformance.Jobs.Fail        perTenant, fails every attempt; 3 attempts, 100 ms backoff
//   Conformance.Jobs.Restricted  perTenant, its run permission is held by no fixtures principal
//   Conformance.Jobs.HostTouch   host, succeeds
//
// Faults (selected with --fault, like the faults of server.mjs):
//   jobsIdempotencyIgnored, jobsRunsLeak, jobsHostRunsVisible, jobsRunPermissionIgnored, jobsOverlapAllowed,
//   jobsNoSystemAudit, jobsNoRetry, holidaysLeak

import { randomUUID, randomBytes } from "node:crypto";

export const JOBS_TENANT_PERMISSIONS = ["Jobs.Runs.Read", "Jobs.Schedules.Manage", "Jobs.Calendars.Manage", "Conformance.Jobs.Run"];
// What the fixtures contract gives the host principal (spec/conformance/README.md, jobs).
export const JOBS_HOST_PERMISSIONS = ["Jobs.HostRuns.Read", "Conformance.Jobs.HostRun"];

const JOBS = {
  "Conformance.Jobs.Touch": { tenancy: "perTenant", runPermission: "Conformance.Jobs.Run", durationMs: 50, maxAttempts: 1 },
  "Conformance.Jobs.Slow": { tenancy: "perTenant", runPermission: "Conformance.Jobs.Run", durationMs: 1500, maxAttempts: 1 },
  "Conformance.Jobs.Fail": { tenancy: "perTenant", runPermission: "Conformance.Jobs.Run", durationMs: 20, maxAttempts: 3, backoffMs: 100, fails: true },
  "Conformance.Jobs.Restricted": { tenancy: "perTenant", runPermission: "Conformance.Jobs.RunRestricted", durationMs: 50, maxAttempts: 1 },
  "Conformance.Jobs.HostTouch": { tenancy: "host", runPermission: "Conformance.Jobs.HostRun", durationMs: 50, maxAttempts: 1 }
};
const NIL = "00000000-0000-0000-0000-000000000000";
// The built-in calendars of spec/jobs.md, section 6; the stub registers no calendars of its own.
const CALENDARS = new Set(["workingDays", "workingDays:CZ", "workingDays:US"]);
const dateRe = /^\d{4}-\d{2}-\d{2}$/;

// A name that cannot be decoded is kept as it is: it names no job, so the request ends as not found.
const safeDecode = (s) => {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
};

// Which path a request names, or undefined when it is not the jobs module's.
export function jobsRoute(path) {
  let m = /^\/api\/v1\/(jobs|host-jobs)(?:\/([^/]+)\/actions\/(run|pause|resume))?$/.exec(path);
  if (m) return { kind: "jobs", host: m[1] === "host-jobs", name: m[2] && safeDecode(m[2]), action: m[3] };
  m = /^\/api\/v1\/(job-runs|host-job-runs)(?:\/([^/]+))?$/.exec(path);
  if (m) return { kind: "runs", host: m[1] === "host-job-runs", id: m[2] };
  m = /^\/api\/v1\/holidays(?:\/([^/]+))?$/.exec(path);
  if (m) return { kind: "holidays", host: false, id: m[1] };
  return undefined;
}

export function jobsAllowed(route) {
  if (route.kind === "jobs") return route.action ? ["POST"] : ["GET"];
  if (route.kind === "runs") return ["GET"];
  return route.id === undefined ? ["GET", "POST"] : ["DELETE"];
}

// The permission of the operation; starting a run also needs the job's own run permission.
export function jobsPermission(route, method) {
  if (route.kind === "holidays") return method === "GET" ? "Jobs.Runs.Read" : "Jobs.Calendars.Manage";
  if (route.host) return route.action === "pause" || route.action === "resume" ? "Jobs.HostSchedules.Manage" : "Jobs.HostRuns.Read";
  return route.action === "pause" || route.action === "resume" ? "Jobs.Schedules.Manage" : "Jobs.Runs.Read";
}

export function createJobs({ fault, record }) {
  const runs = []; // { id, job, tenantKey, status, attempt, ... }
  const idempotency = new Map(); // "<tenantKey>|<job>|<key>" -> run id
  const holidays = []; // { id, tenantId, date, calendar, kind }
  const paused = new Set(); // "<tenantKey>|<job>"

  const out = (r) => ({
    id: r.id, job: r.job, ...(r.tenantKey !== NIL ? { tenantId: r.tenantKey } : {}), scheduledAt: r.scheduledAt, trigger: r.trigger,
    startedBy: r.startedBy, status: r.status, attempt: r.attempt, ...(r.startedAt ? { startedAt: r.startedAt } : {}),
    ...(r.finishedAt ? { finishedAt: r.finishedAt } : {}), ...(r.error ? { error: r.error } : {}), traceparent: r.traceparent
  });

  function attempt(r, job) {
    r.status = "running";
    r.startedAt ??= new Date().toISOString();
    setTimeout(() => {
      if (job.fails) {
        r.error = "The conformance job fails on purpose.";
        const max = fault === "jobsNoRetry" ? 1 : job.maxAttempts;
        if (r.attempt < max) {
          r.status = "retryWaiting";
          setTimeout(() => {
            r.attempt++;
            attempt(r, job);
          }, job.backoffMs);
        } else {
          r.status = "failed";
          r.finishedAt = new Date().toISOString();
        }
        return;
      }
      if (r.job === "Conformance.Jobs.Touch") {
        const actor = fault === "jobsNoSystemAudit" ? { type: "user", id: r.startedBy.id } : { type: "system", "x-component": r.job, "x-jobRun": r.id };
        record({ tenantId: r.tenantKey, actor, kind: "update", outcome: "succeeded", resource: { type: "Conformance.Marker", id: r.id }, traceId: r.traceId });
      }
      r.status = "succeeded";
      r.finishedAt = new Date().toISOString();
    }, job.durationMs);
  }

  // A tenant principal sees the runs of its tenant; a host principal the runs of host jobs.
  const visible = (r, route, tenant) =>
    route.host ? r.tenantKey === NIL : (r.tenantKey === tenant && r.tenantKey !== NIL) || fault === "jobsRunsLeak" || (fault === "jobsHostRunsVisible" && r.tenantKey === NIL);

  return {
    // route.host: tenancy none (tenant is null); otherwise tenantScoped.
    handle({ route, req, tenant, principal, actor, body, json, problem, validation }) {
      if (route.kind === "holidays") {
        if (req.method === "GET") return json(200, { items: holidays.filter((h) => h.tenantId === tenant || fault === "holidaysLeak").map(({ tenantId, ...h }) => h), nextCursor: null });
        if (req.method === "DELETE") {
          const i = holidays.findIndex((h) => h.id === route.id && h.tenantId === tenant);
          if (i === -1) return problem(404, "Eolent.NotFound", "Not found");
          holidays.splice(i, 1);
          return json(204, undefined);
        }
        const errors = [];
        if (!dateRe.test(body?.date ?? "")) errors.push({ code: "Eolent.Validation.Invalid", pointer: "/date", detail: "A date, YYYY-MM-DD." });
        if (!CALENDARS.has(body?.calendar)) errors.push({ code: "Eolent.Validation.UnknownValue", pointer: "/calendar", detail: "Not a calendar of the deployment." });
        if (!["add", "remove"].includes(body?.kind)) errors.push({ code: "Eolent.Validation.Invalid", pointer: "/kind", detail: "add or remove." });
        if (errors.length) return validation(errors);
        const h = { id: randomUUID(), tenantId: tenant, date: body.date, calendar: body.calendar, kind: body.kind };
        holidays.push(h);
        return json(201, { id: h.id, date: h.date, calendar: h.calendar, kind: h.kind });
      }

      const tenantKey = route.host ? NIL : tenant;
      const shown = (name) => JOBS[name] && (route.host ? JOBS[name].tenancy === "host" : JOBS[name].tenancy !== "host" || fault === "jobsHostRunsVisible");

      if (route.kind === "runs") {
        const mine = runs.filter((r) => visible(r, route, tenant));
        if (route.id !== undefined) {
          const r = mine.find((x) => x.id === route.id);
          return r ? json(200, out(r)) : problem(404, "Eolent.NotFound", "Not found");
        }
        return json(200, { items: mine.map(out), nextCursor: null });
      }

      if (!route.action) {
        const items = Object.keys(JOBS).filter(shown).map((name) => ({ name, tenancy: JOBS[name].tenancy, paused: paused.has(`${tenantKey}|${name}`) }));
        return json(200, { items, nextCursor: null });
      }
      if (!shown(route.name)) return problem(404, "Eolent.NotFound", "Not found");
      const job = JOBS[route.name];
      if (route.action === "pause" || route.action === "resume") {
        if (route.action === "pause") paused.add(`${tenantKey}|${route.name}`);
        else paused.delete(`${tenantKey}|${route.name}`);
        return json(200, { name: route.name, paused: route.action === "pause" });
      }

      // Start a run now: Idempotency-Key, the job's own run permission, no overlap.
      const key = req.headers["idempotency-key"];
      if (key === undefined) return validation([{ code: "Eolent.Validation.Required", parameter: "Idempotency-Key", detail: "Required." }]);
      const idemKey = `${tenantKey}|${route.name}|${key}`;
      if (idempotency.has(idemKey) && fault !== "jobsIdempotencyIgnored") {
        const r = runs.find((x) => x.id === idempotency.get(idemKey));
        return json(202, out(r));
      }
      if (!principal.permissions.includes(job.runPermission) && fault !== "jobsRunPermissionIgnored") return problem(403, "Eolent.Forbidden", "Forbidden");
      const busy = runs.some((r) => r.job === route.name && r.tenantKey === tenantKey && (r.status === "running" || r.status === "retryWaiting" || r.status === "queued"));
      if (busy && fault !== "jobsOverlapAllowed") return problem(409, "Jobs.Runs.AlreadyRunning", "Job already running", { arguments: { job: route.name } });
      const traceId = randomBytes(16).toString("hex");
      const now = new Date().toISOString();
      const r = {
        id: randomUUID(), job: route.name, tenantKey, scheduledAt: now, trigger: "manual", startedBy: { type: actor.type, id: actor.id },
        status: "queued", attempt: 1, traceId, traceparent: `00-${traceId}-${randomBytes(8).toString("hex")}-01`
      };
      runs.push(r);
      idempotency.set(idemKey, r.id);
      record({ tenantId: route.host ? null : tenant, actor, kind: "create", outcome: "succeeded", operation: route.host ? "jobsHostJobsRun" : "jobsJobsRun", resource: { type: "Jobs.JobRun", id: r.id } });
      setTimeout(() => attempt(r, job), 0);
      return json(202, out(r));
    }
  };
}
