// A stub of a deployment that supports the warnings contract (spec/warnings.md), used only to prove the runner's
// category "warnings". It is a separate server, like the lines stub.
//
//   node conformance/stub/warnings.mjs [--port 8088] [--fault <name>]
//
// Two tenants and /api/v1/deals. Warnings: Sales.Deal.NameExists (another deal has the name; needs
// Sales.Deals.ConfirmNamesake), Sales.Deal.LargeAmount (amount over 1000) and, on delete, Sales.Deal.AlreadyWon.
// An error: Sales.Deal.DiscountTooHigh (over 50).
//
// Faults (each breaks one rule; selftest-expectations.json says which tests must fail):
//   wrNoKey, wrHeaderIgnored, wrAnyKey, wrOneKeyForAll, wrKeyOfCodeOnly, wrKeyWithoutRecord, wrKeyWithoutNamesakes,
//   wrWritesAnyway, wrStopsAtFirst, wrErrorHasKey, wrConfirmedStillListed, wrPermissionIgnored, wrBorrowedKeyPasses,
//   wrDeleteNotConfirmable, wrStaleSkipped, wrNoConfirmedInLog, wrAllCodesInLog, wrIdempotencyWithoutHeader,
//   wrBulkConfirms, wrRowHasKey

import { createServer } from "node:http";
import { randomUUID, randomBytes, createHash } from "node:crypto";
import { fileURLToPath } from "node:url";

const isObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);

export const WR_TENANT_A = "6b1f0f7e-3b0e-4b8c-8f6f-1a2d6f7c9e10";
export const WR_TENANT_B = "9c2d1a3e-4f5b-4a6c-8d7e-0f1a2b3c4d5e";
const NAMESAKE = "Sales.Deals.ConfirmNamesake";
const CODES = ["Sales.Deal.NameExists", "Sales.Deal.LargeAmount", "Sales.Deal.AlreadyWon"];

const id = (n) => `00000000-0000-4000-8000-0000000000${String(n).padStart(2, "0")}`;
const all = ["Sales.Deals.Read", "Sales.Deals.Create", "Sales.Deals.Update", "Sales.Deals.Delete", "Sales.Deals.DeleteMany", "Sales.Deals.Import", NAMESAKE, "Audit.AuditLogs.Read"];
export const WR_TOKENS = {
  "token-wr-admin": { id: id(1), tenant: WR_TENANT_A, permissions: all },
  "token-wr-noconfirm": { id: id(2), tenant: WR_TENANT_A, permissions: all.filter((p) => p !== NAMESAKE) },
  "token-wr-b": { id: id(3), tenant: WR_TENANT_B, permissions: all }
};

export function createWarningsStub({ fault, auditDelayMs = 50 } = {}) {
  let records = []; // { id, tenantId, version, data }
  const log = [];
  const answers = new Map(); // Idempotency-Key -> { sent, status, body }

  const show = (r) => ({ id: r.id, ...r.data, version: String(r.version) });
  const key = (parts) => createHash("sha256").update(JSON.stringify(parts)).digest("hex").slice(0, 24);

  // The findings of the rules for a record as it would be saved (or deleted).
  function judge(p, deal, { existing, deleting }) {
    const found = [];
    const warn = (code, pointer, facts, permission) => {
      const parts = fault === "wrKeyOfCodeOnly" ? [code] : [code, fault === "wrKeyWithoutRecord" ? null : existing?.id, ...facts];
      found.push({ code, ...(pointer ? { pointer } : {}), key: fault === "wrOneKeyForAll" ? "one-key" : key(parts), permission });
    };
    if (deleting) {
      if (deal.state === "won") warn("Sales.Deal.AlreadyWon", undefined, [existing.version]);
      return found;
    }
    const namesakes = records.filter((r) => r.tenantId === p.tenant && r.id !== existing?.id && r.data.name === deal.name).map((r) => r.id).sort();
    if (namesakes.length && existing?.data.name !== deal.name) warn("Sales.Deal.NameExists", "/name", [deal.name, ...(fault === "wrKeyWithoutNamesakes" ? [] : namesakes)], NAMESAKE);
    if (deal.amount > 1000) warn("Sales.Deal.LargeAmount", "/amount", [deal.amount]);
    if (deal.discount > 50) found.push({ code: "Sales.Deal.DiscountTooHigh", pointer: "/discount" });
    return found;
  }

  // Splits the findings into what refuses the request and what was confirmed.
  function decide(p, found, sent, { bulk } = {}) {
    const refused = [];
    const passed = [];
    for (const f of found) {
      const allowed = !f.permission || p.permissions.includes(f.permission) || fault === "wrPermissionIgnored";
      const counts = f.key && (allowed || fault === "wrBorrowedKeyPasses") && (sent.includes(f.key) || (fault === "wrAnyKey" && sent.length)) && !(bulk && fault !== "wrBulkConfirms");
      if (counts) passed.push(f);
      if (!counts || fault === "wrConfirmedStillListed") {
        const offered = f.key && allowed && !bulk && fault !== "wrNoKey" ? f.key : fault === "wrErrorHasKey" && !f.key ? "error-key" : undefined;
        refused.push({ code: f.code, ...(f.pointer ? { pointer: f.pointer } : {}), ...(offered ? { confirm: offered } : {}), key: f.key });
      }
    }
    return { refused: fault === "wrStopsAtFirst" ? refused.slice(0, 1) : refused, passed };
  }

  return createServer((req, res) => {
    const url = new URL(req.url, "http://stub");
    const traceId = /^00-([0-9a-f]{32})-/.exec(req.headers.traceparent ?? "")?.[1] ?? randomBytes(16).toString("hex");
    let remember;
    const problem = (status, code, title, extra = {}) => {
      res.writeHead(status, { "content-type": "application/problem+json", "cache-control": "no-store" });
      res.end(JSON.stringify({ type: `urn:eolent:error:${code}`, title, status, code, traceId, ...extra }));
    };
    const json = (status, body) => {
      remember?.(status, body);
      res.writeHead(status, { "content-type": "application/json" });
      res.end(body === undefined ? undefined : JSON.stringify(body));
    };
    const notFound = () => problem(404, "Eolent.NotFound", "Not found");
    const forbidden = () => problem(403, "Eolent.Forbidden", "Forbidden");
    const invalid = (errors) => problem(400, "Eolent.Validation", "The request is not valid", { errors: errors.map(({ key: _, ...e }) => e) });

    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      const p = WR_TOKENS[/^Bearer (.+)$/.exec(req.headers.authorization ?? "")?.[1]];
      if (!p) return problem(401, "Eolent.Unauthenticated", "Authentication required");
      const can = (permission) => p.permissions.includes(permission);
      const text = Buffer.concat(chunks).toString("utf8");
      let body;
      try {
        body = text ? JSON.parse(text) : undefined;
      } catch {
        return invalid([{ code: "Eolent.Validation.Malformed" }]);
      }
      const [segment, second, third] = url.pathname.split("/").slice(3); // after /api/v1
      const header = req.headers["eolent-confirm"] ?? "";
      const sent = fault === "wrHeaderIgnored" ? [] : header.split(",").map((s) => s.trim()).filter(Boolean);
      const record = (entry, passed) => {
        let codes = [...new Set(passed.map((f) => f.code))];
        if (fault === "wrAllCodesInLog" && header) codes = CODES;
        if (fault === "wrNoConfirmedInLog") codes = [];
        const e = { id: randomUUID(), occurredAt: new Date().toISOString(), tenantId: p.tenant, actor: { type: "user", id: p.id }, outcome: "succeeded", operation: "salesDeals", traceId, ...entry, ...(codes.length ? { confirmed: codes.map((code) => ({ code })) } : {}) };
        setTimeout(() => log.push(e), auditDelayMs);
      };

      if (url.pathname === "/api/v1/me/access") return json(200, { userId: p.id });
      if (segment === "audit-logs") {
        if (!can("Audit.AuditLogs.Read")) return forbidden();
        const trace = url.searchParams.get("filter[traceId]");
        return json(200, { items: log.filter((e) => e.tenantId === p.tenant && (!trace || e.traceId === trace)), nextCursor: null });
      }
      if (segment !== "deals") return notFound();

      const idem = req.headers["idempotency-key"] && `${p.id} ${req.headers["idempotency-key"]}`;
      if (idem) {
        const request = fault === "wrIdempotencyWithoutHeader" ? text : `${header}\n${text}`;
        const before = answers.get(idem);
        if (before) return before.sent === request ? json(before.status, before.body) : problem(422, "Eolent.IdempotencyKeyReused", "The key was used for another request");
        remember = (status, answer) => answers.set(idem, { sent: request, status, body: answer });
      }

      if (second === "actions" && req.method === "POST") {
        const rowError = (f, row, extra = {}) => ({ row, ...extra, code: f.code, ...(fault === "wrRowHasKey" && f.key ? { confirm: f.key } : {}) });
        if (third === "import") {
          if (!can("Sales.Deals.Import")) return forbidden();
          if (!Array.isArray(body?.rows) || !body.rows.every(isObject)) return invalid([{ code: "Eolent.Validation.Malformed" }]);
          const errors = [];
          const fine = [];
          for (const [i, row] of body.rows.entries()) {
            const { refused, passed } = decide(p, judge(p, row, {}), sent, { bulk: true });
            errors.push(...refused.map((f) => rowError(f, i + 1)));
            if (!refused.length) fine.push({ row, passed });
          }
          if (!errors.length && !body.dryRun) for (const { row } of fine) records.push({ id: randomUUID(), tenantId: p.tenant, version: 1, data: row });
          return json(200, { dryRun: body.dryRun === true, created: errors.length || body.dryRun ? 0 : fine.length, skipped: 0, errors });
        }
        if (third === "delete-many") {
          if (!can("Sales.Deals.DeleteMany")) return forbidden();
          if (!Array.isArray(body?.items) || !body.items.every(isObject)) return invalid([{ code: "Eolent.Validation.Malformed" }]);
          const errors = [];
          const gone = [];
          for (const [i, item] of body.items.entries()) {
            const r = records.find((x) => x.id === item.id && x.tenantId === p.tenant);
            if (!r) {
              errors.push({ row: i + 1, id: item.id, code: "Eolent.NotFound" });
              continue;
            }
            const { refused } = decide(p, judge(p, r.data, { existing: r, deleting: true }), sent, { bulk: true });
            errors.push(...refused.map((f) => rowError(f, i + 1, { id: item.id })));
            if (!refused.length) gone.push(r);
          }
          if (!errors.length) records = records.filter((r) => !gone.includes(r));
          return json(200, { changed: errors.length ? 0 : gone.length, items: errors.length ? [] : gone.map((r) => ({ id: r.id })), errors });
        }
        return notFound();
      }

      if (second === undefined && req.method === "POST") {
        if (!can("Sales.Deals.Create")) return forbidden();
        if (!isObject(body)) return invalid([{ code: "Eolent.Validation.Malformed" }]);
        const { refused, passed } = decide(p, judge(p, body, {}), sent);
        const r = { id: randomUUID(), tenantId: p.tenant, version: 1, data: body };
        if (!refused.length || fault === "wrWritesAnyway") records.push(r);
        if (refused.length) return invalid(refused);
        record({ kind: "create", resource: { type: "Sales.Deal", id: r.id } }, passed);
        return json(201, show(r));
      }

      const found = records.find((r) => r.id === second && r.tenantId === p.tenant);
      const verb = { GET: "Read", PATCH: "Update", DELETE: "Delete" }[req.method];
      if (!verb || third !== undefined) return notFound();
      if (!can(`Sales.Deals.${verb}`)) return forbidden();
      if (!found) return notFound();
      if (verb === "Read") return json(200, show(found));
      if (req.headers["if-match"] !== `"${found.version}"` && !(fault === "wrStaleSkipped" && sent.length)) return problem(412, "Eolent.PreconditionFailed", "The record was changed");
      if (verb === "Update" && !isObject(body)) return invalid([{ code: "Eolent.Validation.Malformed" }]);
      const next = verb === "Update" ? { ...found.data, ...body } : found.data;
      const { refused, passed } = decide(p, judge(p, next, { existing: found, deleting: verb === "Delete" }), verb === "Delete" && fault === "wrDeleteNotConfirmable" ? [] : sent);
      const apply = () => {
        if (verb === "Delete") records = records.filter((r) => r !== found);
        else Object.assign(found, { data: next, version: found.version + 1 });
      };
      if (refused.length) {
        if (fault === "wrWritesAnyway") apply();
        return invalid(refused);
      }
      apply();
      record({ kind: verb.toLowerCase(), resource: { type: "Sales.Deal", id: found.id } }, passed);
      return verb === "Delete" ? json(204) : json(200, show(found));
    });
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const arg = (name, fallback) => {
    const i = process.argv.indexOf(`--${name}`);
    return i > 0 ? process.argv[i + 1] : fallback;
  };
  const port = Number(arg("port", 8088));
  createWarningsStub({ fault: arg("fault") }).listen(port, "127.0.0.1", () => console.log(`warnings stub on http://127.0.0.1:${port}`));
}
