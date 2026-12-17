// A stub of a deployment that supports the record access contract (spec/record-access.md), used only to prove the
// runner's category "own records". It is a separate server, not part of conformance/stub/server.mjs: the category needs
// its own principals and collections.
//
//   node conformance/stub/record-access.mjs [--port 8081] [--fault <name>]
//
// It has one tenant. Collections: /api/v1/tickets (rule person) and /api/v1/registers (rule department, with files and
// a unique number), departments and membership, /api/v1/me/departments and an audit log.
//
// Faults (each breaks one rule; selftest-expectations.json says which tests must fail):
//   raListLeaks, raDetailForbidden, raTotalLeaks, raWriteWithoutWriteAll, raAnyDepartment, raGiveAwayAllowed,
//   raFilesLeak, raAuditLeak, raUniqueNamesRecord, raInactiveAccepted, raMemberNotIdempotent, raMyDepartmentsAll,
//   raOwnerFromBody, raChangeOfInvisible

import { createServer } from "node:http";
import { randomUUID, randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";

export const RA_TENANT = "6b1f0f7e-3b0e-4b8c-8f6f-1a2d6f7c9e10";

const id = (n) => `00000000-0000-4000-8000-0000000000${String(n).padStart(2, "0")}`;
export const RA_USERS = { admin: id(1), member1: id(2), member2: id(3), outsider: id(4), reader: id(5), auditor: id(6) };

const base = ["Tickets.Tickets.Create", "Tickets.Tickets.Read", "Tickets.Tickets.Update", "Tickets.Tickets.Delete", "Registers.Registers.Create", "Registers.Registers.Read", "Registers.Registers.Update", "Registers.Registers.Delete"];
const lifting = ["Tickets.Tickets.ReadAll", "Tickets.Tickets.WriteAll", "Registers.Registers.ReadAll", "Registers.Registers.WriteAll"];
export const RA_TOKENS = {
  "token-ra-admin": { id: RA_USERS.admin, permissions: [...base, ...lifting, "Identity.Departments.Read", "Identity.Departments.Create", "Identity.Departments.Update", "Audit.AuditLogs.Read"] },
  "token-ra-member1": { id: RA_USERS.member1, permissions: base },
  "token-ra-member2": { id: RA_USERS.member2, permissions: base },
  "token-ra-outsider": { id: RA_USERS.outsider, permissions: base },
  // Reads everything but writes only what is theirs: ReadAll without WriteAll.
  "token-ra-reader": { id: RA_USERS.reader, permissions: [...base, "Tickets.Tickets.ReadAll", "Registers.Registers.ReadAll"] },
  // Reads the audit log and belongs to no department.
  "token-ra-auditor": { id: RA_USERS.auditor, permissions: ["Audit.AuditLogs.Read", "Registers.Registers.Create"] }
};

const COLLECTIONS = {
  tickets: { rule: "person", type: "Tickets.Ticket", prefix: "Tickets.Tickets", base: "/api/v1/tickets" },
  registers: { rule: "department", type: "Registers.Register", prefix: "Registers.Registers", base: "/api/v1/registers" }
};

export function createRecordAccessStub({ fault, auditDelayMs = 100 } = {}) {
  const departments = new Map(); // id -> { id, name, isActive, version }
  const members = new Map(); // departmentId -> Set(userId)
  const records = { tickets: [], registers: [] };
  const files = new Map(); // recordId -> [] (the stub only lists)
  const audit = [];

  const memberOf = (userId, departmentId) => members.get(departmentId)?.has(userId) === true;
  const departmentsOf = (userId) => [...departments.values()].filter((d) => memberOf(userId, d.id));
  const holds = (p, name) => p.permissions.includes(name);

  function record(entry) {
    const e = { id: randomUUID(), occurredAt: new Date().toISOString(), tenantId: RA_TENANT, ...entry };
    setTimeout(() => audit.push(e), auditDelayMs);
  }

  const visible = (p, c, r) => {
    if (holds(p, `${c.prefix}.ReadAll`)) return true;
    if (c.rule === "person") return r.ownerUserId === p.id;
    return r.departmentId !== null && memberOf(p.id, r.departmentId);
  };
  const show = (c, r) => ({ id: r.id, title: r.title, ...(r.number === undefined ? {} : { number: r.number }), ...(c.rule === "person" ? { ownerUserId: r.ownerUserId } : { departmentId: r.departmentId }), version: String(r.version) });

  return createServer((req, res) => {
    const url = new URL(req.url, "http://stub");
    const traceId = randomBytes(16).toString("hex");
    const problem = (status, code, title, extra = {}) => {
      res.writeHead(status, { "content-type": "application/problem+json", "cache-control": "no-store", ...(status === 401 ? { "www-authenticate": "Bearer" } : {}) });
      res.end(JSON.stringify({ type: `urn:eolent:error:${code}`, title, status, code, traceId, ...extra }));
    };
    const json = (status, body, headers = {}) => {
      res.writeHead(status, { "content-type": "application/json", ...headers });
      res.end(JSON.stringify(body));
    };
    const notFound = () => problem(404, "Eolent.NotFound", "Not found");
    const forbidden = () => problem(403, "Eolent.Forbidden", "Forbidden");
    const validation = (errors) => problem(400, "Eolent.Validation", "The request is not valid", { errors });

    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      const path = url.pathname;
      const token = /^Bearer (.+)$/.exec(req.headers.authorization ?? "")?.[1];
      const p = RA_TOKENS[token];
      if (!p) return problem(401, "Eolent.Unauthenticated", "Authentication required");
      let body;
      if (chunks.length > 0) {
        try {
          body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
        } catch {
          return problem(400, "Eolent.Validation", "The request is not valid", { errors: [{ code: "Eolent.Validation.Malformed", detail: "The body is not JSON." }] });
        }
      }
      const need = (permission) => holds(p, permission);
      const etagOf = (version) => `"${version}"`;
      const checkMatch = (version) => {
        const given = req.headers["if-match"];
        if (given === undefined) return problem(428, "Eolent.PreconditionRequired", "Precondition required"), false;
        if (given !== etagOf(version)) return problem(412, "Eolent.PreconditionFailed", "Precondition failed"), false;
        return true;
      };
      const page = (items, extra = {}) => json(200, { items, nextCursor: null, ...extra });

      // Departments ---------------------------------------------------------------------------------------------
      if (path === "/api/v1/me/departments" && req.method === "GET") {
        const mine = departmentsOf(p.id).filter((d) => d.isActive || fault === "raMyDepartmentsAll");
        return page(mine.map((d) => ({ id: d.id, name: d.name })));
      }
      if (path === "/api/v1/departments") {
        if (req.method === "GET") return need("Identity.Departments.Read") ? page([...departments.values()].map((d) => ({ ...d, version: String(d.version) }))) : forbidden();
        if (req.method === "POST") {
          if (!need("Identity.Departments.Create")) return forbidden();
          if (typeof body?.name !== "string" || body.name.trim() === "") return validation([{ code: "Eolent.Validation.Required", pointer: "/name" }]);
          if ([...departments.values()].some((d) => d.name.toLowerCase() === body.name.toLowerCase())) return problem(409, "Identity.Departments.NameTaken", "The name is taken");
          const d = { id: randomUUID(), name: body.name, isActive: true, version: 1 };
          departments.set(d.id, d);
          members.set(d.id, new Set());
          record({ actor: { type: "user", id: p.id }, kind: "create", outcome: "succeeded", resource: { type: "Identity.Department", id: d.id }, traceId });
          return json(201, { ...d, version: String(d.version) }, { location: `/api/v1/departments/${d.id}`, etag: etagOf(d.version) });
        }
        return problem(405, "Eolent.MethodNotAllowed", "Method not allowed");
      }
      const dep = /^\/api\/v1\/departments\/([^/]+)(?:\/members(?:\/([^/]+))?)?$/.exec(path);
      if (dep) {
        const d = departments.get(dep[1]);
        const isMembers = path.includes("/members");
        const write = req.method === "PUT" || req.method === "DELETE" || req.method === "PATCH";
        if (!need(write ? "Identity.Departments.Update" : "Identity.Departments.Read")) return forbidden();
        if (!d) return notFound();
        if (!isMembers) {
          if (req.method === "GET") return json(200, { ...d, version: String(d.version) }, { etag: etagOf(d.version) });
          if (req.method === "PATCH") {
            if (!checkMatch(d.version)) return;
            if (typeof body?.isActive === "boolean") d.isActive = body.isActive;
            if (typeof body?.name === "string") d.name = body.name;
            d.version++;
            record({ actor: { type: "user", id: p.id }, kind: "update", outcome: "succeeded", resource: { type: "Identity.Department", id: d.id }, traceId });
            return json(200, { ...d, version: String(d.version) }, { etag: etagOf(d.version) });
          }
          return problem(405, "Eolent.MethodNotAllowed", "Method not allowed");
        }
        if (dep[2] === undefined) {
          if (req.method !== "GET") return problem(405, "Eolent.MethodNotAllowed", "Method not allowed");
          return page([...members.get(d.id)].map((userId) => ({ id: userId })));
        }
        const userId = dep[2];
        if (!Object.values(RA_USERS).includes(userId)) return notFound();
        const set = members.get(d.id);
        if (req.method === "PUT") {
          if (set.has(userId) && fault === "raMemberNotIdempotent") return problem(409, "Identity.Departments.AlreadyMember", "Already a member");
          set.add(userId);
          record({ actor: { type: "user", id: p.id }, kind: "update", outcome: "succeeded", resource: { type: "Identity.Department", id: d.id }, traceId });
          return res.writeHead(204).end();
        }
        if (req.method === "DELETE") {
          set.delete(userId);
          record({ actor: { type: "user", id: p.id }, kind: "update", outcome: "succeeded", resource: { type: "Identity.Department", id: d.id }, traceId });
          return res.writeHead(204).end();
        }
        return problem(405, "Eolent.MethodNotAllowed", "Method not allowed");
      }

      // Audit log -------------------------------------------------------------------------------------------------
      const hidden = (e) => {
        const c = Object.values(COLLECTIONS).find((x) => x.type === e.resource?.type);
        return c !== undefined && !holds(p, `${c.prefix}.ReadAll`) && fault !== "raAuditLeak";
      };
      if (path === "/api/v1/audit-logs" && req.method === "GET") {
        if (!need("Audit.AuditLogs.Read")) return forbidden();
        const byId = url.searchParams.get("filter[resource.id]");
        const byType = url.searchParams.get("filter[resource.type]");
        const items = audit.filter((e) => !hidden(e) && (byId === null || e.resource.id === byId) && (byType === null || e.resource.type === byType));
        return page(items);
      }
      const auditItem = /^\/api\/v1\/audit-logs\/([^/]+)$/.exec(path);
      if (auditItem && req.method === "GET") {
        if (!need("Audit.AuditLogs.Read")) return forbidden();
        const e = audit.find((x) => x.id === auditItem[1]);
        return e && !hidden(e) ? json(200, e) : notFound();
      }

      // The owned collections ---------------------------------------------------------------------------------------
      const m = /^\/api\/v1\/(tickets|registers)(?:\/([^/]+)(\/files)?)?$/.exec(path);
      if (!m) return notFound();
      const name = m[1];
      const c = COLLECTIONS[name];
      const list = records[name];
      const permission = (verb) => `${c.prefix}.${verb}`;
      if (m[2] === undefined) {
        if (req.method === "GET") {
          if (!need(permission("Read"))) return forbidden();
          const mine = list.filter((r) => fault === "raListLeaks" || visible(p, c, r));
          const total = fault === "raTotalLeaks" ? list.length : mine.length;
          return page(mine.map((r) => show(c, r)), url.searchParams.get("includeTotal") === "true" ? { totalCount: total } : {});
        }
        if (req.method === "POST") {
          if (!need(permission("Create"))) return forbidden();
          if (typeof body?.title !== "string" || body.title === "") return validation([{ code: "Eolent.Validation.Required", pointer: "/title" }]);
          const r = { id: randomUUID(), title: body.title, version: 1, ownerUserId: null, departmentId: null };
          if (c.rule === "person") {
            r.ownerUserId = fault === "raOwnerFromBody" && typeof body.ownerUserId === "string" ? body.ownerUserId : p.id;
          } else {
            const mine = departmentsOf(p.id).filter((d) => d.isActive || fault === "raInactiveAccepted");
            let wanted = body.departmentId;
            if (wanted === undefined || wanted === null) {
              if (mine.length === 1) wanted = mine[0].id;
              else return validation([{ code: "Eolent.Validation.Required", pointer: "/departmentId" }]);
            }
            const target = departments.get(wanted);
            const may = target !== undefined && (target.isActive || fault === "raInactiveAccepted") && (holds(p, permission("WriteAll")) || memberOf(p.id, wanted) || fault === "raAnyDepartment");
            if (!may) return validation([{ code: "Eolent.Validation.UnknownValue", pointer: "/departmentId" }]);
            r.departmentId = wanted;
          }
          if (name === "registers" && typeof body.number === "string") {
            const clash = list.find((x) => x.number === body.number);
            if (clash) return problem(409, "Registers.Registers.NumberTaken", "The number is taken", fault === "raUniqueNamesRecord" ? { detail: `The number is used by the register ${clash.id}` } : {});
            r.number = body.number;
          }
          list.push(r);
          record({ actor: { type: "user", id: p.id }, kind: "create", outcome: "succeeded", resource: { type: c.type, id: r.id }, traceId });
          return json(201, show(c, r), { location: `${c.base}/${r.id}`, etag: etagOf(r.version) });
        }
        return problem(405, "Eolent.MethodNotAllowed", "Method not allowed");
      }
      const r = list.find((x) => x.id === m[2]);
      const see = r !== undefined && (visible(p, c, r) || (fault === "raChangeOfInvisible" && req.method !== "GET"));
      if (m[3] !== undefined) {
        if (!need(permission("Read"))) return forbidden();
        if (name !== "registers") return notFound();
        if (!r || (!visible(p, c, r) && fault !== "raFilesLeak")) return notFound();
        return req.method === "GET" ? page(files.get(r.id) ?? []) : problem(405, "Eolent.MethodNotAllowed", "Method not allowed");
      }
      const verb = req.method === "GET" ? "Read" : req.method === "PATCH" ? "Update" : req.method === "DELETE" ? "Delete" : undefined;
      if (verb === undefined) return problem(405, "Eolent.MethodNotAllowed", "Method not allowed");
      if (!need(permission(verb))) return forbidden();
      if (!see) return fault === "raDetailForbidden" && r !== undefined ? forbidden() : notFound();
      if (req.method === "GET") return json(200, show(c, r), { etag: etagOf(r.version) });
      // A record that the caller sees only because of ReadAll is changed only with WriteAll.
      const theirs = c.rule === "person" ? r.ownerUserId === p.id : r.departmentId !== null && memberOf(p.id, r.departmentId);
      if (!theirs && !holds(p, permission("WriteAll")) && fault !== "raWriteWithoutWriteAll" && fault !== "raChangeOfInvisible") return forbidden();
      if (!checkMatch(r.version)) return;
      if (req.method === "DELETE") {
        list.splice(list.indexOf(r), 1);
        record({ actor: { type: "user", id: p.id }, kind: "delete", outcome: "succeeded", resource: { type: c.type, id: r.id }, traceId });
        return res.writeHead(204).end();
      }
      if (typeof body?.title === "string") r.title = body.title;
      if (c.rule === "department" && body?.departmentId !== undefined) {
        if (!holds(p, permission("WriteAll")) && fault !== "raGiveAwayAllowed") return forbidden();
        if (!departments.get(body.departmentId)?.isActive && fault !== "raInactiveAccepted") return validation([{ code: "Eolent.Validation.UnknownValue", pointer: "/departmentId" }]);
        r.departmentId = body.departmentId;
      }
      r.version++;
      record({ actor: { type: "user", id: p.id }, kind: "update", outcome: "succeeded", resource: { type: c.type, id: r.id }, traceId });
      return json(200, show(c, r), { etag: etagOf(r.version) });
    });
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const arg = (name) => args[args.indexOf(name) + 1];
  const port = Number(args.includes("--port") ? arg("--port") : 8081);
  const server = createRecordAccessStub({ fault: args.includes("--fault") ? arg("--fault") : undefined });
  server.listen(port, "127.0.0.1", () => console.log(`record access stub on http://127.0.0.1:${port}`));
}
