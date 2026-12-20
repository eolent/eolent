// A stub of a deployment whose identity module offers the reset of one person's sign-in (spec/permissions.md section 2,
// ADR 0037), used only to prove the runner's category "sign-in reset". Like the record access stub it is a separate
// server: the category needs its own principals.
//
//   node conformance/stub/sign-in-reset.mjs [--port 8082] [--fault <name>]
//
// One tenant, two principals: the tenant administrator (every permission, computed) and a delegate who holds what the
// tests give through roles. Operations: users (invite, read, disable, reset-sign-in, role assignment), roles (create,
// grants), the permissions list and the access endpoint.
//
// Faults (each breaks one rule; selftest-expectations.json says which tests must fail):
//   nrAdminLacks, nrRoleGrantIgnored, nrNotRequired, nrNoItem, nrStandsInForOperation, nrGroupGives,
//   nrBefore404, nrBeforeRoles, nrAfterConflicts, nrNoSelfCheck, nrAddressNotStored, nrBodyBeforePermission

import { createServer } from "node:http";
import { randomUUID, randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";

export const SR_TENANT = "6b1f0f7e-3b0e-4b8c-8f6f-1a2d6f7c9e10";
export const SR_USERS = { admin: "00000000-0000-4000-8000-000000000a01", delegate: "00000000-0000-4000-8000-000000000a02" };
export const SR_TOKENS = { "token-sr-admin": SR_USERS.admin, "token-sr-delegate": SR_USERS.delegate };

const NEW_ADDRESS = "Identity.Users.ResetSignIn.NewAddress";
const RESET = "Identity.Users.ResetSignIn";

export function createSignInResetStub({ fault } = {}) {
  const catalogue = () => [
    { name: "Identity", parent: null, module: "identity" },
    { name: "Identity.Users", parent: "Identity", module: "identity" },
    { name: "Identity.Users.Read", parent: "Identity.Users", module: "identity" },
    { name: "Identity.Users.Disable", parent: "Identity.Users", module: "identity" },
    { name: "Identity.Users.AssignRoles", parent: "Identity.Users", module: "identity" },
    { name: RESET, parent: "Identity.Users", module: "identity" },
    { name: NEW_ADDRESS, parent: fault === "nrGroupGives" ? "Identity.Users" : null, module: "identity" },
    { name: "Identity.Roles", parent: "Identity", module: "identity" },
    { name: "Identity.Roles.Read", parent: "Identity.Roles", module: "identity" },
    { name: "Identity.Roles.Create", parent: "Identity.Roles", module: "identity" },
    { name: "Identity.Roles.Grant", parent: "Identity.Roles", module: "identity" }
  ];
  // A group node is not granted; only leaves are.
  const grantable = () => catalogue().filter((p) => !["Identity", "Identity.Users", "Identity.Roles"].includes(p.name));

  const users = new Map(); // id -> { id, email, status, issuer, subject, roleIds: Set }
  const roles = new Map(); // id -> { id, name, permissions: Set }
  users.set(SR_USERS.admin, { id: SR_USERS.admin, email: "admin@sr.example", status: "active", issuer: "https://idp.example", subject: "sr-admin", roleIds: new Set(["administrator"]) });
  users.set(SR_USERS.delegate, { id: SR_USERS.delegate, email: "delegate@sr.example", status: "active", issuer: "https://idp.example", subject: "sr-delegate", roleIds: new Set() });

  const held = (user) => {
    const out = new Set();
    for (const roleId of user.roleIds) {
      if (roleId === "administrator") {
        for (const p of grantable()) out.add(p.name);
      } else {
        for (const p of roles.get(roleId)?.permissions ?? []) out.add(p);
      }
    }
    return out;
  };
  const view = (u) => ({ id: u.id, email: u.email, status: u.status, roleIds: [...u.roleIds].filter((r) => r !== "administrator") });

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
    const forbidden = () => problem(403, "Eolent.Forbidden", "Forbidden");
    const notFound = () => problem(404, "Eolent.NotFound", "Not found");
    const notHeld = (items) => problem(403, "Eolent.PermissionNotHeld", "A permission is not held", { errors: items });
    const validation = (errors) => problem(400, "Eolent.Validation", "The request is not valid", { errors });

    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      const path = url.pathname;
      const token = /^Bearer (.+)$/.exec(req.headers.authorization ?? "")?.[1];
      const caller = users.get(SR_TOKENS[token]);
      if (!caller) return problem(401, "Eolent.Unauthenticated", "Authentication required");
      let body;
      let malformed = false;
      if (chunks.length > 0) {
        try {
          body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
        } catch {
          // The operation's own permission comes before its body: the reset reports this itself, after that check.
          if (!/\/actions\/reset-sign-in$/.test(path)) return validation([{ code: "Eolent.Validation.Malformed", detail: "The body is not JSON." }]);
          malformed = true;
        }
      }
      const mine = held(caller);
      const need = (permission) => mine.has(permission);

      if (path === "/api/v1/me/access" && req.method === "GET") return json(200, { tenantId: SR_TENANT, tenancy: "single", userId: caller.id, permissions: [...mine].sort(), features: {} }, { "cache-control": "private, no-store" });
      if (path === "/api/v1/permissions" && req.method === "GET") return need("Identity.Roles.Read") ? json(200, { items: catalogue() }) : forbidden();

      if (path === "/api/v1/roles" && req.method === "POST") {
        if (!need("Identity.Roles.Create")) return forbidden();
        if (typeof body?.name !== "string" || body.name.trim() === "") return validation([{ code: "Eolent.Validation.Required", pointer: "/name" }]);
        const role = { id: randomUUID(), name: body.name, permissions: new Set() };
        roles.set(role.id, role);
        return json(201, { id: role.id, name: role.name, permissions: [] });
      }
      let m = /^\/api\/v1\/roles\/([^/]+)\/grants$/.exec(path);
      if (m && req.method === "POST") {
        if (!need("Identity.Roles.Grant")) return forbidden();
        const role = roles.get(m[1]);
        if (!role) return notFound();
        const names = Array.isArray(body?.permissions) ? body.permissions : [];
        const unknown = names.findIndex((n) => !grantable().some((p) => p.name === n));
        if (unknown >= 0) return validation([{ code: "Eolent.Validation.UnknownValue", pointer: `/permissions/${unknown}` }]);
        const lacking = names.map((n, i) => [n, i]).filter(([n]) => !need(n));
        if (lacking.length > 0) return notHeld(lacking.map(([n, i]) => ({ code: "Eolent.PermissionNotHeld", pointer: `/permissions/${i}`, detail: n })));
        for (const n of names) role.permissions.add(n);
        return json(200, { id: role.id, name: role.name, permissions: [...role.permissions] });
      }

      if (path === "/api/v1/users" && req.method === "POST") {
        if (!need("Identity.Users.AssignRoles") && !need("Identity.Users.Read")) return forbidden();
        const email = typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";
        if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return validation([{ code: "Eolent.Validation.Invalid", pointer: "/email" }]);
        if ([...users.values()].some((u) => u.email === email)) return problem(409, "Identity.Users.EmailTaken", "The address is taken");
        const roleIds = new Set();
        for (const id of body.roleIds ?? []) {
          const role = roles.get(id);
          if (!role) return validation([{ code: "Eolent.Validation.UnknownValue", pointer: `/roleIds/${roleIds.size}` }]);
          const lacking = [...role.permissions].filter((p) => !need(p));
          if (lacking.length > 0) return notHeld(lacking.map((p) => ({ code: "Eolent.PermissionNotHeld", pointer: "/roleIds/0", detail: p })));
          roleIds.add(id);
        }
        const user = { id: randomUUID(), email, status: "invited", issuer: null, subject: null, roleIds };
        users.set(user.id, user);
        return json(201, view(user));
      }

      m = /^\/api\/v1\/roles\/([^/]+)$/.exec(path);
      if (m && req.method === "DELETE") {
        if (!need("Identity.Roles.Create")) return forbidden();
        if (!roles.has(m[1])) return notFound();
        if ([...users.values()].some((u) => u.roleIds.has(m[1]))) return problem(409, "Identity.Roles.InUse", "The role is assigned");
        roles.delete(m[1]);
        return res.writeHead(204).end();
      }

      m = /^\/api\/v1\/users\/([^/]+)(?:\/(roles\/([^/]+)|actions\/(disable|reset-sign-in)))?$/.exec(path);
      if (m) {
        const [, userId, , roleId, action] = m;
        if (!m[2] && req.method === "GET") {
          if (!need("Identity.Users.Read")) return forbidden();
          const u = users.get(userId);
          return u ? json(200, view(u)) : notFound();
        }
        if (roleId && (req.method === "PUT" || req.method === "DELETE")) {
          if (!need("Identity.Users.AssignRoles")) return forbidden();
          const u = users.get(userId);
          const role = roles.get(roleId);
          if (!u || !role) return notFound();
          if (req.method === "DELETE") {
            u.roleIds.delete(roleId);
            return res.writeHead(204).end();
          }
          const lacking = [...role.permissions].filter((p) => !need(p));
          if (lacking.length > 0) return notHeld(lacking.map((p) => ({ code: "Eolent.PermissionNotHeld", detail: p })));
          u.roleIds.add(roleId);
          return json(200, view(u));
        }
        if (action === "disable" && req.method === "POST") {
          if (!need("Identity.Users.Disable")) return forbidden();
          const u = users.get(userId);
          if (!u) return notFound();
          u.status = "disabled";
          return json(200, view(u));
        }
        if (action === "reset-sign-in" && req.method === "POST") return reset(userId);
      }
      return problem(404, "Eolent.NotFound", "Not found");

      function reset(userId) {
        const malformedAnswer = () => validation([{ code: "Eolent.Validation.Malformed", detail: "The body is not JSON." }]);
        if (fault === "nrBodyBeforePermission" && malformed) return malformedAnswer();
        if (!(need(RESET) || (fault === "nrStandsInForOperation" && need(NEW_ADDRESS)))) return forbidden();
        if (malformed) return malformedAnswer();
        const email = body?.email;
        if (email !== undefined && (typeof email !== "string" || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim()))) return validation([{ code: "Eolent.Validation.Invalid", pointer: "/email" }]);
        const user = users.get(userId);
        const address = email === undefined ? undefined : email.trim().toLowerCase();
        // A new address that is the user's own changes nothing and needs no permission.
        const target = user && address !== undefined && address !== user.email ? address : undefined;
        const wantsAddress = address !== undefined && (user === undefined || target !== undefined);
        // Who holds the permission to give a new address. A fault changes that, where it is checked, or what the refusal says.
        const holds = fault === "nrAdminLacks" ? [...caller.roleIds].some((r) => r !== "administrator" && roles.get(r)?.permissions.has(NEW_ADDRESS))
          : fault === "nrRoleGrantIgnored" ? caller.id === SR_USERS.admin
          : need(NEW_ADDRESS);
        const refuseAddress = fault !== "nrNotRequired" && wantsAddress && !holds;
        const refusal = () => notHeld(fault === "nrNoItem" ? [] : [{ code: "Eolent.PermissionNotHeld", pointer: "/email", detail: `The permission ${NEW_ADDRESS} is needed to give a new address.` }]);

        if (fault === "nrBefore404" && refuseAddress) return refusal();
        if (!user) return notFound();
        const lacking = new Set();
        for (const r of user.roleIds) for (const p of r === "administrator" ? grantable().map((g) => g.name) : roles.get(r)?.permissions ?? []) if (!need(p)) lacking.add(p);
        if (fault === "nrBeforeRoles" && refuseAddress) return refusal();
        if (lacking.size > 0) return notHeld([...lacking].map((p) => ({ code: "Eolent.PermissionNotHeld", detail: p })));
        const conflict = () => {
          if (fault !== "nrNoSelfCheck" && user.id === caller.id) return problem(409, "Identity.Users.ResetSelf", "Not for oneself"), true;
          if (user.status === "disabled") return problem(409, "Identity.Users.ResetDisabled", "The user is disabled"), true;
          if (target !== undefined && [...users.values()].some((u) => u.id !== user.id && u.email === target)) return problem(409, "Identity.Users.EmailTaken", "The address is taken"), true;
          return false;
        };
        if (fault === "nrAfterConflicts" && conflict()) return;
        if (refuseAddress) return refusal();
        if (fault !== "nrAfterConflicts" && conflict()) return;
        user.issuer = null;
        user.subject = null;
        user.status = "invited";
        if (target !== undefined && fault !== "nrAddressNotStored") user.email = target;
        return json(200, fault === "nrAddressNotStored" && target !== undefined ? { ...view(user), email: target } : view(user));
      }
    });
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const arg = (name) => args[args.indexOf(name) + 1];
  const port = Number(args.includes("--port") ? arg("--port") : 8082);
  const server = createSignInResetStub({ fault: args.includes("--fault") ? arg("--fault") : undefined });
  server.listen(port, "127.0.0.1", () => console.log(`sign-in reset stub on http://127.0.0.1:${port}`));
}
