// A stub of a deployment that supports the history contract (spec/history.md), used only to prove the runner's category
// "history". It is a separate server, like the lines stub.
//
//   node conformance/stub/history.mjs [--port 8086] [--fault <name>]
//
// Two tenants. /api/v1/deals (history, soft delete, a sensitive accountNumber, a reference customerId to
// /api/v1/customers, lines), /api/v1/memos (history, no soft delete) and /api/v1/visits (history, own records: person).
// The stub keeps a log as an audit module would, with more in it than a history shows.
//
// Faults (each breaks one rule; selftest-expectations.json says which tests must fail):
//   hsOldestFirst, hsNoValues, hsExtraProperties, hsOtherRecords, hsReadsShown, hsDeniedShown, hsCursorIgnored,
//   hsDefaultPage50, hsLimitUnchecked, hsSortIgnored, hsSensitiveShown, hsNeedsAuditRead, hsNoHistoryPermission,
//   hsNoReadPermission, hsUnknownIsEmpty, hsOtherTenant, hsNoNames, hsNameFromLog, hsNamesToAll, hsNoReferenceName,
//   hsReferenceNameToAll, hsDeletedShown, hsDeletedToRestorer, hsRestoreForgets, hsHardDeletedShown, hsNoLines, hsLinesOfOthers, hsNoParent,
//   hsOwnerNeedsReadAll, hsOwnOpen

import { createServer } from "node:http";
import { randomUUID, randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";

export const HS_TENANT_A = "6b1f0f7e-3b0e-4b8c-8f6f-1a2d6f7c9e10";
export const HS_TENANT_B = "9c2d1a3e-4f5b-4a6c-8d7e-0f1a2b3c4d5e";

const KINDS = {
  deals: { type: "Sales.Deal", perm: "Sales.Deals", softDelete: true },
  memos: { type: "Sales.Memo", perm: "Sales.Memos" },
  visits: { type: "Sales.Visit", perm: "Sales.Visits", owned: true }
};
const LINE_TYPE = "Sales.DealLine";
const PEOPLE = "Identity.People.Read";
const CUSTOMERS = "Sales.Customers.Read";

const id = (n) => `00000000-0000-4000-8000-0000000000${String(n).padStart(2, "0")}`;
const every = (verbs) => Object.values(KINDS).flatMap((k) => verbs.map((v) => `${k.perm}.${v}`));
const reading = [...every(["Read", "ReadHistory"]), CUSTOMERS, PEOPLE];
const write = [...reading, ...every(["Create", "Update", "Delete"]), "Sales.Customers.Create"];
const all = [...write, "Sales.Deals.Restore", "Sales.Visits.ReadAll", "Sales.Visits.WriteAll", "Audit.AuditLogs.Read"];
export const HS_TOKENS = {
  "token-hs-admin": { id: id(1), name: "Jana Novakova", tenant: HS_TENANT_A, permissions: all },
  "token-hs-reader": { id: id(2), name: "Reader", tenant: HS_TENANT_A, permissions: reading },
  "token-hs-nohistory": { id: id(3), name: "No history", tenant: HS_TENANT_A, permissions: [...every(["Read"]), PEOPLE] },
  "token-hs-noread": { id: id(4), name: "No read", tenant: HS_TENANT_A, permissions: [...every(["ReadHistory"]), PEOPLE] },
  "token-hs-nonames": { id: id(5), name: "No names", tenant: HS_TENANT_A, permissions: reading.filter((p) => p !== PEOPLE) },
  "token-hs-noref": { id: id(6), name: "No customers", tenant: HS_TENANT_A, permissions: reading.filter((p) => p !== CUSTOMERS) },
  "token-hs-owner": { id: id(7), name: "Owner", tenant: HS_TENANT_A, permissions: write },
  "token-hs-other": { id: id(8), name: "Other", tenant: HS_TENANT_A, permissions: write },
  "token-hs-b": { id: id(9), name: "Bravo", tenant: HS_TENANT_B, permissions: all }
};

export function createHistoryStub({ fault, auditDelayMs = 50 } = {}) {
  const records = []; // { id, kind, tenantId, ownerUserId, version, isDeleted, data, lines }
  const customers = []; // { id, tenantId, name }
  const log = [];
  let clock = Date.now();

  // The log holds what a history does not show: the tenant, the trace, the client and the name of the time.
  const record = (p, traceId, entry) => {
    clock = Math.max(clock + 1, Date.now());
    const e = {
      id: randomUUID(),
      occurredAt: new Date(clock).toISOString(),
      tenantId: p.tenant,
      actor: { type: "user", id: p.id, name: "the name of that time" },
      outcome: "succeeded",
      operation: "salesOperation",
      traceId,
      client: { ip: "192.0.2.1" },
      ...entry
    };
    setTimeout(() => log.push(e), auditDelayMs);
  };

  const diff = (before, after) =>
    Object.keys({ ...before, ...after })
      .filter((k) => k !== "id" && before[k] !== after[k])
      .map((k) => {
        if (k === "accountNumber" && fault !== "hsSensitiveShown") return { path: `/${k}`, redacted: true };
        return { path: `/${k}`, ...(before[k] === undefined ? {} : { old: before[k] }), ...(after[k] === undefined ? {} : { new: after[k] }) };
      });

  const show = (r) => ({ id: r.id, ...r.data, version: String(r.version), ...(KINDS[r.kind].owned ? { ownerUserId: r.ownerUserId } : {}), ...(r.kind === "deals" ? { lines: r.lines } : {}) });

  const logLines = (p, traceId, r, before, after) => {
    const entry = (lineId, kind, changes) => record(p, traceId, { kind, resource: { type: LINE_TYPE, id: lineId }, parent: { type: KINDS[r.kind].type, id: r.id }, ...(changes ? { changes } : {}) });
    for (const l of after) {
      const old = before.find((x) => x.id === l.id);
      if (!old) entry(l.id, "create", diff({}, l));
      else if (diff(old, l).length) entry(l.id, "update", diff(old, l));
    }
    for (const l of before) if (!after.some((x) => x.id === l.id)) entry(l.id, "delete");
  };

  // One entry as the history shows it to the caller.
  function item(e, p) {
    const can = (permission) => p.permissions.includes(permission);
    const names = can(PEOPLE) || can("Identity.Users.Read") || fault === "hsNamesToAll";
    const person = Object.values(HS_TOKENS).find((t) => t.id === e.actor.id);
    const name = fault === "hsNameFromLog" ? e.actor.name : fault === "hsNoNames" || !names ? undefined : person?.name;
    const changes = e.changes?.map((c) => {
      if (c.path !== "/customerId" || fault === "hsNoReferenceName" || (!can(CUSTOMERS) && fault !== "hsReferenceNameToAll")) return c;
      const linked = (value) => customers.find((x) => x.id === value && x.tenantId === p.tenant)?.name;
      return { ...c, oldName: linked(c.old), newName: linked(c.new) };
    });
    const shown = {
      id: e.id,
      occurredAt: e.occurredAt,
      actor: { type: e.actor.type, id: e.actor.id, name },
      kind: e.kind,
      resource: e.resource,
      parent: fault === "hsNoParent" ? undefined : e.parent,
      changes: fault === "hsNoValues" ? changes?.map(({ path, redacted }) => ({ path, redacted })) : changes
    };
    return fault === "hsExtraProperties" ? { ...e, ...shown } : shown;
  }

  return createServer((req, res) => {
    const url = new URL(req.url, "http://stub");
    const traceId = /^00-([0-9a-f]{32})-/.exec(req.headers.traceparent ?? "")?.[1] ?? randomBytes(16).toString("hex");
    const problem = (status, code, title, extra = {}) => {
      res.writeHead(status, { "content-type": "application/problem+json", "cache-control": "no-store" });
      res.end(JSON.stringify({ type: `urn:eolent:error:${code}`, title, status, code, traceId, ...extra }));
    };
    const json = (status, body) => {
      res.writeHead(status, { "content-type": "application/json" });
      res.end(JSON.stringify(body));
    };
    const notFound = () => problem(404, "Eolent.NotFound", "Not found");
    const forbidden = () => problem(403, "Eolent.Forbidden", "Forbidden");
    const invalid = (parameter) => problem(400, "Eolent.Validation", "The request is not valid", { errors: [{ code: "Eolent.Validation.Invalid", parameter }] });

    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      const p = HS_TOKENS[/^Bearer (.+)$/.exec(req.headers.authorization ?? "")?.[1]];
      if (!p) return problem(401, "Eolent.Unauthenticated", "Authentication required");
      const can = (permission) => p.permissions.includes(permission);
      const body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString("utf8")) : undefined;
      const [segment, second, third, fourth] = url.pathname.split("/").slice(3); // after /api/v1

      if (url.pathname === "/api/v1/me/access") return json(200, { userId: p.id });
      if (segment === "audit-logs") return can("Audit.AuditLogs.Read") ? json(200, { items: [], nextCursor: null }) : forbidden();
      if (segment === "customers" && req.method === "POST") {
        const row = { id: randomUUID(), tenantId: p.tenant, name: body.name };
        customers.push(row);
        return json(201, { id: row.id });
      }
      const k = KINDS[segment];
      if (!k) return notFound();
      const kind = segment;
      const mayRead = (r) => !k.owned || r.ownerUserId === p.id || can(`${k.perm}.ReadAll`);
      const found = records.find((r) => r.kind === kind && r.id === second && r.tenantId === p.tenant && mayRead(r));
      const withIds = (lines) => (lines ?? []).map((l) => ({ ...l, id: l.id ?? randomUUID() }));

      if (second === undefined && req.method === "POST") {
        if (!can(`${k.perm}.Create`)) return forbidden();
        const { lines, ...data } = body;
        const r = { id: randomUUID(), kind, tenantId: p.tenant, ownerUserId: p.id, version: 1, data, lines: withIds(lines) };
        records.push(r);
        record(p, traceId, { kind: "create", resource: { type: k.type, id: r.id }, changes: diff({}, r.data) });
        logLines(p, traceId, r, [], r.lines);
        return json(201, show(r));
      }

      if (third === "history" && req.method === "GET") {
        const mayHistory = can(`${k.perm}.ReadHistory`) || fault === "hsNoHistoryPermission";
        const mayGet = can(`${k.perm}.Read`) || fault === "hsNoReadPermission";
        if (!mayHistory || !mayGet || (fault === "hsNeedsAuditRead" && !can("Audit.AuditLogs.Read"))) return forbidden();
        let r = found;
        if (!r && fault === "hsOtherTenant") r = records.find((x) => x.id === second && x.tenantId !== p.tenant);
        if (!r && fault === "hsOwnOpen") r = records.find((x) => x.id === second && x.tenantId === p.tenant);
        if (r && k.owned && fault === "hsOwnerNeedsReadAll" && !can(`${k.perm}.ReadAll`)) r = undefined;
        if (r?.isGone && fault !== "hsHardDeletedShown") r = undefined;
        if (r?.isDeleted && fault !== "hsDeletedShown" && !(fault === "hsDeletedToRestorer" && can(`${k.perm}.Restore`))) r = r.isGone ? r : undefined;
        if (!r && fault !== "hsUnknownIsEmpty") return notFound();

        for (const name of url.searchParams.keys()) if (!["limit", "cursor"].includes(name) && fault !== "hsSortIgnored") return invalid(name);
        const limit = Number(url.searchParams.get("limit") ?? (fault === "hsDefaultPage50" ? 50 : 20));
        if ((!Number.isInteger(limit) || limit < 1 || limit > 200) && fault !== "hsLimitUnchecked") return invalid("limit");

        const mine = log
          .filter((e) => e.tenantId === r?.tenantId)
          .filter((e) => fault !== "hsRestoreForgets" || !r.restoredAt || e.occurredAt >= r.restoredAt)
          .filter((e) => e.outcome === "succeeded" || fault === "hsDeniedShown")
          .filter((e) => e.kind !== "read" || fault === "hsReadsShown")
          .filter((e) => {
            if (e.parent) return fault !== "hsNoLines" && (e.parent.id === r.id || fault === "hsLinesOfOthers");
            return e.resource.id === r.id || (fault === "hsOtherRecords" && e.resource.type === k.type);
          })
          .sort((a, b) => (fault === "hsOldestFirst" ? 1 : -1) * a.occurredAt.localeCompare(b.occurredAt));
        const from = fault === "hsCursorIgnored" ? 0 : Number(url.searchParams.get("cursor") ?? 0);
        const next = from + limit < mine.length ? String(from + limit) : null;
        return json(200, { items: mine.slice(from, from + limit).map((e) => item(e, p)), nextCursor: next });
      }

      if (third === "actions" && fourth === "restore" && req.method === "POST") {
        if (!can(`${k.perm}.Restore`)) return forbidden();
        if (!found?.isDeleted) return notFound();
        found.isDeleted = false;
        found.version++;
        record(p, traceId, { kind: "restore", resource: { type: k.type, id: found.id } });
        found.restoredAt = new Date(clock).toISOString();
        return json(200, show(found));
      }

      const verb = { GET: "Read", PATCH: "Update", DELETE: "Delete" }[req.method];
      if (!verb || third !== undefined) return notFound();
      if (!can(`${k.perm}.${verb}`)) {
        record(p, traceId, { kind: verb.toLowerCase(), outcome: "denied", resource: { type: k.type, id: second } });
        return forbidden();
      }
      if (!found || found.isDeleted || found.isGone) return notFound();
      if (verb === "Read") {
        record(p, traceId, { kind: "read", resource: { type: k.type, id: found.id } });
        return json(200, show(found));
      }
      if (req.headers["if-match"] !== `"${found.version}"`) return problem(412, "Eolent.PreconditionFailed", "The record has changed");
      if (verb === "Delete") {
        if (k.softDelete) found.isDeleted = true;
        else found.isGone = true;
        record(p, traceId, { kind: "delete", resource: { type: k.type, id: found.id } });
        res.writeHead(204).end();
        return;
      }
      const { lines, ...data } = body;
      const before = { ...found.data };
      Object.assign(found.data, data);
      found.version++;
      record(p, traceId, { kind: "update", resource: { type: k.type, id: found.id }, changes: diff(before, found.data) });
      if (lines !== undefined) {
        const old = found.lines;
        found.lines = withIds(lines);
        logLines(p, traceId, found, old, found.lines);
      }
      return json(200, show(found));
    });
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const arg = (name) => process.argv[process.argv.indexOf(name) + 1];
  const port = process.argv.includes("--port") ? Number(arg("--port")) : 8086;
  createHistoryStub({ fault: process.argv.includes("--fault") ? arg("--fault") : undefined }).listen(port, "127.0.0.1", () => console.log(`history stub on ${port}`));
}
