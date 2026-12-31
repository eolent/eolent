// A stub of a conformance host that supports the load contract (spec/load.md), used only to prove the runner's category
// "load". It reads just the parts of a mapping that the category writes.
//
//   node conformance/stub/load.mjs [--port 8084] [--fault <name>]
//
// Two tenants. Collections: /api/v1/partners and /api/v1/contracts (number unique, title required, amount not negative,
// partnerId a reference). The load is the test-only operation POST /conformance/load.
//
// Faults (each breaks one rule; selftest-expectations.json says which tests must fail):
//   ldNoLoading, ldPlanWrites, ldRandomIds, ldRefusesMarked, ldNoMark, ldStopsAtFirst, ldEntryPerRecord, ldNoEntry,
//   ldRewrites, ldNeverUpdates, ldOverwritesPerson, ldNoConflict, ldRecreatesDeleted, ldAlwaysDeletesGone, ldTolerance,
//   ldReadsSecrets, ldMergesUnconfirmed, ldCrossTenant

import { createServer } from "node:http";
import { randomUUID, randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";
import { legacyId, loadedId } from "../lib/load.mjs";

export const LD_TENANT_A = "6b1f0f7e-3b0e-4b8c-8f6f-1a2d6f7c9e10";
export const LD_TENANT_B = "9c2d1a3e-4f5b-4a6c-8d7e-0f1a2b3c4d5e";
export const LD_KEY = Buffer.from("eolent-conformance-load-key-0001").toString("base64");
const TOKENS = { "token-a": { id: "00000000-0000-4000-8000-000000000001", tenant: LD_TENANT_A }, "token-b": { id: "00000000-0000-4000-8000-000000000002", tenant: LD_TENANT_B } };
const RULE = "Contracts.Contracts.NegativeAmount";

export function createLoadStub({ fault, auditDelayMs = 50 } = {}) {
  const stores = { "Contracts.Partner": new Map(), "Contracts.Contract": new Map() };
  const map = new Map(); // tenant, entity, legacy id -> { id, hash, version }
  const audit = [];
  const record = (entry) => {
    const e = { id: randomUUID(), occurredAt: new Date().toISOString(), outcome: "succeeded", ...entry };
    setTimeout(() => audit.push(e), auditDelayMs);
  };
  const cents = (v) => Math.round(Number(v) * 100);

  // A difference is compared as a number (spec/load.md section 12.2): "+0.50" and ".5" are "0.5".
  const decimal = (text) => {
    const m = /^([+-]?)([0-9]*)(?:\.([0-9]*))?$/.exec(String(text));
    if (!m || !(m[2] || m[3])) return undefined;
    const digits = `${m[2].replace(/^0+/, "")}.${(m[3] ?? "").replace(/0+$/, "")}`;
    return m[1] === "-" && digits !== "." ? `-${digits}` : digits;
  };

  function load(body, tenantId, traceId) {
    const { command, mapping, tables, options = {}, merge = [], accepted = [] } = body;
    const rules = mapping.entities.flatMap((e) => Object.values(e.fields));
    const secret = rules.some((r) => /(password|secret|token|apikey|privatekey)$/i.test((r.column ?? "").replace(/[_-]/g, "")));
    const twoRules = rules.some((r) => ["column", "value", "ref"].filter((k) => k in r && !(k === "column" && "ref" in r)).length > 1);
    if ((secret && fault !== "ldReadsSecrets") || twoRules) return undefined;

    const writes = command === "run" || (command === "plan" && fault === "ldPlanWrites");
    // The lines of `accepted` that accept something; every other one is listed.
    const used = new Set();
    const use = (line) => {
      if (line) used.add(line);
      return Boolean(line);
    };
    const report = { reportVersion: "1", verdict: "passed", tenantId, counts: [], sums: [], rejected: [], marked: [], merged: [], conflicts: [], listed: [] };
    const owner = fault === "ldCrossTenant" ? undefined : tenantId;
    const mergedInto = new Map();
    for (const m of merge) {
      if (m.confirmed !== "yes" && fault !== "ldMergesUnconfirmed") continue;
      const survivor = merge.find((x) => x.group === m.group && x.survivor === "yes");
      if (m !== survivor) mergedInto.set(m.legacyId, survivor.legacyId);
    }

    for (const entry of mapping.entities) {
      const entity = entry.target;
      const store = stores[entity];
      const c = { entity, table: entry.from, read: 0, created: 0, updated: 0, unchanged: 0, kept: 0, merged: 0, rejected: 0, leftOut: 0, deleted: 0, erased: 0, goneAbsent: 0, goneLeftOut: 0 };
      report.counts.push(c);
      const prefix = `${tenantId} ${entity} `;
      const seen = new Set();
      let loaded = 0;
      let stopped = false;
      for (const row of tables[entry.from]) {
        c.read++;
        const legacy = legacyId(mapping.source, entry.from, [String(row[entry.key[0]])]);
        seen.add(legacy);
        const survivor = mergedInto.get(legacy);
        if (survivor) {
          c.merged++;
          report.merged.push({ entity, legacyId: legacy, into: survivor });
          if (writes) map.set(prefix + legacy, { ...map.get(prefix + survivor), merged: true });
          continue;
        }
        const values = {};
        let missingRef = false;
        for (const [field, rule] of Object.entries(entry.fields)) {
          if (rule.ref) {
            const target = legacyId(mapping.source, rule.ref === "Contracts.Partner" ? "old_partners" : entry.from, [String(row[rule.column])]);
            const found = map.get(`${tenantId} ${rule.ref} ${mergedInto.get(target) ?? target}`);
            if (found) values[field] = found.id;
            else if (writes) missingRef = true;
            else if (!tables.old_partners.some((p) => p.id === row[rule.column])) missingRef = true;
          } else values[field] = "value" in rule ? rule.value : row[rule.column];
        }
        const reject = (code) => {
          c.rejected++;
          report.rejected.push({ entity, legacyId: legacy, code });
        };
        const id = fault === "ldRandomIds" ? randomUUID() : loadedId(LD_KEY, tenantId, entity, legacy);
        const known = map.get(prefix + legacy);
        const clash = values.number !== undefined && [...store.values()].some((x) => x.tenantId === tenantId && x.number === values.number && x.id !== known?.id);
        const ruled = entity === "Contracts.Contract" && Number(values.amount) < 0;
        if (stopped) { reject("Eolent.Validation.Invalid"); continue; }
        if (missingRef || clash || values.title === "" || (ruled && fault === "ldRefusesMarked")) {
          reject(missingRef ? "Eolent.Validation.UnknownValue" : clash ? "Eolent.Validation.Duplicate" : ruled ? RULE : "Eolent.Validation.Required");
          if (fault === "ldStopsAtFirst") stopped = true;
          continue;
        }
        if (ruled && fault !== "ldNoMark") report.marked.push({ entity, legacyId: legacy, id: known?.id ?? id, field: "amount", code: RULE });
        const hash = JSON.stringify(values);
        const current = known && store.get(known.id);
        const save = (rowId, version) => {
          store.set(rowId, { id: rowId, tenantId: owner, ...values, version });
          map.set(prefix + legacy, { id: rowId, hash, version });
          loaded++;
          if (fault === "ldEntryPerRecord") record({ tenantId, actor: { type: "system" }, kind: "create", resource: { type: entity, id: rowId }, traceId });
        };
        if (known && (!current || current.deleted) && fault !== "ldRecreatesDeleted") {
          c.deleted++;
          report.listed.push({ entity, legacyId: legacy, code: "deleted" });
        } else if (!known || !current || current.deleted) {
          c.created++;
          if (writes) save(known?.id ?? id, 1);
        } else if (current.version !== known.version && fault !== "ldOverwritesPerson") {
          c.kept++;
          report.listed.push({ entity, legacyId: legacy, code: "kept" });
          if (hash !== known.hash && fault !== "ldNoConflict") report.conflicts.push({ entity, legacyId: legacy, accepted: use(accepted.find((a) => a.entity === entity && a.legacyId === legacy && !a.code)) });
        } else if ((hash !== known.hash && fault !== "ldNeverUpdates") || fault === "ldRewrites" || current.version !== known.version) {
          c.updated++;
          if (writes) save(known.id, current.version + 1);
        } else c.unchanged++;
      }
      for (const [k, m] of map) {
        const legacy = k.slice(prefix.length);
        if (!k.startsWith(`${prefix}${mapping.source}:${entry.from}:`) || seen.has(legacy)) continue;
        report.listed.push({ entity, legacyId: legacy, code: "gone" });
        // The stub reads no `where`, so every gone row is absent and `goneLeftOut` stays 0: the suite does
        // not check the left-out case, which each implementation tests itself.
        if (store.get(m.id) && !store.get(m.id).deleted) c.goneAbsent++;
        if (writes && (options.deleteGone || fault === "ldAlwaysDeletesGone") && store.get(m.id)) store.get(m.id).deleted = true;
      }
      if (writes && loaded && fault !== "ldNoEntry") record({ tenantId, actor: { type: "system", "x-component": "load" }, kind: "action", action: "load", resource: { type: entity }, count: loaded, traceId });
    }

    for (const check of mapping.checks ?? []) {
      const rows = tables[check.table];
      const source = rows.reduce((s, r) => s + cents(r[check.columns[0]]), 0);
      const target = rows.reduce((s, r) => {
        const m = map.get(`${tenantId} ${check.target.entity} ${legacyId(mapping.source, check.table, [String(r.id)])}`);
        return s + (m ? cents(stores[check.target.entity].get(m.id)?.[check.target.field] ?? 0) : 0);
      }, 0);
      const difference = ((target - source) / 100).toFixed(2);
      const same = (text) => (fault === "ldDifferenceAsText" ? text === difference : decimal(text) === decimal(difference));
      const line = target !== source && use(accepted.find((a) => a.check === check.id && a.group === undefined && same(a.difference)));
      const ok = target === source || line || (fault === "ldTolerance" && Math.abs(target - source) <= 1);
      report.sums.push({ check: check.id, source: (source / 100).toFixed(2), target: (target / 100).toFixed(2), difference, accepted: ok && target !== source });
      if (!ok) report.verdict = "failed";
    }
    const acceptsRow = (a, r) => a.entity === r.entity && a.legacyId === r.legacyId && (a.code === r.code || fault === "ldAcceptsAnyCode");
    // Every rejected row is judged, so that each line that accepts one is used.
    const refused = report.rejected.filter((r) => !use(accepted.find((a) => acceptsRow(a, r))));
    if (report.conflicts.some((c) => !c.accepted) || refused.length > 0) report.verdict = "failed";
    if (fault !== "ldHidesUnused") {
      for (const a of accepted.filter((x) => !used.has(x))) report.listed.push({ entity: a.entity ?? a.check, legacyId: a.legacyId ?? a.group ?? "", code: "unused-acceptance" });
    }
    return report;
  }

  return createServer((req, res) => {
    const url = new URL(req.url, "http://stub");
    const traceId = /^00-([0-9a-f]{32})-/.exec(req.headers.traceparent ?? "")?.[1] ?? randomBytes(16).toString("hex");
    const problem = (status, code) => {
      res.writeHead(status, { "content-type": "application/problem+json", "cache-control": "no-store" });
      res.end(JSON.stringify({ type: `urn:eolent:error:${code}`, title: code, status, code, traceId }));
    };
    const json = (status, body, headers = {}) => {
      res.writeHead(status, { "content-type": "application/json", ...headers });
      res.end(body === undefined ? undefined : JSON.stringify(body));
    };
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      const p = TOKENS[/^Bearer (.+)$/.exec(req.headers.authorization ?? "")?.[1]];
      if (!p) return problem(401, "Eolent.Unauthenticated");
      const body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString("utf8")) : undefined;
      const path = url.pathname;
      const view = ({ tenantId, version, deleted, ...x }) => x;
      const mine = (x) => x && !x.deleted && (x.tenantId === p.tenant || x.tenantId === undefined);
      const list = (rows) => {
        const limit = Number(url.searchParams.get("limit") ?? 50);
        const from = Number(url.searchParams.get("cursor") ?? 0);
        return json(200, { items: rows.slice(from, from + limit), ...(from + limit < rows.length ? { nextCursor: String(from + limit) } : {}) });
      };
      if (path === "/conformance/load" && req.method === "POST" && fault !== "ldNoLoading") {
        const report = load(body, p.tenant, traceId);
        return report ? json(200, report) : problem(400, "Eolent.Validation");
      }
      if (path === "/api/v1/audit-logs") {
        const want = (name) => url.searchParams.get(`filter[${name}]`);
        return list(audit.filter((e) => e.tenantId === p.tenant && (!want("resource.id") || e.resource?.id === want("resource.id")) && (!want("traceId") || e.traceId === want("traceId"))));
      }
      const [, entity, id] = /^\/api\/v1\/(partners|contracts)(?:\/([^/]+))?$/.exec(path) ?? [];
      if (!entity) return problem(404, "Eolent.NotFound");
      const store = stores[entity === "partners" ? "Contracts.Partner" : "Contracts.Contract"];
      if (!id && req.method === "GET") return list([...store.values()].filter(mine).map(view));
      if (!id && req.method === "POST") return Number(body.amount) < 0 ? problem(422, RULE) : json(201, { id: randomUUID() });
      const row = store.get(id);
      if (!mine(row)) return problem(404, "Eolent.NotFound");
      if (req.method === "GET") return json(200, view(row), { etag: `"${row.version}"` });
      if (req.headers["if-match"] !== `"${row.version}"`) return problem(412, "Eolent.PreconditionFailed");
      if (req.method === "DELETE") {
        row.deleted = true;
        return json(204);
      }
      Object.assign(row, body, { version: row.version + 1 });
      return json(200, view(row), { etag: `"${row.version}"` });
    });
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const arg = (name) => process.argv[process.argv.indexOf(name) + 1];
  const port = process.argv.includes("--port") ? Number(arg("--port")) : 8084;
  createLoadStub({ fault: process.argv.includes("--fault") ? arg("--fault") : undefined }).listen(port, "127.0.0.1", () => console.log(`load stub on ${port}`));
}
