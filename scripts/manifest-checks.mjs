// Cross-reference rules for module manifests that JSON Schema cannot express (ADR 0004, ADR 0007, ADR 0019).
// Used by validate.mjs and tested by manifest-checks.test.mjs.

export function pascalModule(name) {
  return name
    .split(".")
    .map((seg) => seg.split("-").filter(Boolean).map((p) => p[0].toUpperCase() + p.slice(1)).join(""))
    .join(".");
}
function camelModule(name) {
  const joined = name.split(/[.-]/).filter(Boolean).map((p, i) => (i === 0 ? p : p[0].toUpperCase() + p.slice(1))).join("");
  return joined;
}
// The built-in working-day calendars of spec/jobs.md, section 6.
const BUILT_IN_CALENDARS = new Set(["workingDays", "workingDays:CZ", "workingDays:US"]);

// The permissions that may set heldByEveryone: the list in spec/permissions.md, section 2 (the Everyone role). Keep the two equal.
export const EVERYONE_PERMISSIONS = new Set(["Identity.People.Read"]);

export function checkManifest(m) {
  const out = [];
  const prefix = pascalModule(m.name) + ".";
  const idPrefix = camelModule(m.name);
  const names = (list) => new Set((list ?? []).map((x) => x.name));
  const perms = new Map((m.permissions ?? []).map((p) => [p.name, p]));
  const features = new Map((m.features ?? []).map((f) => [f.name, f]));
  const entities = names(m.entities);
  const entityList = new Map((m.entities ?? []).map((e) => [e.name, e]));

  for (const [kind, list] of [["permission", m.permissions], ["feature", m.features], ["setting", m.settings], ["job", m.jobs]]) {
    for (const x of list ?? []) {
      if (!x.name.startsWith(prefix)) out.push(`${kind} "${x.name}" must start with "${prefix}"`);
    }
  }
  if (m.name === "eolent" || m.name.startsWith("eolent.")) out.push(`module name "${m.name}" uses the reserved namespace "eolent"`);
  for (const e of m.errors ?? []) {
    if (e.code === "Eolent" || e.code.startsWith("Eolent.")) out.push(`error code "${e.code}" uses the reserved namespace "Eolent"`);
    else if (!e.code.startsWith(prefix)) out.push(`error code "${e.code}" must start with "${prefix}"`);
  }
  const dup = (kind, values) => {
    const seen = new Set();
    for (const v of values) {
      if (seen.has(v)) out.push(`duplicate ${kind} "${v}"`);
      seen.add(v);
    }
  };
  dup("permission", (m.permissions ?? []).map((p) => p.name));
  dup("error code", (m.errors ?? []).map((e) => e.code));
  dup("operationId", (m.operations ?? []).map((o) => o.operationId));
  dup("method and path", (m.operations ?? []).map((o) => `${o.method} ${o.path}`));
  dup("agent tool", (m.agentTools ?? []).map((t) => t.operation));
  dup("job", (m.jobs ?? []).map((j) => j.name));

  // An entity that shows people only their own records (spec/record-access.md) is tenant data, and the permissions that lift the rule are declared tenant permissions.
  for (const e of m.entities ?? []) {
    const ra = e.recordAccess;
    if (ra === undefined) continue;
    if ((e.tenancy ?? "tenantScoped") !== "tenantScoped") out.push(`entity "${e.name}" has recordAccess but is not tenantScoped`);
    if (ra.readAll === ra.writeAll) out.push(`entity "${e.name}" uses "${ra.readAll}" for both readAll and writeAll`);
    for (const key of ["readAll", "writeAll"]) {
      const p = perms.get(ra[key]);
      if (p === undefined) out.push(`entity "${e.name}" recordAccess.${key} names undeclared permission "${ra[key]}"`);
      else if ((p.scope ?? "tenant") !== "tenant") out.push(`entity "${e.name}" recordAccess.${key} "${ra[key]}" must be a tenant permission`);
    }
  }

  // A lines entity is part of its parent (spec/lines.md): same module, same tenancy, one level, one per parent, and only its list.
  const linesOfParent = new Map(); // parent name -> lines entity name
  for (const e of m.entities ?? []) {
    if (e.linesOf === undefined) continue;
    const parentName = e.linesOf.startsWith(prefix) ? e.linesOf.slice(prefix.length) : undefined;
    const parent = parentName === undefined ? undefined : entityList.get(parentName);
    if (parent === undefined) {
      out.push(`entity "${e.name}" linesOf "${e.linesOf}" must name an entity of this module, as "${prefix}<Entity>"`);
      continue;
    }
    if (parent === e) out.push(`entity "${e.name}" cannot be its own lines`);
    else if (parent.linesOf !== undefined) out.push(`entity "${e.name}" is the lines of "${parentName}", which is itself lines: lines have no lines`);
    if (linesOfParent.has(parentName)) out.push(`entity "${parentName}" has two lines entities, "${linesOfParent.get(parentName)}" and "${e.name}"`);
    else linesOfParent.set(parentName, e.name);
    if ((e.tenancy ?? "tenantScoped") !== (parent.tenancy ?? "tenantScoped")) out.push(`entity "${e.name}" must have the tenancy of its parent "${parentName}"`);
    for (const key of ["softDelete", "import", "history", "bulk"]) if (e[key] === true) out.push(`entity "${e.name}" is lines and cannot declare ${key}`);
    if (e.recordAccess !== undefined) out.push(`entity "${e.name}" is lines and cannot declare recordAccess`);
    // Its only operation is the list, with a permission that reads the parent.
    const reads = new Set((m.operations ?? []).filter((o) => o.entity === parentName && o.method === "GET").map((o) => o.permission));
    const own = (m.operations ?? []).filter((o) => o.entity === e.name);
    if (own.length > 1) out.push(`entity "${e.name}" is lines and has only its list, not ${own.length} operations`);
    for (const o of own) {
      if (o.method !== "GET" || o.path.includes("{")) out.push(`operation "${o.operationId}": lines are written through their parent, "${e.name}" has only its list`);
      else if (!reads.has(o.permission)) out.push(`operation "${o.operationId}" lists lines and needs a permission that reads "${parentName}"`);
    }
    for (const ev of m.events ?? []) if (ev.entity === e.name && ev.direction === "publishes") out.push(`event "${ev.name}" is about lines; the events are the parent's`);
  }

  // An entity with a history (spec/history.md) is audited tenant data, and the module declares its ReadHistory permission.
  for (const e of m.entities ?? []) {
    if (e.history !== true) continue;
    if (e.auditing === false) out.push(`entity "${e.name}" has history but is not audited`);
    if (e.tenancy === "none") out.push(`entity "${e.name}" has history but is not tenant data`);
    const own = (m.operations ?? []).filter((o) => o.entity === e.name);
    const read = own.filter((o) => o.method === "GET" && /\{[^/]+\}\/history$/.test(o.path));
    if (read.length === 0) out.push(`entity "${e.name}" has history but no operation GET .../{id}/history`);
    // The manifest has no plural of an entity: the collection in the path is it, in kebab case (spec/api-conventions.md section 2).
    const plurals = read.map((o) => o.path.split("/").at(-3).replaceAll("-", ""));
    const isOwn = (name, plural) => name?.toLowerCase() === `${prefix}${plural}.ReadHistory`.toLowerCase();
    const declared = (m.permissions ?? []).some(
      (p) => (p.scope ?? "tenant") === "tenant" && (plurals.length ? plurals.some((plural) => isOwn(p.name, plural)) : p.name.startsWith(prefix) && p.name.endsWith(".ReadHistory")),
    );
    if (!declared) out.push(`entity "${e.name}" has history but the module declares no tenant permission "${prefix}<Plural>.ReadHistory"`);
    for (const [i, o] of read.entries()) if (!isOwn(o.permission, plurals[i])) out.push(`operation "${o.operationId}" reads a history and needs the entity's ReadHistory permission`);
  }

  // Several records at once (spec/many-rows.md): the permissions of their own, and the three collection actions.
  const manyPermission = { "delete-many": ".DeleteMany", "change-many": ".ChangeMany", "restore-many": ".DeleteMany" };
  for (const e of m.entities ?? []) {
    if (e.bulk !== true) continue;
    const own = (m.operations ?? []).filter((o) => o.entity === e.name);
    const has = (method) => own.some((o) => o.method === method && /\{[^/]+\}$/.test(o.path));
    const needed = own.length ? [has("DELETE") && ".DeleteMany", has("PATCH") && ".ChangeMany"].filter(Boolean) : [];
    if (own.length && needed.length === 0) out.push(`entity "${e.name}" has bulk but neither a delete nor an update`);
    // As for a history: the collection in the path of the entity's operations is its plural.
    const plurals = [...new Set(own.flatMap((o) => {
      const path = /\/([^/{}]+)\/(?:\{[^/]+\}|actions\/(?:delete-many|change-many|restore-many))$/.exec(o.path);
      return path ? [path[1].replaceAll("-", "").toLowerCase()] : [];
    }))];
    const isOwn = (name, suffix) => plurals.length
      ? plurals.some((plural) => name.toLowerCase() === `${prefix}${plural}${suffix}`.toLowerCase())
      : name.startsWith(prefix) && name.endsWith(suffix);
    const declared = (suffix) => (m.permissions ?? []).some((p) => isOwn(p.name, suffix) && (p.scope ?? "tenant") === "tenant");
    for (const suffix of needed) if (!declared(suffix)) out.push(`entity "${e.name}" has bulk but the module declares no tenant permission "${prefix}<Plural>${suffix}"`);
    if (!own.length && !declared(".DeleteMany") && !declared(".ChangeMany")) out.push(`entity "${e.name}" has bulk but the module declares no DeleteMany or ChangeMany permission`);
    for (const o of own) {
      const action = /\/actions\/(delete-many|change-many|restore-many)$/.exec(o.path)?.[1];
      if (!action) continue;
      if (!o.permission || !isOwn(o.permission, manyPermission[action])) out.push(`operation "${o.operationId}" needs the entity's ${manyPermission[action].slice(1)} permission`);
      if (action === "restore-many" && !declared(".Restore")) out.push(`operation "${o.operationId}": the module declares no tenant permission "${prefix}<Plural>.Restore"`);
      if (action === "restore-many" && e.softDelete !== true) out.push(`operation "${o.operationId}": only an entity with soft delete restores`);
    }
  }
  for (const t of m.agentTools ?? []) {
    const o = (m.operations ?? []).find((x) => x.operationId === t.operation);
    if (o?.path.endsWith("/actions/delete-many") && t.risk !== "high") out.push(`agent tool "${t.operation}" deletes data and must have risk "high"`);
  }

  // Warnings (spec/warnings.md): the permission to confirm is one of the module, of a tenant.
  for (const e of m.errors ?? []) {
    if (e.permission && !(m.permissions ?? []).some((p) => p.name === e.permission && (p.scope ?? "tenant") === "tenant")) {
      out.push(`warning "${e.code}" names the permission "${e.permission}", which the module does not declare with scope tenant`);
    }
  }

  for (const p of m.permissions ?? []) {
    // The Everyone role holds tenant permissions only (spec/permissions.md, section 2).
    if (p.heldByEveryone === true && (p.scope ?? "tenant") !== "tenant") out.push(`permission "${p.name}" is held by everyone but has scope "${p.scope}"; only a tenant permission can be`);
    if (p.heldByEveryone === true && !EVERYONE_PERMISSIONS.has(p.name)) out.push(`permission "${p.name}" is held by everyone but is not on the list in spec/permissions.md section 2`);
    if (p.parent !== undefined && !perms.has(p.parent)) out.push(`permission "${p.name}" has undeclared parent "${p.parent}"`);
    const seenParents = new Set([p.name]);
    for (let a = p.parent; a !== undefined && perms.has(a); a = perms.get(a).parent) {
      if (seenParents.has(a)) {
        out.push(`permission "${p.name}" has a cyclic parent chain through "${a}"`);
        break;
      }
      seenParents.add(a);
    }
  }
  const ops = new Map((m.operations ?? []).map((o) => [o.operationId, o]));
  for (const o of m.operations ?? []) {
    if (!new RegExp(`^${idPrefix}[A-Z]`).test(o.operationId)) out.push(`operationId "${o.operationId}" must start with "${idPrefix}" followed by a capital letter`);
    if (o.permission !== undefined && !perms.has(o.permission)) out.push(`operation "${o.operationId}" names undeclared permission "${o.permission}"`);
    if (o.feature !== undefined) {
      const f = features.get(o.feature);
      if (!f) out.push(`operation "${o.operationId}" names undeclared feature "${o.feature}"`);
      else if (f.valueType !== "boolean") out.push(`operation "${o.operationId}" names feature "${o.feature}" that is not boolean`);
      if ((o.tenancy ?? "tenantScoped") !== "tenantScoped") out.push(`operation "${o.operationId}" has a feature but is not tenantScoped`);
    }
    if (o.entity !== undefined) {
      const ent = entityList.get(o.entity);
      if (!ent) out.push(`operation "${o.operationId}" names undeclared entity "${o.entity}"`);
      else {
        // A boundTenant entity (ADR 0017) is tenant data without a tenant column: its operations are tenantScoped.
        const entityTenancy = ent.tenancy ?? "tenantScoped";
        const expected = entityTenancy === "boundTenant" ? "tenantScoped" : entityTenancy;
        // A permission held by everyone cannot write a boundTenant entity (spec/permissions.md, section 2).
        if (entityTenancy === "boundTenant" && o.method !== "GET" && o.permission !== undefined && perms.get(o.permission)?.heldByEveryone === true) out.push(`operation "${o.operationId}" writes boundTenant entity "${o.entity}" but its permission "${o.permission}" is held by everyone`);
        if (expected !== (o.tenancy ?? "tenantScoped")) out.push(`operation "${o.operationId}" has tenancy "${o.tenancy ?? "tenantScoped"}" but its entity "${o.entity}" has "${entityTenancy}"`);
      }
    }
  }
  for (const t of m.agentTools ?? []) {
    const o = ops.get(t.operation);
    if (!o) out.push(`agent tool names undeclared operation "${t.operation}"`);
    else if (o.method !== "GET" && t.risk === "low") out.push(`agent tool "${t.operation}" changes data and cannot have risk "low"`);
    else if (o.method === "DELETE" && t.risk !== "high") out.push(`agent tool "${t.operation}" deletes data and must have risk "high"`);
  }
  // An event's entity must be declared in the same manifest's entities.
  for (const ev of m.events ?? []) {
    if (ev.entity !== undefined && !entities.has(ev.entity)) out.push(`event "${ev.name}" names undeclared entity "${ev.entity}"`);
  }
  // A job's run permission is declared here, with the scope that matches the job's tenancy (spec/jobs.md, section 2).
  for (const j of m.jobs ?? []) {
    // A queued job has no times of its own, is always of a tenant, and needs a permission to run a failed entry again (spec/jobs.md, section 9).
    if (j.queue === true) {
      for (const p of ["schedule", "missedRuns"]) if (j[p] !== undefined) out.push(`job "${j.name}" is queued and must not declare "${p}"`);
      if (j.tenancy === "host") out.push(`job "${j.name}" is queued, so its tenancy must be "perTenant" or "boundTenant"`);
      if (j.runPermission === undefined) out.push(`job "${j.name}" is queued and must declare a "runPermission"`);
    }
    const cal = j.schedule?.calendar;
    if (cal !== undefined && cal.startsWith("workingDays") && !BUILT_IN_CALENDARS.has(cal)) out.push(`job "${j.name}" names calendar "${cal}"; names starting with "workingDays" are reserved for the built-in calendars (${[...BUILT_IN_CALENDARS].join(", ")})`);
    if (j.runPermission === undefined) continue;
    const p = perms.get(j.runPermission);
    if (!p) {
      out.push(`job "${j.name}" names undeclared permission "${j.runPermission}"`);
      continue;
    }
    const expected = j.tenancy === "host" ? "host" : "tenant";
    if ((p.scope ?? "tenant") !== expected) out.push(`job "${j.name}" has tenancy "${j.tenancy}" but its run permission "${j.runPermission}" has scope "${p.scope ?? "tenant"}"; it must be "${expected}"`);
  }
  for (const r of m.ui?.routes ?? []) {
    if (r.permission !== undefined && !perms.has(r.permission)) out.push(`ui route "${r.path}" names undeclared permission "${r.permission}"`);
  }
  for (const i of m.ui?.menu ?? []) {
    if (i.permission !== undefined && !perms.has(i.permission)) out.push(`ui menu item "${i.key}" names undeclared permission "${i.permission}"`);
  }
  return out;
}

