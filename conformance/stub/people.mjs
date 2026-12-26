// A stub of a deployment whose identity module offers the names-only lookup of people, GET /api/v1/user-lookup, with the
// permission Identity.People.Read that the built-in Everyone role holds (spec/permissions.md section 2, the "Picking a
// person" and Everyone bullets; plans people-picker and everyone-role), used only to prove the runner's categories
// "people lookup" and "everyone role" (its part 2). Like the sign-in reset stub it is a separate server: the categories
// need their own principals and users.
//
//   node conformance/stub/people.mjs [--port 8083] [--fault <name>]
//
// Two tenants. Principals: the administrator of tenant A (every permission, computed), an active member of tenant A who
// holds no role, a disabled user of tenant A whose token still verifies, and the administrator of tenant B. Operations:
// the people lookup, users (invite, read, change the display name, disable), the roles of roles.mjs with the Everyone
// role, the permissions list and the access endpoint.
//
// Faults (each breaks one rule; selftest-expectations.json says which tests must fail):
//   lookup, who holds it:  plMemberForbidden (Everyone not applied), plAccessNotListed, plNonFlaggedHeld,
//                          plDisabledAllowed, plGroupContains, plEveryoneSetWrong, plEveryoneListEmpty
//   what an item shows:    plLeaksEmail, plLeaksStatus, plShowAddressName
//   who is returned:       plInvitedListed, plDisabledListed, plOtherTenant
//   matching:              plCaseSensitive, plEmailMatched, plAddressNameMatched, plUnnamedMatched
//   order and paging:      plLimitUnchecked, plDescendingAccepted, plFilterAccepted, plOrderUtf16, plOrderFolded,
//                          plUnnamedFirst, plIdOrderDescending, plCursorRepeats, plCursorIgnored, plTotalAlways,
//                          plTotalNever

import { createServer } from "node:http";
import { randomUUID, randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";
import { createRoles, rolesRoute, rolesAllowed, EVERYONE_ID } from "./roles.mjs";

export const PL_TENANT_A = "6b1f0f7e-3b0e-4b8c-8f6f-1a2d6f7c9e10";
export const PL_TENANT_B = "c2d4e6f8-1a3b-4c5d-9e7f-0a1b2c3d4e5f";
export const PL_USERS = {
  admin: "00000000-0000-4000-8000-000000000b01",
  member: "00000000-0000-4000-8000-000000000b02",
  disabled: "00000000-0000-4000-8000-000000000b03",
  other: "00000000-0000-4000-8000-000000000b04"
};
export const PL_TOKENS = { "token-pl-admin": PL_USERS.admin, "token-pl-member": PL_USERS.member, "token-pl-disabled": PL_USERS.disabled, "token-pl-b": PL_USERS.other };

const PEOPLE = "Identity.People.Read";

// Code point order, the same as UTF-8 byte order: the order that the contract names.
function byCodePoint(a, b) {
  const x = Array.from(a);
  const y = Array.from(b);
  for (let i = 0; i < Math.min(x.length, y.length); i++) {
    const d = x[i].codePointAt(0) - y[i].codePointAt(0);
    if (d !== 0) return d;
  }
  return x.length - y.length;
}

export function createPeopleStub({ fault } = {}) {
  const catalogue = () => [
    { name: "Identity", parent: null, module: "identity" },
    { name: "Identity.Users", parent: "Identity", module: "identity" },
    { name: "Identity.Users.Read", parent: "Identity.Users", module: "identity" },
    { name: "Identity.Users.Invite", parent: "Identity.Users", module: "identity" },
    { name: "Identity.Users.Update", parent: "Identity.Users", module: "identity" },
    { name: "Identity.Users.Disable", parent: "Identity.Users", module: "identity" },
    { name: PEOPLE, parent: fault === "plGroupContains" ? "Identity.Users" : null, module: "identity" },
    { name: "Identity.Roles", parent: "Identity", module: "identity" },
    { name: "Identity.Roles.Read", parent: "Identity.Roles", module: "identity" },
    { name: "Identity.Roles.Manage", parent: "Identity.Roles", module: "identity" }
  ];
  const groups = ["Identity", "Identity.Users", "Identity.Roles"];
  const grantable = () => catalogue().filter((p) => !groups.includes(p.name)).map((p) => p.name);
  // The permissions that declare heldByEveryone: the list of spec/permissions.md.
  const everyone = () => (fault === "plEveryoneListEmpty" ? [] : fault === "plEveryoneSetWrong" ? [PEOPLE, "Identity.Users.Read"] : [PEOPLE]);

  const tenantOf = new Map([[PL_USERS.admin, PL_TENANT_A], [PL_USERS.member, PL_TENANT_A], [PL_USERS.disabled, PL_TENANT_A], [PL_USERS.other, PL_TENANT_B]]);
  const users = new Map(); // id -> { id, tenantId, email, displayName, status, version }
  const seed = (id, email, displayName, status) => users.set(id, { id, tenantId: tenantOf.get(id), email, displayName, status, version: 1 });
  seed(PL_USERS.admin, "admin@pl.example", null, "active");
  seed(PL_USERS.member, "member@pl.example", null, "active");
  seed(PL_USERS.disabled, "disabled@pl.example", "Disabled Dora", "disabled");
  seed(PL_USERS.other, "other@pl.example", "Beta Boss", "active");

  const rolesStore = createRoles({ fault, everyonePermissions: everyone() });

  const held = (user) => {
    if (user.status !== "active") return fault === "plDisabledAllowed" && user.status === "disabled" ? new Set(everyone()) : new Set();
    const out = new Set(user.id === PL_USERS.admin || user.id === PL_USERS.other ? grantable() : []);
    if (fault !== "plMemberForbidden") for (const p of everyone()) out.add(p);
    if (fault === "plNonFlaggedHeld") out.add("Identity.Users.Read");
    return out;
  };
  const view = (u) => ({ id: u.id, email: u.email, displayName: u.displayName, status: u.status, roleIds: [] });

  return createServer((req, res) => {
    const url = new URL(req.url, "http://stub");
    const traceId = randomBytes(16).toString("hex");
    const problem = (status, code, title, extra = {}) => {
      res.writeHead(status, { "content-type": "application/problem+json", "cache-control": "no-store", ...(status === 401 ? { "www-authenticate": "Bearer" } : {}) });
      res.end(JSON.stringify({ type: `urn:eolent:error:${code}`, title, status, code, traceId, ...extra }));
    };
    const json = (status, body, headers = {}) => {
      if (status === 204) {
        res.writeHead(204, headers);
        return res.end();
      }
      res.writeHead(status, { "content-type": "application/json", ...headers });
      res.end(JSON.stringify(body));
    };
    const forbidden = () => problem(403, "Eolent.Forbidden", "Forbidden");
    const notFound = () => problem(404, "Eolent.NotFound", "Not found");
    const validation = (errors) => problem(400, "Eolent.Validation", "The request is not valid", { errors });

    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      const path = url.pathname;
      const token = /^Bearer (.+)$/.exec(req.headers.authorization ?? "")?.[1];
      const caller = users.get(PL_TOKENS[token]);
      if (!caller) return problem(401, "Eolent.Unauthenticated", "Authentication required");
      let body;
      if (chunks.length > 0) {
        try {
          body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
        } catch {
          return validation([{ code: "Eolent.Validation.Malformed", detail: "The body is not JSON." }]);
        }
      }
      const tenant = caller.tenantId;
      const mine = held(caller);
      const need = (permission) => mine.has(permission);

      if (path === "/api/v1/me/access" && req.method === "GET") {
        const listed = [...mine].filter((p) => !(fault === "plAccessNotListed" && p === PEOPLE));
        return json(200, { tenantId: tenant, tenancy: "multi", userId: caller.id, permissions: listed.sort(), features: {} }, { "cache-control": "private, no-store" });
      }
      if (path === "/api/v1/permissions" && req.method === "GET") return need("Identity.Roles.Read") ? json(200, { items: catalogue() }) : forbidden();

      if (path === "/api/v1/user-lookup") {
        if (req.method !== "GET") return problem(405, "Eolent.MethodNotAllowed", "Method not allowed", {});
        if (!need(PEOPLE)) return forbidden();
        return people(url, tenant);
      }

      const rolesPath = rolesRoute(path);
      if (rolesPath) {
        if (!rolesAllowed(rolesPath).includes(req.method)) return problem(405, "Eolent.MethodNotAllowed", "Method not allowed");
        if (!need("Identity.Roles.Manage")) return forbidden();
        return rolesStore.handle({ route: rolesPath, req, url, tenant, body, json, problem, validation });
      }

      if (path === "/api/v1/users" && req.method === "POST") {
        if (!need("Identity.Users.Invite")) return forbidden();
        const email = typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";
        if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return validation([{ code: "Eolent.Validation.Invalid", pointer: "/email" }]);
        if ([...users.values()].some((u) => u.tenantId === tenant && u.email === email)) return problem(409, "Identity.Users.EmailTaken", "The address is taken");
        if (Array.isArray(body.roleIds) && body.roleIds.length > 0) return validation(body.roleIds.map((_, i) => ({ code: "Eolent.Validation.UnknownValue", pointer: `/roleIds/${i}` })));
        const user = { id: randomUUID(), tenantId: tenant, email, displayName: typeof body.displayName === "string" ? body.displayName : null, status: "invited", version: 1 };
        users.set(user.id, user);
        return json(201, view(user), { etag: `"${user.version}"` });
      }
      const m = /^\/api\/v1\/users\/([^/]+)(?:\/actions\/(disable))?$/.exec(path);
      if (m) {
        const user = users.get(m[1]);
        const visible = user !== undefined && user.tenantId === tenant;
        if (m[2] === "disable" && req.method === "POST") {
          if (!need("Identity.Users.Disable")) return forbidden();
          if (!visible) return notFound();
          user.status = "disabled";
          user.version++;
          return json(200, view(user), { etag: `"${user.version}"` });
        }
        if (!m[2] && req.method === "GET") {
          if (!need("Identity.Users.Read")) return forbidden();
          return visible ? json(200, view(user), { etag: `"${user.version}"` }) : notFound();
        }
        if (!m[2] && req.method === "PATCH") {
          if (!need("Identity.Users.Update")) return forbidden();
          if (!visible) return notFound();
          const given = req.headers["if-match"];
          if (given === undefined) return problem(428, "Eolent.PreconditionRequired", "Precondition required");
          if (given !== `"${user.version}"`) return problem(412, "Eolent.PreconditionFailed", "Precondition failed");
          if (body === null || typeof body !== "object" || Array.isArray(body)) return validation([{ code: "Eolent.Validation.Malformed", detail: "The body is not an object." }]);
          if ("displayName" in body) {
            if (body.displayName !== null && typeof body.displayName !== "string") return validation([{ code: "Eolent.Validation.Invalid", pointer: "/displayName" }]);
            user.displayName = body.displayName;
          }
          user.version++;
          return json(200, view(user), { etag: `"${user.version}"` });
        }
      }
      return notFound();

      // The lookup. The order is the masked display name (a name with an @ sorts as no name), unnamed users last, then the id.
      function people(query, tenantId) {
        const allowedParams = new Set(["limit", "cursor", "sort", "includeTotal", "q"]);
        const bad = [];
        for (const k of query.searchParams.keys()) {
          if (!allowedParams.has(k) && !(k.startsWith("filter[") && fault === "plFilterAccepted")) bad.push({ code: "Eolent.Validation.UnknownValue", parameter: k, detail: "Not a parameter of this operation." });
        }
        const sort = query.searchParams.get("sort");
        if (sort !== null && sort !== "displayName" && !(sort === "-displayName" && fault === "plDescendingAccepted")) bad.push({ code: "Eolent.Validation.UnknownValue", parameter: "sort", detail: "Only displayName." });
        const limitRaw = query.searchParams.get("limit");
        const limit = limitRaw === null ? 50 : Number(limitRaw);
        const top = fault === "plLimitUnchecked" ? 100000 : 200;
        if (limitRaw !== null && !(Number.isInteger(limit) && limit >= 1 && limit <= top)) bad.push({ code: "Eolent.Validation.OutOfRange", parameter: "limit", detail: "Must be 1 to 200." });
        let after;
        const cursor = query.searchParams.get("cursor");
        if (cursor !== null) {
          try {
            after = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8"));
            if (!Array.isArray(after) || after.length !== 3) throw new Error("shape");
          } catch {
            bad.push({ code: "Eolent.Validation.Invalid", parameter: "cursor", detail: "Not a cursor of this list." });
          }
        }
        if (bad.length > 0) return validation(bad);

        const q = query.searchParams.get("q") ?? "";
        const lower = (s) => s.toLowerCase();
        const masked = (u) => (u.displayName !== null && u.displayName !== "" && !u.displayName.includes("@") ? u.displayName : null);
        const matches = (u) => {
          if (q === "") return true;
          const name = masked(u);
          const hit = (s) => (fault === "plCaseSensitive" ? s.includes(q) : lower(s).includes(lower(q)));
          if (name !== null && hit(name)) return true;
          if (fault === "plEmailMatched" && hit(u.email)) return true;
          if (fault === "plAddressNameMatched" && u.displayName !== null && hit(u.displayName)) return true;
          return fault === "plUnnamedMatched" && name === null;
        };
        const status = (u) => (u.status === "active" || (fault === "plInvitedListed" && u.status === "invited") || (fault === "plDisabledListed" && u.status === "disabled"));
        const rows = [...users.values()].filter((u) => (u.tenantId === tenantId || fault === "plOtherTenant") && status(u) && matches(u));
        const key = (u) => [masked(u) === null ? (fault === "plUnnamedFirst" ? -1 : 1) : 0, masked(u) ?? "", u.id.toLowerCase()];
        const cmpName = fault === "plOrderUtf16" ? (a, b) => (a < b ? -1 : a > b ? 1 : 0) : fault === "plOrderFolded" ? (a, b) => lower(a).localeCompare(lower(b)) : byCodePoint;
        const cmp = (a, b) => a[0] - b[0] || cmpName(a[1], b[1]) || (fault === "plIdOrderDescending" ? -byCodePoint(a[2], b[2]) : byCodePoint(a[2], b[2]));
        rows.sort((a, b) => cmp(key(a), key(b)));
        const startAt = after === undefined || fault === "plCursorIgnored" ? 0 : rows.findIndex((u) => cmp(key(u), after) > (fault === "plCursorRepeats" ? -1 : 0));
        const rest = startAt < 0 ? [] : rows.slice(startAt);
        const page = rest.slice(0, limit);
        const next = rest.length > page.length ? Buffer.from(JSON.stringify(key(page[page.length - 1]))).toString("base64url") : null;
        const show = (u) => ({
          id: u.id,
          displayName: fault === "plShowAddressName" ? (u.displayName ?? null) : masked(u),
          ...(fault === "plLeaksEmail" ? { email: u.email } : {}),
          ...(fault === "plLeaksStatus" ? { status: u.status } : {})
        });
        const result = { items: page.map(show), nextCursor: next };
        const asked = query.searchParams.get("includeTotal") === "true";
        if (fault === "plTotalAlways" || (asked && fault !== "plTotalNever")) result.totalCount = rows.length;
        return json(200, result);
      }
    });
  });
}

export { EVERYONE_ID };

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const arg = (name) => args[args.indexOf(name) + 1];
  const port = Number(args.includes("--port") ? arg("--port") : 8083);
  const server = createPeopleStub({ fault: args.includes("--fault") ? arg("--fault") : undefined });
  server.listen(port, "127.0.0.1", () => console.log(`people stub on http://127.0.0.1:${port}`));
}
