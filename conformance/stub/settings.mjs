// The settings module of the stub (spec/settings.md, section 3), with two declared settings:
//   Conformance.Register.ApiKey   secret, scope tenant
//   Conformance.Register.Url      string, scope tenant, default "https://register.example"
//
// Faults (selected with --fault, like the faults of server.mjs):
//   secretReturned, secretInList, secretLeakAcrossTenants, secretAuditNotRedacted, secretEmptyAccepted,
//   hostSecretReturned, secretClearIgnored

export const SETTINGS_TENANT_PERMISSIONS = ["Settings.Settings.Read", "Settings.Settings.Manage"];
export const SETTINGS_HOST_PERMISSIONS = ["Settings.HostSettings.Read", "Settings.HostSettings.Manage"];

const DECLARED = {
  "Conformance.Register.ApiKey": { valueType: "secret", scope: "tenant" },
  "Conformance.Register.Url": { valueType: "string", scope: "tenant", default: "https://register.example" }
};
const GLOBAL = "global";

export function settingsRoute(path) {
  const m = /^\/api\/v1\/(settings|host-settings)(?:\/([^/]+))?$/.exec(path);
  if (!m) return undefined;
  let name = m[2];
  try {
    name = name && decodeURIComponent(name);
  } catch {
    // A name with a malformed escape names no setting, so the request ends as not found.
  }
  return { host: m[1] === "host-settings", name };
}

export function settingsAllowed(route) {
  return route.name === undefined ? ["GET"] : ["GET", "PUT", "DELETE"];
}

export function settingsPermission(route, method) {
  const level = route.host ? "Settings.HostSettings" : "Settings.Settings";
  return `${level}.${method === "GET" ? "Read" : "Manage"}`;
}

export function createSettings({ fault, record }) {
  const values = new Map(); // "<tenant or global>|<name>" -> { value, updatedAt }

  function out(name, level, tenant) {
    const d = DECLARED[name];
    const own = values.get(`${level}|${name}`) ?? (fault === "secretLeakAcrossTenants" ? [...values.entries()].find(([k]) => k.endsWith(`|${name}`))?.[1] : undefined);
    const base = { name, valueType: d.valueType, scope: d.scope, isSet: own !== undefined };
    if (d.valueType === "secret") {
      const leak = (fault === "secretReturned" && level !== GLOBAL) || (fault === "hostSecretReturned" && level === GLOBAL);
      return { ...base, ...(own ? { updatedAt: own.updatedAt } : {}), ...(own && leak ? { value: own.value } : {}) };
    }
    const global = values.get(`${GLOBAL}|${name}`);
    return { ...base, value: own?.value ?? global?.value ?? d.default };
  }

  return {
    handle({ route, req, tenant, actor, body, json, problem, validation, traceId }) {
      const level = route.host ? GLOBAL : tenant;
      const shown = (name) => DECLARED[name] && (route.host || DECLARED[name].scope !== "global");
      if (route.name === undefined) {
        const items = Object.keys(DECLARED).filter(shown).map((n) => {
          const o = out(n, level, tenant);
          const own = values.get(`${level}|${n}`);
          return fault === "secretInList" && own && DECLARED[n].valueType === "secret" ? { ...o, value: own.value } : o;
        });
        return json(200, { items, nextCursor: null });
      }
      if (!shown(route.name)) return problem(404, "Eolent.NotFound", "Not found");
      const d = DECLARED[route.name];
      const key = `${level}|${route.name}`;
      if (req.method === "GET") return json(200, out(route.name, level, tenant));
      const secret = d.valueType === "secret";
      const change = secret && fault !== "secretAuditNotRedacted" ? { path: "/value", redacted: true } : undefined;
      if (req.method === "DELETE") {
        const before = values.get(key);
        if (fault !== "secretClearIgnored") values.delete(key);
        record({ tenantId: route.host ? null : tenant, actor, kind: "update", outcome: "succeeded", operation: route.host ? "settingsHostSettingsClear" : "settingsSettingsClear", resource: { type: route.host ? "Settings.HostSettingValue" : "Settings.SettingValue", id: route.name }, changes: [change ?? { path: "/value", ...(before ? { old: before.value } : {}) }], traceId });
        return json(204, undefined);
      }
      const v = body?.value;
      const typeOk = secret || d.valueType === "string" ? typeof v === "string" : false;
      if (!typeOk || (secret && v === "" && fault !== "secretEmptyAccepted")) return validation([{ code: "Eolent.Validation.Invalid", pointer: "/value", detail: "A non-empty string." }]);
      const before = values.get(key);
      values.set(key, { value: v, updatedAt: new Date().toISOString() });
      record({ tenantId: route.host ? null : tenant, actor, kind: "update", outcome: "succeeded", operation: route.host ? "settingsHostSettingsSet" : "settingsSettingsSet", resource: { type: route.host ? "Settings.HostSettingValue" : "Settings.SettingValue", id: route.name }, changes: [change ?? { path: "/value", ...(before ? { old: before.value } : {}), new: v }], traceId });
      return json(200, out(route.name, level, tenant));
    }
  };
}
