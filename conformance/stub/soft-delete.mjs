// A stub of a deployment that supports the soft delete contract (spec/soft-delete.md), used only to prove the runner's
// category "soft delete". It is a separate server, not part of conformance/stub/server.mjs: the category needs its own
// principals and collections, like own records.
//
//   node conformance/stub/soft-delete.mjs [--port 8082] [--fault <name>]
//
// Two tenants. Collections: /api/v1/notes (softDelete true: unique code, searchable, files, restore, purge) and
// /api/v1/stamps (softDelete false). Test-only operations for the retention job: POST /conformance/soft-delete/backdate
// and POST /conformance/soft-delete/run-retention. The retention period is RETENTION_DAYS.
//
// Faults (each breaks one rule; selftest-expectations.json says which tests must fail):
//   sdListLeaks, sdCountLeaks, sdSearchLeaks, sdDetailServed, sdChangeAllowed, sdSecondDeleteOk, sdFilesServed,
//   sdFilesLostOnDelete, sdRestoreNewId, sdRestoreNotAudited, sdRestoreNotDeleted, sdRestoreOpen, sdDeletedListOpen,
//   sdPurgeOpen, sdPurgeAllowsRestore, sdRestorerPurges, sdDeletedListAll, sdNoStamp, sdOtherTenantRestore,
//   sdOtherTenantList, sdUniqueFreed, sdUniqueNamesRecord, sdPurgeKeepsRow, sdPurgeNoAction, sdPurgeLive,
//   sdJobPurgesRecent, sdJobNeverPurges, sdHardDeleteKept, sdStampsUser (the agent's delete names the user it acts for; a user's delete is unchanged)

import { createServer } from "node:http";
import { randomUUID, randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";

export const SD_TENANT_A = "6b1f0f7e-3b0e-4b8c-8f6f-1a2d6f7c9e10";
export const SD_TENANT_B = "9c2d1a3e-4f5b-4a6c-8d7e-0f1a2b3c4d5e";
export const RETENTION_DAYS = 30;

const id = (n) => `00000000-0000-4000-8000-0000000000${String(n).padStart(2, "0")}`;
const base = ["Notes.Notes.Create", "Notes.Notes.Read", "Notes.Notes.Update", "Notes.Notes.Delete", "Stamps.Stamps.Create", "Stamps.Stamps.Read", "Stamps.Stamps.Update", "Stamps.Stamps.Delete"];
export const SD_TOKENS = {
  "token-sd-admin": { id: id(1), tenant: SD_TENANT_A, permissions: [...base, "Notes.Notes.Restore", "Notes.Notes.Purge", "Audit.AuditLogs.Read"] },
  "token-sd-restorer": { id: id(2), tenant: SD_TENANT_A, permissions: [...base, "Notes.Notes.Restore"] },
  "token-sd-purger": { id: id(3), tenant: SD_TENANT_A, permissions: [...base, "Notes.Notes.Purge"] },
  "token-sd-plain": { id: id(4), tenant: SD_TENANT_A, permissions: base },
  "token-sd-agent": { id: id(6), onBehalfOf: id(1), tenant: SD_TENANT_A, permissions: base },
  "token-sd-b": { id: id(5), tenant: SD_TENANT_B, permissions: [...base, "Notes.Notes.Restore", "Notes.Notes.Purge", "Audit.AuditLogs.Read"] }
};

export function createSoftDeleteStub({ fault, auditDelayMs = 50 } = {}) {
  const notes = []; // { id, tenantId, title, code, version, isDeleted, deletedAt, deletedBy }
  const stamps = [];
  const files = []; // { id, recordId, name }
  const audit = [];

  const record = (entry) => {
    const e = { id: randomUUID(), occurredAt: new Date().toISOString(), ...entry };
    // An agent's entry names the user it acted for next to the actor, not inside it (spec/audit.md section 4).
    if (e.actor?.onBehalfOf) {
      const { onBehalfOf, ...actor } = e.actor;
      e.actor = actor;
      e.onBehalfOf = onBehalfOf;
    }
    setTimeout(() => audit.push(e), auditDelayMs);
  };
  const show = (n, deleted = false) => ({ id: n.id, title: n.title, ...(n.code === undefined ? {} : { code: n.code }), version: String(n.version), ...(deleted ? { deletedAt: fault === "sdNoStamp" ? undefined : n.deletedAt, deletedBy: n.deletedBy } : {}) });
  const showStamp = (s) => ({ id: s.id, title: s.title, version: String(s.version) });

  // Removes a note for good, with its files' rows.
  function purge(n, { tenantId, actor, traceId, operation }) {
    if (fault !== "sdPurgeKeepsRow") notes.splice(notes.indexOf(n), 1);
    for (let i = files.length - 1; i >= 0; i--) if (files[i].recordId === n.id) files.splice(i, 1);
    record({ actor, tenantId, kind: "delete", ...(fault === "sdPurgeNoAction" ? {} : { action: "purge" }), outcome: "succeeded", resource: { type: "Notes.Note", id: n.id }, traceId, ...(operation ? { operation } : {}) });
  }

  return createServer((req, res) => {
    const url = new URL(req.url, "http://stub");
    const traceId = randomBytes(16).toString("hex");
    const problem = (status, code, title, extra = {}) => {
      res.writeHead(status, { "content-type": "application/problem+json", "cache-control": "no-store" });
      res.end(JSON.stringify({ type: `urn:eolent:error:${code}`, title, status, code, traceId, ...extra }));
    };
    const json = (status, body, headers = {}) => {
      res.writeHead(status, { "content-type": "application/json", ...headers });
      res.end(JSON.stringify(body));
    };
    const notFound = () => problem(404, "Eolent.NotFound", "Not found");
    const forbidden = () => problem(403, "Eolent.Forbidden", "Forbidden");
    const validation = (errors) => problem(400, "Eolent.Validation", "The request is not valid", { errors });
    const noContent = () => res.writeHead(204).end();

    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      const path = url.pathname;
      const token = /^Bearer (.+)$/.exec(req.headers.authorization ?? "")?.[1];
      const p = SD_TOKENS[token];
      if (!p) return problem(401, "Eolent.Unauthenticated", "Authentication required");
      const raw = Buffer.concat(chunks);
      let body;
      if (raw.length > 0 && !(req.headers["content-type"] ?? "").startsWith("multipart/")) {
        try {
          body = JSON.parse(raw.toString("utf8"));
        } catch {
          return problem(400, "Eolent.Validation", "The request is not valid", { errors: [{ code: "Eolent.Validation.Malformed", detail: "The body is not JSON." }] });
        }
      }
      const holds = (permission) => p.permissions.includes(permission);
      const etagOf = (version) => `"${version}"`;
      const checkMatch = (version) => {
        const given = req.headers["if-match"];
        if (given === undefined) return problem(428, "Eolent.PreconditionRequired", "Precondition required"), false;
        if (given !== etagOf(version)) return problem(412, "Eolent.PreconditionFailed", "Precondition failed"), false;
        return true;
      };
      const actor = p.onBehalfOf ? { type: "agent", id: p.id, onBehalfOf: { type: "user", id: p.onBehalfOf } } : { type: "user", id: p.id };
      const page = (items, extra = {}) => json(200, { items, nextCursor: null, ...extra });
      const mine = (r) => r.tenantId === p.tenant;

      // Test-only operations of the retention job --------------------------------------------------------------------
      if (path === "/conformance/soft-delete/backdate" && req.method === "POST") {
        const n = notes.find((x) => x.id === body?.id && mine(x));
        if (!n || !n.isDeleted) return notFound();
        n.deletedAt = new Date(Date.now() - Number(body.daysAgo) * 86400000).toISOString();
        return noContent();
      }
      if (path === "/conformance/soft-delete/run-retention" && req.method === "POST") {
        if (fault !== "sdJobNeverPurges") {
          const cutoff = Date.now() - RETENTION_DAYS * 86400000;
          for (const n of [...notes]) {
            if (n.isDeleted && (Date.parse(n.deletedAt) < cutoff || fault === "sdJobPurgesRecent")) purge(n, { tenantId: n.tenantId, actor: { type: "system" }, traceId });
          }
        }
        return noContent();
      }

      // Audit log ----------------------------------------------------------------------------------------------------
      if (path === "/api/v1/audit-logs" && req.method === "GET") {
        if (!holds("Audit.AuditLogs.Read")) return forbidden();
        const byId = url.searchParams.get("filter[resource.id]");
        return page(audit.filter((e) => e.tenantId === p.tenant && (byId === null || e.resource.id === byId)));
      }

      // Stamps: softDelete false ----------------------------------------------------------------------------------
      // A restore of a stamp exists nowhere: the route is not there (sdHardDeleteKept keeps the row and adds one).
      const stRestore = /^\/api\/v1\/stamps\/([^/]+)\/actions\/restore$/.exec(path);
      if (stRestore && fault === "sdHardDeleteKept" && req.method === "POST") {
        const s = stamps.find((x) => x.id === stRestore[1] && mine(x) && x.isDeleted);
        if (!s) return notFound();
        s.isDeleted = false;
        return json(200, showStamp(s));
      }
      const st = /^\/api\/v1\/stamps(?:\/([^/]+))?$/.exec(path);
      if (st) {
        if (st[1] === undefined) {
          if (req.method === "GET") return holds("Stamps.Stamps.Read") ? page(stamps.filter((s) => mine(s) && !s.isDeleted).map(showStamp)) : forbidden();
          if (req.method !== "POST") return problem(405, "Eolent.MethodNotAllowed", "Method not allowed");
          if (!holds("Stamps.Stamps.Create")) return forbidden();
          if (typeof body?.title !== "string" || body.title === "") return validation([{ code: "Eolent.Validation.Required", pointer: "/title" }]);
          const s = { id: randomUUID(), tenantId: p.tenant, title: body.title, version: 1, isDeleted: false };
          stamps.push(s);
          return json(201, showStamp(s), { location: `/api/v1/stamps/${s.id}`, etag: etagOf(s.version) });
        }
        const s = stamps.find((x) => x.id === st[1] && mine(x) && !x.isDeleted);
        if (req.method === "GET") return !holds("Stamps.Stamps.Read") ? forbidden() : s ? json(200, showStamp(s), { etag: etagOf(s.version) }) : notFound();
        if (req.method !== "DELETE") return problem(405, "Eolent.MethodNotAllowed", "Method not allowed");
        if (!holds("Stamps.Stamps.Delete")) return forbidden();
        if (!s) return notFound();
        if (!checkMatch(s.version)) return;
        if (fault === "sdHardDeleteKept") s.isDeleted = true;
        else stamps.splice(stamps.indexOf(s), 1);
        record({ actor, tenantId: p.tenant, kind: "delete", outcome: "succeeded", resource: { type: "Stamps.Stamp", id: s.id }, traceId });
        return noContent();
      }

      // Notes: softDelete true ---------------------------------------------------------------------------------------
      const m = /^\/api\/v1\/notes(?:\/([^/]+)(?:\/(files)|\/actions\/(restore|purge))?)?$/.exec(path);
      if (!m) return notFound();
      if (m[1] === undefined) {
        if (req.method === "GET") {
          if (!holds("Notes.Notes.Read")) return forbidden();
          const wantDeleted = url.searchParams.get("filter[deleted]") === "true";
          if (wantDeleted) {
            if (!(holds("Notes.Notes.Restore") || holds("Notes.Notes.Purge") || fault === "sdDeletedListOpen")) return forbidden();
            const tenantOk = (n) => mine(n) || fault === "sdOtherTenantList";
            const rows = notes.filter((n) => tenantOk(n) && (n.isDeleted || fault === "sdDeletedListAll"));
            return page(rows.map((n) => show(n, true)), url.searchParams.get("includeTotal") === "true" ? { totalCount: rows.length } : {});
          }
          const q = url.searchParams.get("q");
          const rows = notes.filter((n) => mine(n) && (!n.isDeleted || fault === "sdListLeaks" || (q !== null && fault === "sdSearchLeaks")));
          const found = q === null ? rows : rows.filter((n) => `${n.title} ${n.code ?? ""}`.toLowerCase().includes(q.toLowerCase()));
          const matches = (n) => q === null || `${n.title} ${n.code ?? ""}`.toLowerCase().includes(q.toLowerCase());
          const total = fault === "sdCountLeaks" ? notes.filter((n) => mine(n) && matches(n)).length : found.length;
          return page(found.map((n) => show(n)), url.searchParams.get("includeTotal") === "true" ? { totalCount: total } : {});
        }
        if (req.method !== "POST") return problem(405, "Eolent.MethodNotAllowed", "Method not allowed");
        if (!holds("Notes.Notes.Create")) return forbidden();
        if (typeof body?.title !== "string" || body.title === "") return validation([{ code: "Eolent.Validation.Required", pointer: "/title" }]);
        if (typeof body.code === "string") {
          const clash = notes.find((x) => mine(x) && x.code === body.code && (!x.isDeleted || fault !== "sdUniqueFreed"));
          if (clash) return problem(409, "Notes.Notes.CodeTaken", "The code is taken", fault === "sdUniqueNamesRecord" && clash.isDeleted ? { detail: `The code is held by the deleted note ${clash.id}` } : {});
        }
        const n = { id: randomUUID(), tenantId: p.tenant, title: body.title, code: body.code, version: 1, isDeleted: false };
        notes.push(n);
        record({ actor, tenantId: p.tenant, kind: "create", outcome: "succeeded", resource: { type: "Notes.Note", id: n.id }, traceId });
        return json(201, show(n), { location: `/api/v1/notes/${n.id}`, etag: etagOf(n.version) });
      }

      // A deleted record does not exist for any operation except restore and purge.
      const any = notes.find((x) => x.id === m[1] && (mine(x) || ((m[3] === "restore" && fault === "sdOtherTenantRestore") || (m[3] === "purge" && fault === "sdOtherTenantRestore"))));
      const n = any && (!any.isDeleted || fault === "sdDetailServed" || (m[2] === "files" && fault === "sdFilesServed")) ? any : undefined;

      if (m[3] === "restore") {
        if (req.method !== "POST") return problem(405, "Eolent.MethodNotAllowed", "Method not allowed");
        if (!holds("Notes.Notes.Restore") && fault !== "sdRestoreOpen" && !(fault === "sdPurgeAllowsRestore" && holds("Notes.Notes.Purge"))) return forbidden();
        if (!any || (!any.isDeleted && fault !== "sdRestoreNotDeleted")) return notFound();
        any.isDeleted = false;
        delete any.deletedAt;
        delete any.deletedBy;
        any.version++;
        if (fault === "sdRestoreNewId") any.id = randomUUID();
        if (fault !== "sdRestoreNotAudited") record({ actor, tenantId: any.tenantId, kind: "restore", outcome: "succeeded", resource: { type: "Notes.Note", id: any.id }, traceId });
        return json(200, show(any), { etag: etagOf(any.version) });
      }
      if (m[3] === "purge") {
        if (req.method !== "POST") return problem(405, "Eolent.MethodNotAllowed", "Method not allowed");
        if (!holds("Notes.Notes.Purge") && fault !== "sdPurgeOpen" && !(fault === "sdRestorerPurges" && holds("Notes.Notes.Restore"))) return forbidden();
        if (!any || (!any.isDeleted && fault !== "sdPurgeLive")) return notFound();
        purge(any, { tenantId: any.tenantId, actor, traceId, operation: "notesNotesPurge" });
        return noContent();
      }
      if (m[2] === "files") {
        if (!n) return notFound();
        if (req.method === "GET") return holds("Notes.Notes.Read") ? page(files.filter((f) => f.recordId === n.id).map((f) => ({ id: f.id, name: f.name }))) : forbidden();
        if (req.method === "POST") {
          if (!holds("Notes.Notes.Update")) return forbidden();
          const name = /filename="([^"]*)"/.exec(raw.toString("latin1"))?.[1] ?? "file";
          const f = { id: randomUUID(), recordId: n.id, name };
          files.push(f);
          return json(201, { id: f.id, name: f.name }, { location: `/api/v1/notes/${n.id}/files/${f.id}/content` });
        }
        return problem(405, "Eolent.MethodNotAllowed", "Method not allowed");
      }

      const verb = req.method === "GET" ? "Read" : req.method === "PATCH" ? "Update" : req.method === "DELETE" ? "Delete" : undefined;
      if (verb === undefined) return problem(405, "Eolent.MethodNotAllowed", "Method not allowed");
      if (!holds(`Notes.Notes.${verb}`)) return forbidden();
      if (req.method === "GET") return n ? json(200, show(n), { etag: etagOf(n.version) }) : notFound();
      const target = any && mine(any) && (!any.isDeleted || fault === "sdChangeAllowed" || (req.method === "DELETE" && fault === "sdSecondDeleteOk")) ? any : undefined;
      if (!target) return notFound();
      if (!checkMatch(target.version)) return;
      if (req.method === "DELETE") {
        target.isDeleted = true;
        target.deletedAt = new Date().toISOString();
        target.deletedBy = fault === "sdStampsUser" ? (p.onBehalfOf ?? p.id) : p.id;
        target.version++;
        if (fault === "sdFilesLostOnDelete") for (let i = files.length - 1; i >= 0; i--) if (files[i].recordId === target.id) files.splice(i, 1);
        record({ actor, tenantId: p.tenant, kind: "delete", outcome: "succeeded", resource: { type: "Notes.Note", id: target.id }, traceId });
        return noContent();
      }
      if (typeof body?.title === "string") target.title = body.title;
      target.version++;
      record({ actor, tenantId: p.tenant, kind: "update", outcome: "succeeded", resource: { type: "Notes.Note", id: target.id }, traceId });
      return json(200, show(target), { etag: etagOf(target.version) });
    });
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const arg = (name) => args[args.indexOf(name) + 1];
  const port = Number(args.includes("--port") ? arg("--port") : 8082);
  const server = createSoftDeleteStub({ fault: args.includes("--fault") ? arg("--fault") : undefined });
  server.listen(port, "127.0.0.1", () => console.log(`soft delete stub on http://127.0.0.1:${port}`));
}
