// A stub of a deployment that supports the many rows contract (spec/many-rows.md), used only to prove the runner's
// category "bulk". It is a separate server, like the lines stub.
//
//   node conformance/stub/bulk.mjs [--port 8087] [--fault <name>]
//
// Two tenants. /api/v1/orders (soft delete), /api/v1/quotes (no soft delete) and /api/v1/visits (own records:
// ownerUserId), all with bulk. A record with state "locked" is refused by a rule. "title" is required, "code" is
// unique and so is not listed for change-many.
//
// Faults (each breaks one rule; selftest-expectations.json says which tests must fail):
//   bkPartial, bkStopsAtFirst, bkRowFromZero, bkNoId, bkNoField, bkVersionIgnored, bkDeleteKeepsVersion, bkRuleSkipped,
//   bkOtherTenant, bkDeletedChanged, bkSameNotCounted, bkOmittedCleared, bkUnlistedAccepted, bkDuplicateAccepted,
//   bkNoLimit, bkNoOwnPermission, bkNoSinglePermission, bkRestoreNoPermission, bkNoRecordEntries, bkOtherOperation,
//   bkNoActionEntry, bkNoCount, bkRefusedLogged, bkIdempotencyIgnored, bkRemovedHasVersion, bkForbiddenShown,
//   bkOwnOpen

import { createServer } from "node:http";
import { randomUUID, randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";

export const BK_TENANT_A = "6b1f0f7e-3b0e-4b8c-8f6f-1a2d6f7c9e10";
export const BK_TENANT_B = "9c2d1a3e-4f5b-4a6c-8d7e-0f1a2b3c4d5e";
export const BK_LIMIT = 200;

const KINDS = {
  orders: { type: "Sales.Order", perm: "Sales.Orders", op: "salesOrders", softDelete: true },
  quotes: { type: "Sales.Quote", perm: "Sales.Quotes", op: "salesQuotes" },
  visits: { type: "Sales.Visit", perm: "Sales.Visits", op: "salesVisits", softDelete: true, owned: true }
};
const LISTED = ["title", "state", "note"];

const id = (n) => `00000000-0000-4000-8000-0000000000${String(n).padStart(2, "0")}`;
const every = (verbs) => Object.values(KINDS).flatMap((k) => verbs.map((v) => `${k.perm}.${v}`));
const write = every(["Read", "Create", "Update", "Delete", "Restore", "DeleteMany", "ChangeMany"]);
const all = [...write, "Sales.Visits.ReadAll", "Sales.Visits.WriteAll", "Audit.AuditLogs.Read"];
const without = (verbs) => all.filter((p) => !verbs.some((v) => p.endsWith(`.${v}`)));
export const BK_TOKENS = {
  "token-bk-admin": { id: id(1), tenant: BK_TENANT_A, permissions: all },
  "token-bk-nomany": { id: id(2), tenant: BK_TENANT_A, permissions: without(["DeleteMany", "ChangeMany"]) },
  "token-bk-nosingle": { id: id(3), tenant: BK_TENANT_A, permissions: without(["Delete", "Update"]) },
  "token-bk-norestore": { id: id(4), tenant: BK_TENANT_A, permissions: without(["Restore"]) },
  "token-bk-owner": { id: id(5), tenant: BK_TENANT_A, permissions: write },
  "token-bk-other": { id: id(6), tenant: BK_TENANT_A, permissions: write },
  "token-bk-auditor": { id: id(7), tenant: BK_TENANT_A, permissions: [...write, "Sales.Visits.ReadAll"] },
  "token-bk-b": { id: id(8), tenant: BK_TENANT_B, permissions: all }
};

export function createBulkStub({ fault, auditDelayMs = 50 } = {}) {
  let records = []; // { id, kind, tenantId, ownerUserId, version, isDeleted, data }
  const log = [];
  const answers = new Map(); // Idempotency-Key -> { sent, body }

  const record = (p, traceId, operation, entry) => {
    const e = { id: randomUUID(), occurredAt: new Date().toISOString(), tenantId: p.tenant, actor: { type: "user", id: p.id }, outcome: "succeeded", operation, traceId, ...entry };
    setTimeout(() => log.push(e), auditDelayMs);
  };
  // What the server sets itself: updatedAt moves on every write, and so does a property the fixtures name (serverProperties).
  let writes = 0;
  const stamp = () => new Date(Date.UTC(2026, 0, 1) + ++writes * 1000).toISOString();
  const show = (r) => ({ id: r.id, ...r.data, version: String(r.version), updatedAt: r.updatedAt, revision: r.version, ...(KINDS[r.kind].owned ? { ownerUserId: r.ownerUserId } : {}) });

  // Returns { done: the records as they will be, errors }. Nothing is written here.
  function run(p, kind, action, body) {
    const k = KINDS[kind];
    const can = (permission) => p.permissions.includes(permission);
    const done = [];
    const errors = [];
    for (const [index, item] of body.items.entries()) {
      const row = fault === "bkRowFromZero" ? index : index + 1;
      const fail = (code, field) => errors.push({ row, ...(fault === "bkNoId" ? {} : { id: item.id }), code, ...(field && fault !== "bkNoField" ? { field } : {}) });
      const r = records.find((x) => x.kind === kind && x.id === item.id && (x.tenantId === p.tenant || fault === "bkOtherTenant"));
      const mine = r && (!k.owned || r.ownerUserId === p.id);
      const sees = r && (mine || can(`${k.perm}.ReadAll`));
      const writes = r && (mine || (can(`${k.perm}.WriteAll`) && sees) || fault === "bkOwnOpen");
      if (r && sees && !writes && fault === "bkForbiddenShown") {
        fail("Eolent.Forbidden");
        continue;
      }
      const wrongState = r && (action === "restore-many" ? !r.isDeleted : r.isDeleted && !(action === "change-many" && fault === "bkDeletedChanged"));
      if (!r || !writes || wrongState) {
        fail("Eolent.NotFound");
        continue;
      }
      if (String(r.version) !== item.version && fault !== "bkVersionIgnored") {
        fail("Eolent.PreconditionFailed");
        continue;
      }
      if (r.data.state === "locked" && action !== "restore-many" && fault !== "bkRuleSkipped") {
        fail(`${k.type}.Locked`);
        continue;
      }
      const next = { ...r, data: { ...r.data } };
      if (action === "change-many") {
        if (fault === "bkOmittedCleared") for (const name of LISTED) if (name !== "title" && !(name in body.set)) delete next.data[name];
        let refused = false;
        for (const [name, value] of Object.entries(body.set)) {
          if (value === null && name === "title") {
            fail("Eolent.Validation.Required", name);
            refused = true;
          } else if (value === null) delete next.data[name];
          else next.data[name] = value;
        }
        if (refused) continue;
        next.version++;
      } else {
        next.isDeleted = action === "delete-many";
        if (!(fault === "bkDeleteKeepsVersion" && k.softDelete)) next.version++;
        next.isGone = action === "delete-many" && !k.softDelete;
      }
      next.updatedAt = stamp();
      next.same = JSON.stringify(next.data) === JSON.stringify(r.data);
      done.push(next);
    }
    return { done, errors };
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
      res.end(body === undefined ? undefined : JSON.stringify(body));
    };
    const notFound = () => problem(404, "Eolent.NotFound", "Not found");
    const forbidden = () => problem(403, "Eolent.Forbidden", "Forbidden");
    const invalid = (errors) => problem(400, "Eolent.Validation", "The request is not valid", { errors });

    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      const p = BK_TOKENS[/^Bearer (.+)$/.exec(req.headers.authorization ?? "")?.[1]];
      if (!p) return problem(401, "Eolent.Unauthenticated", "Authentication required");
      const can = (permission) => p.permissions.includes(permission);
      const text = Buffer.concat(chunks).toString("utf8");
      const body = text ? JSON.parse(text) : undefined;
      const [segment, second, third] = url.pathname.split("/").slice(3); // after /api/v1

      if (url.pathname === "/api/v1/me/access") return json(200, { userId: p.id });
      if (segment === "audit-logs") {
        if (!can("Audit.AuditLogs.Read")) return forbidden();
        const trace = url.searchParams.get("filter[traceId]");
        return json(200, { items: log.filter((e) => e.tenantId === p.tenant && (!trace || e.traceId === trace)), nextCursor: null });
      }
      const k = KINDS[segment];
      if (!k) return notFound();
      const kind = segment;

      if (second === "actions" && req.method === "POST") {
        const action = third;
        if (!["delete-many", "change-many", "restore-many"].includes(action) || (action === "restore-many" && !k.softDelete)) return notFound();
        const single = { "delete-many": "Delete", "change-many": "Update", "restore-many": "Restore" }[action];
        const many = action === "change-many" ? "ChangeMany" : "DeleteMany";
        const singleSkipped = fault === "bkNoSinglePermission" && action !== "restore-many";
        const restoreSkipped = fault === "bkRestoreNoPermission" && action === "restore-many";
        if (!singleSkipped && !restoreSkipped && !can(`${k.perm}.${single}`)) return forbidden();
        if (fault !== "bkNoOwnPermission" && !can(`${k.perm}.${many}`)) return forbidden();

        const items = body?.items;
        if (!Array.isArray(items) || !items.length) return invalid([{ code: "Eolent.Validation.Required", pointer: "/items" }]);
        if (items.length > BK_LIMIT && fault !== "bkNoLimit") return invalid([{ code: "Eolent.Validation.OutOfRange", pointer: "/items" }]);
        const shape = items.flatMap((x, i) => ["id", "version"].filter((n) => !x?.[n]).map((n) => ({ code: "Eolent.Validation.Required", pointer: `/items/${i}/${n}` })));
        if (shape.length) return invalid(shape);
        const twice = items.flatMap((x, i) => (items.filter((y) => y.id === x.id).length > 1 ? [{ code: "Eolent.Validation.Duplicate", pointer: `/items/${i}/id` }] : []));
        if (twice.length && fault !== "bkDuplicateAccepted") return invalid(twice);
        if (action === "change-many") {
          if (!body.set || !Object.keys(body.set).length) return invalid([{ code: "Eolent.Validation.Required", pointer: "/set" }]);
          const unlisted = Object.keys(body.set).filter((n) => !LISTED.includes(n));
          if (unlisted.length && fault !== "bkUnlistedAccepted") return invalid(unlisted.map((n) => ({ code: "Eolent.Validation.UnknownValue", pointer: `/set/${n}` })));
        }

        const key = req.headers["idempotency-key"] && fault !== "bkIdempotencyIgnored" ? `${p.id} ${req.headers["idempotency-key"]}` : undefined;
        if (key && answers.has(key)) return answers.get(key).sent === text ? json(200, answers.get(key).body) : problem(422, "Eolent.IdempotencyKeyReused", "The key was used for another request");

        const operation = `${k.op}${action.split("-").map((w) => w[0].toUpperCase() + w.slice(1)).join("")}`;
        const { done, errors } = run(p, kind, action, body);
        const answer = { changed: 0, items: [], errors: fault === "bkStopsAtFirst" ? errors.slice(0, 1) : errors };
        if (!errors.length || fault === "bkPartial") {
          for (const next of done) {
            const { same, ...saved } = next;
            records = records.map((r) => (r.id === saved.id ? saved : r)).filter((r) => !r.isGone);
          }
        }
        if (!errors.length || fault === "bkRefusedLogged") {
          const verb = { "delete-many": "delete", "change-many": "update", "restore-many": "restore" }[action];
          const perRecord = fault === "bkOtherOperation" ? `${k.op}${verb[0].toUpperCase()}${verb.slice(1)}` : operation;
          if (fault !== "bkNoRecordEntries") for (const next of done) record(p, traceId, perRecord, { kind: verb, resource: { type: k.type, id: next.id } });
          if (fault !== "bkNoActionEntry") record(p, traceId, operation, { kind: "action", action, resource: { type: k.type }, ...(fault === "bkNoCount" ? {} : { count: done.length }) });
        }
        if (!errors.length) {
          answer.changed = fault === "bkSameNotCounted" && action === "change-many" ? done.filter((r) => !r.same).length : done.length;
          answer.items = done.map((r) => ({ id: r.id, ...(r.isGone && fault !== "bkRemovedHasVersion" ? {} : { version: String(r.version) }) }));
        }
        if (key) answers.set(key, { sent: text, body: answer });
        return json(200, answer);
      }

      const mayRead = (r) => !k.owned || r.ownerUserId === p.id || can(`${k.perm}.ReadAll`);
      const found = records.find((r) => r.kind === kind && r.id === second && r.tenantId === p.tenant && mayRead(r));
      if (second === undefined && req.method === "POST") {
        if (!can(`${k.perm}.Create`)) return forbidden();
        const r = { id: randomUUID(), kind, tenantId: p.tenant, ownerUserId: p.id, version: 1, updatedAt: stamp(), data: body };
        records.push(r);
        return json(201, show(r));
      }
      const verb = { GET: "Read", PATCH: "Update", DELETE: "Delete" }[req.method];
      if (url.pathname.endsWith("/actions/restore") && req.method === "POST") {
        if (!can(`${k.perm}.Restore`)) return forbidden();
        if (!found?.isDeleted) return notFound();
        found.isDeleted = false;
        if (fault !== "bkDeleteKeepsVersion") found.version++;
        return json(200, show(found));
      }
      if (!verb || third !== undefined) return notFound();
      if (!can(`${k.perm}.${verb}`)) return forbidden();
      if (!found || found.isDeleted) return notFound();
      if (verb === "Read") return json(200, show(found));
      if (req.headers["if-match"] !== `"${found.version}"`) return problem(412, "Eolent.PreconditionFailed", "The record was changed");
      if (verb === "Update") {
        Object.assign(found.data, body);
        found.updatedAt = stamp();
        found.version++;
        return json(200, show(found));
      }
      found.isDeleted = true;
      if (fault !== "bkDeleteKeepsVersion") found.version++;
      if (!k.softDelete) records = records.filter((r) => r !== found);
      return json(204);
    });
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const arg = (name, fallback) => {
    const i = process.argv.indexOf(`--${name}`);
    return i > 0 ? process.argv[i + 1] : fallback;
  };
  const port = Number(arg("port", 8087));
  createBulkStub({ fault: arg("fault") }).listen(port, "127.0.0.1", () => console.log(`bulk stub on http://127.0.0.1:${port}`));
}
