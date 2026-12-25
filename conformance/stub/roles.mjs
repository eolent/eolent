// The roles of the stub's identity module when the deployment keeps its roles itself (--local-roles), and the built-in
// Everyone role (spec/permissions.md, section 2, the Everyone bullet; ADR 0038). It implements what the category
// "everyone role" needs: the roles list and a role by id, creating and deleting a role, and the operations that the
// Everyone role refuses. A role the tests make can be listed, read, renamed, given and refused permissions, assigned to
// a user and taken away, as far as the stub needs it, and no further: it keeps no permissions of its own.
//
// Faults (selected with --fault, like the faults of server.mjs):
//   everyoneNotListed          the roles list leaves Everyone out
//   everyoneNotFlagged         no role response carries isEveryone
//   everyoneAdministrator      Everyone says isAdministrator true
//   everyoneRepeatedOnPages    every page after the first starts with Everyone again
//   everyoneNotCounted         totalCount does not count Everyone
//   everyoneGetNotFound        a role by the fixed id is 404
//   everyoneEditable           renaming Everyone is accepted
//   everyoneDeletable          deleting Everyone is accepted
//   everyoneGrantable          granting a permission to Everyone is accepted
//   everyoneRevokable          taking a permission from Everyone is accepted
//   everyoneAssignable         giving Everyone to a user is accepted
//   everyoneUnassignable       taking Everyone from a user is accepted
//   everyoneRefusalWrongCode   the refusals answer 409 with another code
//   everyoneNameFree           a new role named Everyone is accepted (exact case only is refused)
//
// everyonePermissions: what the Everyone role holds (the permissions that declare heldByEveryone); the stub of the people
// lookup (people.mjs) passes its list, the stub of server.mjs none.

import { randomUUID } from "node:crypto";

export const EVERYONE_ID = "e0000000-0000-4000-8000-000000000001";

export function rolesRoute(path) {
  let m = /^\/api\/v1\/roles(?:\/([^/]+)(?:\/(grants)(?:\/([^/]+))?)?)?$/.exec(path);
  if (m) return { kind: m[2] ? (m[3] === undefined ? "grants" : "grant") : m[1] === undefined ? "roles" : "role", roleId: m[1], permission: m[3] };
  m = /^\/api\/v1\/users\/([^/]+)\/roles\/([^/]+)$/.exec(path);
  if (m) return { kind: "assignment", userId: m[1], roleId: m[2] };
  return undefined;
}

export function rolesAllowed(route) {
  return { roles: ["GET", "POST"], role: ["GET", "PATCH", "DELETE"], grants: ["POST"], grant: ["DELETE"], assignment: ["PUT", "DELETE"] }[route.kind];
}

export function createRoles({ fault, everyonePermissions = [] }) {
  const byTenant = new Map(); // tenant -> roles, oldest first

  const stored = (tenant) => {
    if (!byTenant.has(tenant)) byTenant.set(tenant, []);
    return byTenant.get(tenant);
  };
  const out = (r) => ({
    id: r.id,
    name: r.name,
    description: null,
    isAdministrator: r.id === EVERYONE_ID && fault === "everyoneAdministrator",
    ...(fault === "everyoneNotFlagged" ? {} : { isEveryone: r.id === EVERYONE_ID }),
    permissions: r.id === EVERYONE_ID ? everyonePermissions : []
  });
  const everyone = { id: EVERYONE_ID, name: "Everyone" };

  function handle({ route, req, url, tenant, body, json, problem, validation }) {
    const etag = { etag: '"1"' };
    const refuse = () => problem(409, fault === "everyoneRefusalWrongCode" ? "Identity.Roles.Conflict" : "Identity.Roles.SystemRole", "A system role cannot be changed");
    const mine = stored(tenant);

    if (route.kind === "roles" && req.method === "GET") {
      const limitRaw = url.searchParams.get("limit");
      const limit = limitRaw === null ? 50 : Number(limitRaw);
      if (!(Number.isInteger(limit) && limit >= 1 && limit <= 200)) return validation([{ code: "Eolent.Validation.OutOfRange", parameter: "limit", detail: "Must be 1 to 200." }]);
      // Newest first, and Everyone last: the order is fixed and total.
      const rows = [...mine].reverse();
      if (fault !== "everyoneNotListed") rows.push(everyone);
      const start = Number(Buffer.from(url.searchParams.get("cursor") ?? "MA", "base64url").toString() || 0);
      let page = rows.slice(start, start + limit);
      if (fault === "everyoneRepeatedOnPages" && start > 0) page = [everyone, ...page.slice(0, limit - 1)];
      const next = start + limit < rows.length ? Buffer.from(String(start + limit)).toString("base64url") : null;
      const result = { items: page.map(out), nextCursor: next };
      if (url.searchParams.get("includeTotal") === "true") result.totalCount = fault === "everyoneNotCounted" ? mine.length : rows.length;
      return json(200, result);
    }

    if (route.kind === "roles" && req.method === "POST") {
      const name = typeof body?.name === "string" ? body.name.trim() : "";
      if (name === "") return validation([{ code: "Eolent.Validation.Required", pointer: "/name", detail: "Name is required." }]);
      const clash = (n) => (fault === "everyoneNameFree" ? n === "Everyone" : n.toLowerCase() === "everyone") || mine.some((r) => r.name.toLowerCase() === n.toLowerCase());
      if (clash(name)) return problem(409, "Identity.Roles.NameTaken", "A role with this name exists");
      const role = { id: randomUUID(), name };
      mine.push(role);
      return json(201, out(role), etag);
    }

    // Everyone: the refusals come before anything about the body or the user.
    if (route.roleId === EVERYONE_ID) {
      if (route.kind === "role" && req.method === "GET") return fault === "everyoneGetNotFound" ? problem(404, "Eolent.NotFound", "Not found") : json(200, out(everyone), etag);
      const accepted = { PATCH: "everyoneEditable", DELETE: route.kind === "role" ? "everyoneDeletable" : route.kind === "grant" ? "everyoneRevokable" : "everyoneUnassignable", POST: "everyoneGrantable", PUT: "everyoneAssignable" }[req.method];
      if (fault === accepted) return req.method === "DELETE" ? json(204) : json(200, out(everyone), etag);
      return refuse();
    }

    const role = mine.find((r) => r.id === route.roleId);
    if (!role) return problem(404, "Eolent.NotFound", "Not found");
    if (route.kind === "role") {
      if (req.method === "GET") return json(200, out(role), etag);
      if (req.method === "DELETE") {
        mine.splice(mine.indexOf(role), 1);
        return json(204);
      }
      if (typeof body?.name === "string" && body.name.toLowerCase() === "everyone") return problem(409, "Identity.Roles.NameTaken", "A role with this name exists");
      if (typeof body?.name === "string") role.name = body.name;
      return json(200, out(role), etag);
    }
    if (route.kind === "grants") return json(200, out(role), etag);
    if (route.kind === "grant") return json(204);
    return route.kind === "assignment" && req.method === "PUT" ? json(200, { id: route.userId, roleIds: [role.id] }, etag) : json(204);
  }

  return { handle };
}
