// A stub of a deployment that supports the import contract (spec/import.md), used only to prove the runner's category
// "import". It is a separate server, like the soft delete stub.
//
//   node conformance/stub/import.mjs [--port 8083] [--fault <name>]
//
// Two tenants. Collections: /api/v1/partners (name unique) and /api/v1/contracts (number unique, partnerId a reference to
// a partner, an optional code that is unique too, a gap-free serial the server writes, import true). IMPORT_MAX_ROWS is the deployment's limit.
//
// Faults (each breaks one rule; selftest-expectations.json says which tests must fail):
//   imCheckWrites, imCheckAudits, imCheckUsesNumbers, imStopsAtFirst, imPartialWrite, imNoSkip, imRepeatedKeyAccepted,
//   imNoEntry, imNoCount, imNoRowEntry, imSkipsBeforeChecking, imUniqueCrashes, imKeysAcrossTenants, imKeysIgnoreCase, imUniqueWrongCode, imOtherTenantMatch, imAmbiguousTakesFirst, imBothAccepted, imUnknownIgnored,
//   imNoPermissionCheck, imNoCreateCheck, imNoLimit, imRowNumbersFromZero

import { createServer } from "node:http";
import { randomUUID, randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";

export const IM_TENANT_A = "6b1f0f7e-3b0e-4b8c-8f6f-1a2d6f7c9e10";
export const IM_TENANT_B = "9c2d1a3e-4f5b-4a6c-8d7e-0f1a2b3c4d5e";
export const IMPORT_MAX_ROWS = 20;

const id = (n) => `00000000-0000-4000-8000-0000000000${String(n).padStart(2, "0")}`;
const data = ["Contracts.Contracts.Read", "Contracts.Partners.Create", "Contracts.Partners.Read"];
const all = [...data, "Contracts.Contracts.Create", "Contracts.Contracts.Import", "Audit.AuditLogs.Read"];
export const IM_TOKENS = {
  "token-im-admin": { id: id(1), tenant: IM_TENANT_A, permissions: all },
  "token-im-creator": { id: id(2), tenant: IM_TENANT_A, permissions: [...data, "Contracts.Contracts.Create"] },
  "token-im-importer": { id: id(3), tenant: IM_TENANT_A, permissions: [...data, "Contracts.Contracts.Import"] },
  "token-im-b": { id: id(5), tenant: IM_TENANT_B, permissions: all }
};

export function createImportStub({ fault, auditDelayMs = 50 } = {}) {
  const partners = []; // { id, tenantId, name }
  const contracts = []; // { id, tenantId, title, number, partnerId, serial }
  const audit = [];
  const serials = new Map(); // tenant -> last serial used

  const record = (entry) => {
    const e = { id: randomUUID(), occurredAt: new Date().toISOString(), outcome: "succeeded", ...entry };
    setTimeout(() => audit.push(e), auditDelayMs);
  };
  const nextSerial = (tenantId) => {
    const n = (serials.get(tenantId) ?? 0) + 1;
    serials.set(tenantId, n);
    return n;
  };
  const name = (v) => String(v).trim().toLowerCase(); // how a linked name is compared (section 4)
  const key = (v) => (fault === "imKeysIgnoreCase" ? v.toLowerCase() : v); // how the unique rule compares numbers: exactly
  const known = ["title", "number", "code", "partnerId", "partner"];

  // The errors of one row, and the partner it names.
  function check(row, tenantId) {
    const errors = [];
    const add = (field, code) => errors.push({ ...(field ? { field } : {}), code });
    if (fault !== "imUnknownIgnored") for (const p of Object.keys(row)) if (!known.includes(p)) add(p, "Eolent.Validation.UnknownValue");
    if (typeof row.title !== "string" || !row.title.trim()) add("title", "Eolent.Validation.Required");
    if (typeof row.number !== "string" || !row.number.trim()) add("number", "Eolent.Validation.Required");
    let partnerId = row.partnerId;
    const mine = partners.filter((p) => fault === "imOtherTenantMatch" || p.tenantId === tenantId);
    if (row.partner !== undefined && row.partnerId !== undefined && fault !== "imBothAccepted") add("partner", "Eolent.Validation.Invalid");
    else if (row.partner !== undefined) {
      const found = mine.filter((p) => name(p.name) === name(row.partner));
      if (found.length === 0) add("partner", "Eolent.Validation.UnknownValue");
      else if (found.length > 1 && fault !== "imAmbiguousTakesFirst") add("partner", "Eolent.Validation.Ambiguous");
      else partnerId = found[0].id;
    } else if (partnerId !== undefined && !mine.some((p) => p.id === partnerId)) add("partnerId", "Eolent.Validation.UnknownValue");
    return { errors, partnerId };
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
    const invalid = (code, pointer) => problem(400, "Eolent.Validation", "The request is not valid", { errors: [{ code, pointer }] });

    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      const p = IM_TOKENS[/^Bearer (.+)$/.exec(req.headers.authorization ?? "")?.[1]];
      if (!p) return problem(401, "Eolent.Unauthenticated", "Authentication required");
      const can = (permission) => p.permissions.includes(permission);
      const actor = { type: "user", id: p.id };
      let body;
      try {
        body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString("utf8")) : undefined;
      } catch {
        return invalid("Eolent.Validation.Malformed", "");
      }
      const path = url.pathname;
      const list = (rows) => {
        const limit = Number(url.searchParams.get("limit") ?? 50);
        const from = Number(url.searchParams.get("cursor") ?? 0);
        const next = from + limit < rows.length ? String(from + limit) : undefined;
        return json(200, { items: rows.slice(from, from + limit).map(({ tenantId, ...x }) => x), ...(next ? { nextCursor: next } : {}) });
      };
      const create = (tenantId, values) => {
        const row = { id: randomUUID(), tenantId, ...values, serial: nextSerial(tenantId) };
        contracts.push(row);
        if (fault !== "imNoRowEntry") record({ actor, tenantId, kind: "create", resource: { type: "Contracts.Contract", id: row.id }, traceId });
        return row;
      };

      if (path === "/api/v1/audit-logs") {
        if (!can("Audit.AuditLogs.Read")) return problem(403, "Eolent.Forbidden", "Forbidden");
        const want = (name) => url.searchParams.get(`filter[${name}]`);
        return list(
          audit.filter((e) => e.tenantId === p.tenant && (!want("resource.type") || e.resource?.type === want("resource.type")) && (!want("resource.id") || e.resource?.id === want("resource.id")) && (!want("traceId") || e.traceId === want("traceId")))
        );
      }
      if (path === "/api/v1/partners" && req.method === "POST") {
        const row = { id: randomUUID(), tenantId: p.tenant, name: body.name };
        partners.push(row);
        return json(201, { id: row.id, name: row.name });
      }
      if (path === "/api/v1/contracts" && req.method === "GET") return list(contracts.filter((c) => c.tenantId === p.tenant));
      if (path === "/api/v1/contracts" && req.method === "POST") {
        const { errors, partnerId } = check(body, p.tenant);
        if (errors.length) return problem(400, "Eolent.Validation", "The request is not valid", { errors: errors.map((e) => ({ code: e.code, pointer: `/${e.field}` })) });
        if (contracts.some((c) => c.tenantId === p.tenant && c.number === body.number)) return problem(409, "Contracts.Contracts.NumberTaken", "The number is taken");
        const row = create(p.tenant, { title: body.title, number: body.number, partnerId });
        return json(201, { id: row.id });
      }
      if (path === "/api/v1/contracts/actions/import" && req.method === "POST") {
        const denied = (fault !== "imNoPermissionCheck" && !can("Contracts.Contracts.Import")) || (fault !== "imNoCreateCheck" && !can("Contracts.Contracts.Create"));
        if (denied) return problem(403, "Eolent.Forbidden", "Forbidden");
        if (typeof body?.dryRun !== "boolean") return invalid("Eolent.Validation.Required", "/dryRun");
        const rows = body.rows;
        if (!Array.isArray(rows) || rows.length === 0 || rows.some((r) => r === null || typeof r !== "object" || Array.isArray(r))) return invalid("Eolent.Validation.Required", "/rows");
        if (rows.length > IMPORT_MAX_ROWS && fault !== "imNoLimit") return invalid("Eolent.Validation.OutOfRange", "/rows");

        const mine = contracts.filter((c) => fault === "imKeysAcrossTenants" || c.tenantId === p.tenant);
        const times = new Map();
        for (const r of rows) if (typeof r.number === "string") times.set(key(r.number), (times.get(key(r.number)) ?? 0) + 1);
        const errors = [];
        const fresh = [];
        const codes = new Set(mine.map((c) => c.code).filter((c) => c !== undefined));
        let crashed = false;
        let skipped = 0;
        rows.forEach((r, i) => {
          const { errors: found, partnerId } = check(r, p.tenant);
          if (typeof r.number === "string" && times.get(key(r.number)) > 1 && fault !== "imRepeatedKeyAccepted") found.push({ field: "number", code: "Eolent.Validation.Duplicate" });
          const exists = typeof r.number === "string" && mine.some((c) => key(c.number) === key(r.number));
          if (fault === "imSkipsBeforeChecking" && exists) return void skipped++;
          if (r.code !== undefined && !exists) {
            if (codes.has(r.code)) {
              if (fault === "imUniqueCrashes") crashed = true;
              found.push({ field: "code", code: fault === "imUniqueWrongCode" ? "Contracts.Contracts.NumberTaken" : "Contracts.Contracts.CodeTaken" });
            }
            codes.add(r.code);
          }
          if (found.length === 0 && exists && fault !== "imNoSkip") skipped++;
          else if (found.length === 0) fresh.push({ title: r.title, number: r.number, code: r.code, partnerId });
          if (fault === "imStopsAtFirst" && errors.length) return;
          for (const e of found) errors.push({ row: fault === "imRowNumbersFromZero" ? i : i + 1, ...e });
        });

        if (crashed) return problem(500, "Eolent.Internal", "Unexpected error");
        const before = serials.get(p.tenant) ?? 0;
        const count = fresh.length;
        const writes = errors.length === 0 ? !body.dryRun || fault === "imCheckWrites" : fault === "imPartialWrite" && !body.dryRun;
        if (writes) for (const values of fresh) create(p.tenant, values);
        if (body.dryRun && fault === "imCheckAudits") record({ actor, tenantId: p.tenant, kind: "action", action: "import", resource: { type: "Contracts.Contract" }, count, traceId });
        if (body.dryRun && fault === "imCheckUsesNumbers") serials.set(p.tenant, before + count);
        if (!body.dryRun && errors.length === 0 && fault !== "imNoEntry") record({ actor, tenantId: p.tenant, kind: "action", action: "import", resource: { type: "Contracts.Contract" }, ...(fault === "imNoCount" ? {} : { count }), traceId });
        return json(200, { dryRun: body.dryRun, ...(body.dryRun ? { wouldCreate: count } : { created: errors.length ? 0 : count }), skipped, errors });
      }
      return problem(404, "Eolent.NotFound", "Not found");
    });
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const arg = (name) => process.argv[process.argv.indexOf(name) + 1];
  const port = process.argv.includes("--port") ? Number(arg("--port")) : 8083;
  createImportStub({ fault: process.argv.includes("--fault") ? arg("--fault") : undefined }).listen(port, "127.0.0.1", () => console.log(`import stub on ${port}`));
}
