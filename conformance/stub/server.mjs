// A minimal stub of an Eolent backend, used only to prove the conformance runner itself.
// It implements just enough of the specification for the conformance categories (tenancy isolation, problem
// details, permissions, API conventions, localization, audit, bound tenant, imported entities,
// assignments from groups, external grants, jobs, secret settings and webhooks) and can be told to break one rule on purpose, so the runner can be
// shown to fail.
//
//   node conformance/stub/server.mjs [--port 8080] [--fault <name>] [--single] [--permission-service <url>]
//                                    [--webhook-allow <host:port>]... [--local-roles]
//
// --local-roles makes the stub keep its roles itself: an invitation that names roles is checked instead of refused.
//
// --mail-smtp <host:port> is the suite's mail catcher (conformance/mail-catcher): without it the stub has no mail endpoint.
// --webhook-allow exempts an address from the check of private webhook targets, for the suite's webhook receiver.
//
// With --single the stub is a single deployment (spec/tenancy.md, section 2a): tenant A is the built-in tenant, a
// token without tenant_id acts in it, a token naming another tenant is refused with 401, X-Eolent-Tenant is ignored and
// the host operation GET /api/v1/tenants is not served.
//
// Like a deployment's own test token issuer, it issues tokens with a groups claim at POST /conformance/group-tokens
// (lib/groups.mjs describes the endpoint). The principal of token-external takes its grants from the permission
// service of conformance/permission-service at --permission-service; the identity operations POST /api/v1/roles and
// POST /api/v1/users behave as in a deployment that takes its grants from an external source.
//
// Faults, by area:
//   tenancy:      crossTenantRead, crossTenantList, ignoreTenantHeader, nonUuidHeaderAccepted, unknownTenantNotMismatch,
//                 hostWithoutTenantAllowed, hostHeaderAllowed, hostUnknownTenantNotFound
//   problems:     wrongProblemType, noCacheControl, noWwwAuthenticate, no405Allow, noMalformedItem, acceptsEmptyBody,
//                 ignoreUnknownFilter
//   permissions:  noPermissionCheck, accessCacheable
//   conventions:  ignoreCursor, noLimitValidation, noTotalCount, noEtag, noIfMatchRequired, idempotencyIgnored
//   localization: noContentLanguage, wrongResourcesCulture
//   audit:        noAudit, noDeniedAudit, noSwitchAudit, auditLeakAcrossTenants, auditWritable, wrongTraceId
//   groups:       groupsIgnored, groupsNoRemoval, groupsAbsentRemoves, groupsOlderTokenWins, groupsLastAdminKept,
//                 groupsHandAssignmentRemoved, groupsHostFromTenant, groupsNoAudit, groupsNoAdministratorReport,
//                 groupsUnmappedNotRecorded, groupsNoClaimNotCounted, groupsReportToTenants
//   external:     externalNot409, external409BeforeForbidden, externalInvitationWithoutRoles409,
//                 externalRemovalIgnored, externalOutagePasses, externalNoAllowedTime, externalEveryoneCallsSource
//   shop:         see shop.mjs (the imported module, bound to tenant A)
//   records:      see records.mjs (records over several tables, and the read-only entity)
//   described:    describedValueRequired
//   mode:         wrongTenancyMode; with --single: singleNoClaimRefused, singleForeignClaimAccepted, singleHeaderHonoured,
//                 singleHostOnlyServed, singlePublicForeignClaimRefused
//   jobs:         see jobs.mjs (the jobs module and its conformance jobs)
//   settings:     see settings.mjs (the settings module, with a secret setting)
//   webhooks:     see webhooks.mjs (subscriptions, signed deliveries and an incoming endpoint)
//   files:        see files.mjs (files on a widget)
//   roles:        see roles.mjs (with --local-roles: the roles list and the built-in Everyone role)
//   everyone:     GET /api/v1/user-lookup answers 200 with no people to any active user, standing in for a permission that the Everyone
//                 role holds: it never asks the external grant source (the full lookup is people.mjs)

import { createServer } from "node:http";
import { randomUUID, randomBytes, createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { createRecords, recordRoute, recordAllowed, recordPermission, recordPaths, RECORD_PERMISSIONS } from "./records.mjs";
import { createShop, shopRoute, shopAllowed, shopPermission, SHOP_PERMISSIONS } from "./shop.mjs";
import { createKafka, KAFKA_TOPICS } from "./kafka.mjs";
import { createJobs, jobsRoute, jobsAllowed, jobsPermission, JOBS_TENANT_PERMISSIONS, JOBS_HOST_PERMISSIONS } from "./jobs.mjs";
import { createSettings, settingsRoute, settingsAllowed, settingsPermission, SETTINGS_TENANT_PERMISSIONS, SETTINGS_HOST_PERMISSIONS } from "./settings.mjs";
import { createMail } from "./mail.mjs";
import { createRoles, rolesRoute, rolesAllowed } from "./roles.mjs";
import { createFiles, filesRoute, filesAllowed, filesPermission } from "./files.mjs";
import { createWebhooks, webhooksRoute, webhooksAllowed, webhooksPermission, incomingRoute, WEBHOOKS_TENANT_PERMISSIONS, WEBHOOKS_HOST_PERMISSIONS } from "./webhooks.mjs";

export const TENANT_A = "6b1f0f7e-3b0e-4b8c-8f6f-1a2d6f7c9e10";
export const TENANT_B = "c2d4e6f8-1a3b-4c5d-9e7f-0a1b2c3d4e5f";
// A third tenant, whose only administrator is the group member's assignment from groups.
export const TENANT_C = "d3e5f7a9-2b4c-4d6e-8f0a-1b2c3d4e5f60";

const ALL = ["Widgets.Widgets.Create", "Widgets.Widgets.Read", "Widgets.Widgets.Update", "Audit.AuditLogs.Read", "Identity.Roles.Manage", "Identity.Users.Invite", ...SHOP_PERMISSIONS, ...RECORD_PERMISSIONS, ...JOBS_TENANT_PERMISSIONS, ...SETTINGS_TENANT_PERMISSIONS, ...WEBHOOKS_TENANT_PERMISSIONS];

// Assignments from groups: the deployment's mapping of groups to roles, and what each role holds.
const GROUPS = {
  "conformance-readers": { scope: "tenant", role: "reader" },
  "conformance-admins": { scope: "tenant", role: "administrator" },
  "conformance-host-operators": { scope: "host", role: "tenantReader" }
};
const ROLES = { reader: ["Widgets.Widgets.Read"], administrator: ALL, tenantReader: ["Tenants.Tenants.Read"] };
const HAND_MEMBER = "conformance-hand-member"; // holds the reader role in tenant A by an assignment by hand

// The rules of a JSON field (spec/api-conventions.md section 4): the code of the item, or undefined.
export const JSON_MAX_LENGTH = 5000; // resource.jsonField.maxLength of the fixtures this stub is run with (example, example-shop, example-single)
const holdsNul = (v) => typeof v === "string" ? v.includes("\0") : v !== null && typeof v === "object" && Object.entries(v).some(([k, x]) => holdsNul(k) || holdsNul(x));

function badJson(value, fault) {
  if (value === null) return undefined;
  if ((typeof value !== "object" || Array.isArray(value)) && fault !== "jsonFieldAnyType") return "Eolent.Validation.Invalid";
  const text = JSON.stringify(value);
  if (holdsNul(value) && fault !== "jsonFieldNul") return "Eolent.Validation.Invalid";
  // Characters are code points, as for a text: a character outside the basic plane is one, not two.
  return [...text].length > JSON_MAX_LENGTH && fault !== "jsonFieldNoLimit" ? "Eolent.Validation.TooLong" : undefined;
}

// Grants from an external source: the mapping of the source's resources and verbs to permissions.
const EXTERNAL = [{ resource: "widgets", verb: "create", permission: "Widgets.Widgets.Create" }];
// token -> principal. A tenant of null is a host principal; "switch" means it holds the tenant-switching permission.
export const TOKENS = {
  "token-a": { id: "2c4e6a80-1f3b-4d5c-8e7a-9b0c1d2e3f40", tenant: TENANT_A, permissions: ALL },
  "token-b": { id: "3d5f7b91-2a4c-4e6d-9f8b-0c1d2e3f4051", tenant: TENANT_B, permissions: ALL },
  "token-a-limited": { id: "4e608ca2-3b5d-4f7e-8a9c-1d2e3f405162", tenant: TENANT_A, permissions: ["Jobs.Runs.Read"] },
  // Host principals hold host permissions only (spec/permissions.md), never the collection's or the audit log's.
  "token-host": { id: "5f719db3-4c6e-408f-9bad-2e3f40516273", tenant: null, level: "host", permissions: ["Tenants.Tenants.Read", "Identity.GroupMapping.Read", ...JOBS_HOST_PERMISSIONS, ...SETTINGS_HOST_PERMISSIONS, ...WEBHOOKS_HOST_PERMISSIONS] },
  "token-host-switch": { id: "60822ec4-5d7f-4190-8cbe-3f4051627384", tenant: null, level: "host", switch: true, permissions: ["Tenants.Tenants.Switch"] },
  // A user of tenant A whose grants come from the permission service.
  "token-external": { id: "71933fd5-6e80-41a1-9dcf-405162738495", tenant: TENANT_A, external: "conformance-external-member", permissions: [] },
  // Single deployments only: a user of the built-in tenant whose token has no tenant_id, and a token naming a tenant
  // the deployment does not have. In a multi deployment a token without tenant_id is a host principal's.
  "token-no-claim": { id: "82a4405e-7f91-42b2-8ed0-516273849506", tenant: null, noClaim: true, permissions: ALL },
  "token-other-claim": { id: "93b5516f-80a2-43c3-9fe1-627384950617", tenant: "e4f6a8b0-3c5d-4e7f-901b-2c3d4e5f6071", permissions: ALL }
};

const uuidRe = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const messages = {
  en: { "Eolent.NotFound.Title": "Not found", "Eolent.Validation.Title": "The request is not valid" },
  cs: { "Eolent.NotFound.Title": "Nenalezeno", "Eolent.Validation.Title": "Požadavek není platný" },
  de: { "Eolent.NotFound.Title": "Nicht gefunden", "Eolent.Validation.Title": "Die Anfrage ist ungültig" },
  es: { "Eolent.NotFound.Title": "No encontrado", "Eolent.Validation.Title": "La solicitud no es válida" },
  fr: { "Eolent.NotFound.Title": "Introuvable", "Eolent.Validation.Title": "La requête n’est pas valide" },
  it: { "Eolent.NotFound.Title": "Non trovato", "Eolent.Validation.Title": "La richiesta non è valida" },
  "pt-br": { "Eolent.NotFound.Title": "Não encontrado", "Eolent.Validation.Title": "A requisição não é válida" },
  pl: { "Eolent.NotFound.Title": "Nie znaleziono", "Eolent.Validation.Title": "Żądanie jest nieprawidłowe" },
  nl: { "Eolent.NotFound.Title": "Niet gevonden", "Eolent.Validation.Title": "Het verzoek is niet geldig" },
  sk: { "Eolent.NotFound.Title": "Nenájdené", "Eolent.Validation.Title": "Požiadavka nie je platná" },
  ja: { "Eolent.NotFound.Title": "見つかりません", "Eolent.Validation.Title": "リクエストが無効です" },
  "zh-hans": { "Eolent.NotFound.Title": "未找到", "Eolent.Validation.Title": "请求无效" }
};

/** The culture of the stub's messages for a language tag: the tag tried whole and then without its last subtag, longest first (`pt-br-xx`, `pt-br`, `pt`), else English. The keys of `messages` are lower case; the match is case-insensitive. */
function resolveCulture(tag) {
  for (let t = tag.toLowerCase(); t; t = t.includes("-") ? t.slice(0, t.lastIndexOf("-")) : "") {
    if (Object.hasOwn(messages, t)) return t;
  }
  return "en";
}

export function createStub({ fault, single = false, auditDelayMs = 150, permissionServiceUrl, webhookAllow = [], localRoles = false, mailSmtp } = {}) {
  const widgets = []; // { id, tenantId, name, version }
  const kafka = createKafka({ fault, tenantA: TENANT_A, createWidget: (tenantId, name) => widgets.push({ id: randomUUID(), tenantId, name, version: "1" }), addEntry: (tenantId, key) => jobs.handled(tenantId, "Kafka.Messages.Handle", key) });
  const audit = []; // entries
  const idempotency = new Map(); // key -> { hash, status, body }
  const issued = new Map(); // token with a groups claim -> its payload
  const assignments = new Map(); // "<tenant or host>|<subject>" -> { iat, external: Set of roles, hand: Set of roles }
  const allowedOnce = new Set(); // externalRemovalIgnored: what the source ever allowed
  const sightings = new Map(); // group name -> { tokens, lastSeenAt } (the report of the mapping)
  const noGroups = { count: 0, lastSeenAt: undefined }; // tokens without the groups claim
  const externalRows = new Map(); // "resource|verb" -> { answers, lastAllowedAt }
  const startedAt = new Date().toISOString();
  let lastIssuedAt = 0;

  const stateOf = (tenant, subject) => {
    const key = `${tenant ?? "host"}|${subject}`;
    if (!assignments.has(key)) {
      const hand = new Set(tenant === TENANT_A && subject === HAND_MEMBER ? ["reader"] : []);
      assignments.set(key, { iat: -Infinity, external: new Set(), hand });
    }
    return assignments.get(key);
  };

  // Reconciles the external assignments of a token's principal with its groups (spec/permissions.md, section 2).
  function reconcile(p, traceId) {
    if (p.groups === undefined && fault !== "groupsAbsentRemoves") return;
    const st = stateOf(p.tenant, p.sub);
    if (p.iat <= st.iat && fault !== "groupsOlderTokenWins") return;
    st.iat = Math.max(st.iat, p.iat);
    if (fault === "groupsIgnored") return;
    const groups = p.groups ?? [];
    const scope = p.tenant === null ? "host" : "tenant";
    const wanted = new Set(groups.filter((x) => GROUPS[x]?.scope === scope).map((x) => GROUPS[x].role));
    if (fault === "groupsHostFromTenant" && scope === "tenant") {
      for (const x of groups) if (GROUPS[x]?.scope === "host") stateOf(null, p.sub).external.add(GROUPS[x].role);
    }
    const added = [...wanted].filter((r) => !st.external.has(r) && !st.hand.has(r));
    const held = fault === "groupsHandAssignmentRemoved" ? new Set([...st.external, ...st.hand]) : st.external;
    let removed = [...held].filter((r) => !wanted.has(r));
    if (fault === "groupsNoRemoval") removed = [];
    if (fault === "groupsLastAdminKept") removed = removed.filter((r) => r !== "administrator");
    for (const r of added) st.external.add(r);
    for (const r of removed) {
      st.external.delete(r);
      st.hand.delete(r);
    }
    if ((added.length || removed.length) && fault !== "groupsNoAudit") {
      record({ tenantId: p.tenant, actor: { type: "system", "x-component": "conformance-stub", "x-group": groups.filter((x) => GROUPS[x]).sort().join(",") }, kind: "update", outcome: "succeeded", resource: { type: "Identity.RoleAssignment" }, traceId });
    }
  }

  // The principal of a token with a groups claim: what it holds is its assignments, by hand and from groups.
  function groupPrincipal(p) {
    const st = stateOf(p.tenant, p.sub);
    const permissions = [...st.external, ...st.hand].flatMap((r) => ROLES[r]);
    const id = createHash("sha1").update(`${p.tenant}|${p.sub}`).digest("hex").replace(/^(.{8})(.{4}).(.{3}).(.{3})(.{12}).*$/, "$1-$2-4$3-8$4-$5");
    return { id, tenant: p.tenant, ...(p.tenant === null ? { level: "host" } : {}), permissions };
  }

  // The permissions of a principal whose grants come from the permission service; null when it cannot answer.
  async function fromSource(subject) {
    const permissions = [];
    for (const row of EXTERNAL) {
      let allowed;
      try {
        const q = new URLSearchParams({ subject, tenant: TENANT_A, resource: row.resource, verb: row.verb });
        const res = await fetch(`${permissionServiceUrl}/check?${q}`, { signal: AbortSignal.timeout(2000) });
        if (!res.ok) throw new Error(`the permission service answered ${res.status}`);
        allowed = (await res.json()).allowed === true;
      } catch {
        if (fault !== "externalOutagePasses") return null;
        allowed = true;
      }
      const seen = externalRows.get(`${row.resource}|${row.verb}`) ?? { answers: 0, lastAllowedAt: undefined };
      seen.answers++;
      if (allowed && fault !== "externalNoAllowedTime") seen.lastAllowedAt = new Date().toISOString();
      externalRows.set(`${row.resource}|${row.verb}`, seen);
      if (allowed) allowedOnce.add(row.permission);
      if (allowed || (fault === "externalRemovalIgnored" && allowedOnce.has(row.permission))) permissions.push(row.permission);
    }
    return permissions;
  }
  const shop = createShop({ fault, boundTenant: TENANT_A });
  const records = createRecords({ fault, boundTenant: TENANT_A, record: (entry) => record(entry) });
  const jobs = createJobs({ fault, record: (entry) => record(entry) });
  const settings = createSettings({ fault, record: (entry) => record(entry) });
  const rolesStore = createRoles({ fault });
  const mail = createMail({ fault, smtp: mailSmtp });
  const files = createFiles({ fault, record: (entry) => record(entry) });
  const webhooks = createWebhooks({
    fault,
    allowAddresses: webhookAllow,
    createWidget: (tenantId, name) => widgets.push({ id: randomUUID(), tenantId, name, version: "1" })
  });

  function record(entry) {
    if (fault === "noAudit") return;
    const e = { id: randomUUID(), occurredAt: new Date().toISOString(), ...entry };
    setTimeout(() => audit.push(e), auditDelayMs); // asynchronous: the entry appears later
  }

  return createServer((req, res) => {
    const url = new URL(req.url, "http://stub");
    const traceHeader = /^00-([0-9a-f]{32})-/.exec(req.headers.traceparent ?? "")?.[1];
    const traceId = traceHeader ?? randomBytes(16).toString("hex");
    // The first language tag of Accept-Language, tried whole and then without its last subtag, longest first (pt-br-xx, pt-br, pt), else English.
    const culture = resolveCulture(/^\s*([a-z]{2,3}(?:-[a-z0-9]+)*)/i.exec(req.headers["accept-language"] ?? "")?.[1] ?? "");

    const problem = (status, code, title, extra = {}, headers = {}) => {
      const type = fault === "wrongProblemType" ? `urn:example:${code}` : `urn:eolent:error:${code}`;
      const cache = fault === "noCacheControl" ? {} : { "cache-control": "no-store" };
      const localized = messages[culture][`${code}.Title`] ?? title;
      const language = fault === "noContentLanguage" ? {} : { "content-language": culture };
      res.writeHead(status, { "content-type": "application/problem+json", ...cache, ...language, ...headers });
      res.end(JSON.stringify({ type, title: localized, status, code, traceId: fault === "wrongTraceId" ? randomBytes(16).toString("hex") : traceId, ...extra }));
    };
    const json = (status, body, headers = {}) => {
      res.writeHead(status, { "content-type": "application/json", ...headers });
      res.end(JSON.stringify(body));
    };
    const validation = (errors) => problem(400, "Eolent.Validation", "The request is not valid", { errors });

    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", async () => {
      const path = url.pathname;
      const collection = path === "/api/v1/widgets";
      const item = /^\/api\/v1\/widgets\/([^/]+)$/.exec(path);
      const access = path === "/api/v1/me/access";
      const auditList = path === "/api/v1/audit-logs";
      const auditItem = /^\/api\/v1\/audit-logs\/([^/]+)$/.exec(path);
      const resources = /^\/api\/v1\/localization\/resources\/([^/]+)$/.exec(path);
      // A host operation: a single deployment has no host principals and does not serve it.
      const tenantsList = path === "/api/v1/tenants" && (!single || fault === "singleHostOnlyServed");
      // A host operation: the report of the mapping of groups (and of external grants) to roles.
      const mappingReport = path === "/api/v1/group-mapping" && !single;
      const tenantItem = !single && /^\/api\/v1\/tenants\/([^/]+)$/.exec(path)?.[1];
      // With --local-roles the stub keeps its roles itself (roles.mjs); otherwise only the fake POST of external grants exists.
      const rolesPath = localRoles ? rolesRoute(path) : undefined;
      const roles = path === "/api/v1/roles" && !rolesPath;
      const users = path === "/api/v1/users";
      const everyonePath = path === "/api/v1/user-lookup";

      // The test token issuer's endpoint for tokens with a groups claim (lib/groups.mjs). Its iat only grows, so a
      // runner never waits for the next second.
      if (path === "/conformance/group-tokens" && req.method === "POST") {
        let b;
        try {
          b = JSON.parse(Buffer.concat(chunks).toString("utf8"));
        } catch {
          return json(400, { error: "not JSON" });
        }
        if (typeof b?.subject !== "string" || ![TENANT_A, TENANT_B, TENANT_C, null].includes(b.tenantId ?? null)) return json(400, { error: "unknown subject or tenant" });
        lastIssuedAt = Math.max(Math.floor(Date.now() / 1000), lastIssuedAt + 1);
        const payload = { sub: b.subject, tenant: b.tenantId ?? null, iat: lastIssuedAt, ...("groups" in b ? { groups: b.groups } : {}) };
        const part = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
        const claims = { sub: payload.sub, ...(payload.tenant ? { tenant_id: payload.tenant } : {}), iat: payload.iat, exp: payload.iat + 60, ...("groups" in payload ? { groups: payload.groups } : {}) };
        const token = `${part({ alg: "none", typ: "JWT" })}.${part(claims)}.${randomBytes(8).toString("hex")}`;
        issued.set(token, payload);
        return json(200, { token });
      }

      // The description of the stub's settings operations (the category "described responses"): served without authentication
      // like the real one. The fault describedValueRequired lists `value` as required of a setting, which a secret never has.
      if (path === "/openapi/v1.json" && req.method === "GET") {
        const setting = { type: "object", required: ["name", "valueType", "scope", "isSet", ...(fault === "describedValueRequired" ? ["value"] : [])], properties: { name: { type: "string" }, valueType: { type: "string" }, scope: { type: "string" }, value: true, isSet: { type: "boolean" }, updatedAt: { type: ["string", "null"], format: "date-time" } } };
        const ok = (schema) => ({ get: { responses: { 200: { content: { "application/json": { schema } } } } } });
        // The list of widgets describes items without the long text. The fault longTextSchemaInList describes it anyway.
        const widgetItem = { type: "object", properties: { id: { type: "string" }, name: { type: "string" }, code: { type: ["string", "null"] }, ...(fault === "longTextSchemaInList" ? { notes: { type: ["string", "null"] } } : {}) } };
        return json(200, { openapi: "3.1.0", paths: { "/api/v1/widgets": ok({ type: "object", properties: { items: { type: "array", items: widgetItem }, nextCursor: { type: ["string", "null"] } } }), "/api/v1/settings": ok({ type: "object", required: ["items", "nextCursor"], properties: { items: { type: "array", items: { $ref: "#/components/schemas/SettingResponse" } }, nextCursor: { type: ["string", "null"] } } }), "/api/v1/settings/{settingName}": ok({ $ref: "#/components/schemas/SettingResponse" }), ...recordPaths(fault) }, components: { schemas: { SettingResponse: setting } } });
      }

      // The incoming-webhook endpoint: outside the user API's authentication (spec/events.md, section 10).
      const incoming = incomingRoute(path);
      if (incoming && req.method === "POST") return webhooks.incoming({ segment: incoming, req, raw: Buffer.concat(chunks), json, problem });

      const shopPath = shopRoute(path);
      const recordsPath = recordRoute(path);
      const webhooksPath = webhooksRoute(path);
      const jobsPath = jobsRoute(path);
      const mailPath = path === "/conformance/mail" && mailSmtp !== undefined;
      const settingsPath = settingsRoute(path);
      const filesPath = filesRoute(path);

      // Stub only: a direct SQL write to the shop's tables, sent by stub/sql.mjs (EOLENT_SQL_COMMAND).
      // The topics of the kafka stub, for kafka-cli.mjs.
      const stubTopic = /^\/__stub\/kafka\/([^/]+)$/.exec(path);
      if (stubTopic) {
        const name = decodeURIComponent(stubTopic[1]);
        if (!Object.values(KAFKA_TOPICS).includes(name)) return problem(404, "Eolent.NotFound", "Not found");
        if (req.method === "GET") return json(200, kafka.read(name));
        kafka.write(name, url.searchParams.get("key"), Buffer.concat(chunks).toString("utf8"));
        return json(200, {});
      }
      if (path === "/__stub/sql" && req.method === "POST") {
        const statement = Buffer.concat(chunks).toString("utf8");
        const ok = shop.sql(statement) || records.sql(statement);
        res.writeHead(ok ? 204 : 400);
        return res.end();
      }

      // The public localization operation: no authentication, no tenant.
      if (resources) {
        // The fault: a single deployment that refuses another tenant's token even here, where no caller is needed.
        if (single && fault === "singlePublicForeignClaimRefused") {
          const named = TOKENS[/^Bearer (.+)$/.exec(req.headers.authorization ?? "")?.[1]]?.tenant;
          if (named && named !== TENANT_A) return problem(401, "Eolent.Unauthenticated", "Authentication required", {}, { "www-authenticate": "Bearer" });
        }
        if (req.method !== "GET") return problem(405, "Eolent.MethodNotAllowed", "Method not allowed", {}, { allow: "GET" });
        let tag;
        try {
          tag = decodeURIComponent(resources[1]);
        } catch {
          return validation([{ code: "Eolent.Validation.Invalid", parameter: "culture", detail: "Not a culture tag." }]);
        }
        if (!/^[A-Za-z]{2,3}(-[A-Za-z0-9]+)*$/.test(tag)) {
          return validation([{ code: "Eolent.Validation.Invalid", parameter: "culture", detail: "Not a culture tag." }]);
        }
        const lower = tag.toLowerCase();
        let resolved = resolveCulture(lower);
        if (fault === "wrongResourcesCulture") resolved = "en";
        const body = { culture: resolved, messages: messages[resolved] };
        return json(200, body, {
          "content-language": resolved,
          etag: `"${createHash("sha1").update(JSON.stringify(body)).digest("hex").slice(0, 12)}"`,
          "cache-control": "public, max-age=300"
        });
      }

      if (!collection && !item && !access && !auditList && !auditItem && !tenantsList && !tenantItem && !mappingReport && !roles && !rolesPath && !users && !everyonePath && !shopPath && !recordsPath && !jobsPath && !settingsPath && !webhooksPath && !mailPath && !filesPath) return problem(404, "Eolent.NotFound", "Not found");
      const allowed = everyonePath ? ["GET"] : rolesPath ? rolesAllowed(rolesPath) : filesPath ? filesAllowed(filesPath) : mailPath ? ["POST"] : shopPath ? shopAllowed(shopPath) : recordsPath ? recordAllowed(recordsPath, fault) : jobsPath ? jobsAllowed(jobsPath) : settingsPath ? settingsAllowed(settingsPath) : webhooksPath ? webhooksAllowed(webhooksPath) : collection ? ["GET", "POST"] : item ? ["GET", "PATCH", "DELETE"] : auditList ? (fault === "auditWritable" ? ["GET", "POST"] : ["GET"]) : roles || users ? ["POST"] : ["GET"];
      if (!allowed.includes(req.method)) {
        return problem(405, "Eolent.MethodNotAllowed", "Method not allowed", {}, fault === "no405Allow" ? {} : { allow: allowed.join(", ") });
      }

      // Authentication
      const token = /^Bearer (.+)$/.exec(req.headers.authorization ?? "")?.[1];
      const grouped = token ? issued.get(token) : undefined;
      if (grouped) {
        // The report of the mapping records what tokens carried (spec/permissions.md, section 2, Checking the mapping).
        const at = new Date().toISOString();
        if (grouped.groups === undefined) {
          if (fault !== "groupsNoClaimNotCounted") Object.assign(noGroups, { count: noGroups.count + 1, lastSeenAt: at });
        } else {
          for (const name of grouped.groups) {
            if (!GROUPS[name] && fault === "groupsUnmappedNotRecorded") continue;
            const seen = sightings.get(name) ?? { tokens: 0, lastSeenAt: at };
            sightings.set(name, { tokens: seen.tokens + 1, lastSeenAt: at });
          }
        }
        reconcile(grouped, traceId);
      }
      let principal = token ? (TOKENS[token] ?? (grouped && groupPrincipal(grouped))) : undefined;
      if (!principal) {
        const headers = fault === "noWwwAuthenticate" ? {} : { "www-authenticate": "Bearer" };
        return problem(401, "Eolent.Unauthenticated", "Authentication required", {}, headers);
      }
      // A permission of the Everyone role is answered locally: the external source is not asked, so its outage does not block it.
      if (everyonePath) {
        if (principal.external && fault === "externalEveryoneCallsSource" && (permissionServiceUrl ? await fromSource(principal.external) : null) === null) return problem(503, "Eolent.Unavailable", "Service unavailable", {}, { "retry-after": "2" });
        if (principal.tenant === null && !single) return problem(403, "Eolent.Forbidden", "Forbidden");
        return json(200, { items: [], nextCursor: null });
      }
      if (principal.external) {
        const permissions = permissionServiceUrl ? await fromSource(principal.external) : null;
        if (permissions === null) return problem(503, "Eolent.Unavailable", "Service unavailable", {}, { "retry-after": "2" });
        principal = { ...principal, permissions };
      }

      // The report of the mapping (tenancy none): only a host principal with the host permission.
      if (mappingReport) {
        if (fault !== "groupsReportToTenants" && (principal.tenant !== null || !principal.permissions.includes("Identity.GroupMapping.Read"))) return problem(403, "Eolent.Forbidden", "Forbidden");
        const holders = (role) => [...assignments.values()].filter((st) => st.external.has(role)).length;
        const allUnmapped = [...sightings].filter(([name]) => !GROUPS[name]).sort((a, b) => (a[1].lastSeenAt < b[1].lastSeenAt ? 1 : -1));
        const unmapped = allUnmapped.slice(0, 200);
        return json(200, {
          since: startedAt,
          windowDays: 90,
          rows: Object.entries(GROUPS).map(([group, g]) => ({ group, role: g.role, scope: g.scope, holders: holders(g.role), ...(g.scope === "tenant" ? { tenantsWithoutRole: 0 } : {}), ...(sightings.has(group) ? { lastSeenAt: sightings.get(group).lastSeenAt } : {}) })),
          unmappedGroups: unmapped.map(([name, v]) => ({ name, tokens: v.tokens, lastSeenAt: v.lastSeenAt })),
          unmappedTruncated: allUnmapped.length > 200,
          tokensWithoutGroups: { claim: "groups", count: noGroups.count, ...(noGroups.lastSeenAt ? { lastSeenAt: noGroups.lastSeenAt } : {}) },
          ...(permissionServiceUrl ? { externalGrants: EXTERNAL.map((row) => ({ resource: row.resource, verb: row.verb, scope: "tenant", grants: [row.permission], answers: externalRows.get(`${row.resource}|${row.verb}`)?.answers ?? 0, ...(externalRows.get(`${row.resource}|${row.verb}`)?.lastAllowedAt ? { lastAllowedAt: externalRows.get(`${row.resource}|${row.verb}`).lastAllowedAt } : {}) })) } : {})
        });
      }

      // One tenant, with the report of its administrator (spec/permissions.md, section 2).
      if (tenantItem) {
        if (principal.tenant !== null || !principal.permissions.includes("Tenants.Tenants.Read")) return problem(403, "Eolent.Forbidden", "Forbidden");
        if (![TENANT_A, TENANT_B, TENANT_C].includes(tenantItem)) return problem(404, "Eolent.NotFound", "Not found");
        const held = [...assignments].some(([key, st]) => key.startsWith(`${tenantItem}|`) && [...st.external, ...st.hand].includes("administrator"));
        // Tenants A and B have the principals of the fixtures' tokens as their administrators.
        const administrator = held || tenantItem !== TENANT_C ? "active" : "none";
        return json(200, { id: tenantItem, status: "active", ...(fault === "groupsNoAdministratorReport" ? {} : { administrator }) });
      }

      // A host operation (tenancy none): only a host principal with the host permission.
      if (tenantsList) {
        if (principal.tenant !== null || !principal.permissions.includes("Tenants.Tenants.Read")) return problem(403, "Eolent.Forbidden", "Forbidden");
        return json(200, { items: [], nextCursor: null });
      }
      const actor = { type: "user", id: principal.id, ...(principal.level ? { level: principal.level } : {}) };
      const kindOf = req.method === "POST" ? "create" : req.method === "PATCH" ? "update" : req.method === "DELETE" ? "delete" : "read";
      const parsedBody = () => {
        try {
          return JSON.parse(Buffer.concat(chunks).toString("utf8"));
        } catch {
          return undefined;
        }
      };

      // The host operations of the jobs module (tenancy none): only a host principal with the host permission.
      // A single deployment has no host principals and does not offer host operations (spec/tenancy.md, section 2a).
      if ((jobsPath?.host || settingsPath?.host || webhooksPath?.host) && single && fault !== "singleHostOnlyServed") return problem(404, "Eolent.NotFound", "Not found");
      if (jobsPath?.host) {
        if (principal.tenant !== null || !principal.permissions.includes(jobsPermission(jobsPath, req.method))) return problem(403, "Eolent.Forbidden", "Forbidden");
        return jobs.handle({ route: jobsPath, req, query: url.searchParams, tenant: null, principal, actor, body: parsedBody(), json, problem, validation });
      }
      // The host operations of the webhooks module (tenancy none), likewise.
      if (webhooksPath?.host) {
        if (principal.tenant !== null || !principal.permissions.includes(webhooksPermission(webhooksPath))) return problem(403, "Eolent.Forbidden", "Forbidden");
        return webhooks.handle({ route: webhooksPath, req, owner: null, body: parsedBody(), json, problem, validation });
      }
      // The host operations of the settings module (tenancy none), likewise.
      if (settingsPath?.host) {
        if (principal.tenant !== null || !principal.permissions.includes(settingsPermission(settingsPath, req.method))) return problem(403, "Eolent.Forbidden", "Forbidden");
        return settings.handle({ route: settingsPath, req, tenant: null, actor, body: parsedBody(), json, problem, validation, traceId });
      }

      // Tenancy
      const header = req.headers["x-eolent-tenant"];
      const named = header && uuidRe.test(header) ? header.toLowerCase() : undefined;
      let tenant = principal.tenant;
      let switched = false;
      if (single) {
        // No tenant resolution: every caller is in the built-in tenant, and the header is ignored.
        if (tenant !== null && tenant !== TENANT_A && fault !== "singleForeignClaimAccepted") {
          return problem(401, "Eolent.Unauthenticated", "Authentication required", {}, { "www-authenticate": "Bearer" });
        }
        if (tenant === null && fault === "singleNoClaimRefused") return problem(400, "Eolent.TenantRequired", "A tenant is required");
        if (header !== undefined && named !== TENANT_A && fault === "singleHeaderHonoured") return problem(403, "Eolent.TenantMismatch", "Tenant mismatch");
        tenant = TENANT_A;
      } else if (header !== undefined && !uuidRe.test(header) && fault !== "nonUuidHeaderAccepted") {
        return validation([{ code: "Eolent.Validation.Invalid", parameter: "X-Eolent-Tenant", detail: "Must be a tenant id." }]);
      } else if (tenant === null) {
        if (header !== undefined && !principal.switch) {
          if (header !== undefined && fault === "hostUnknownTenantNotFound" && named !== TENANT_A && named !== TENANT_B) {
            return problem(404, "Eolent.TenantNotFound", "Tenant not found");
          }
          if (fault !== "hostHeaderAllowed") {
            if (fault !== "noDeniedAudit" && fault !== "noSwitchAudit") {
              const known = named === TENANT_A || named === TENANT_B ? named : null;
              setTimeout(() => record({ tenantId: known, actor, kind: "tenantSwitch", outcome: "denied", traceId }), 0);
            }
            return problem(403, "Eolent.Forbidden", "Forbidden");
          }
        }
        if (header === undefined && fault !== "hostWithoutTenantAllowed") {
          return problem(400, "Eolent.TenantRequired", "A tenant is required");
        }
        tenant = named ?? TENANT_A;
        switched = principal.switch === true;
      } else if (header !== undefined && named !== tenant && fault !== "ignoreTenantHeader") {
        if (fault === "unknownTenantNotMismatch" && named !== TENANT_B) return problem(404, "Eolent.TenantNotFound", "Tenant not found");
        return problem(403, "Eolent.TenantMismatch", "Tenant mismatch");
      }
      if (switched && fault !== "noSwitchAudit") {
        record({ tenantId: tenant, actor, kind: "tenantSwitch", outcome: "succeeded", traceId });
      }

      // Grants from an external source: the identity operations that would change roles answer 409 after the checks of
      // authentication, tenancy and the operation's permission, and so does an invitation that names roles.
      let identityBody;
      if (roles || users) {
        try {
          identityBody = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
        } catch {
          identityBody = {};
        }
      }
      // localRoles: the deployment keeps its grants itself, so an invitation that names roles is checked, not refused.
      const namedRoles = users && Array.isArray(identityBody?.roleIds) ? identityBody.roleIds : [];
      const managedWrite = roles || (users && (fault === "externalInvitationWithoutRoles409" || (!localRoles && namedRoles.length > 0)));
      if (managedWrite && fault === "external409BeforeForbidden") return problem(409, "Eolent.ExternallyManaged", "Managed externally");

      // Permissions
      const need = access ? undefined : rolesPath ? "Identity.Roles.Manage" : filesPath ? filesPermission(req.method) : jobsPath ? jobsPermission(jobsPath, req.method) : settingsPath ? settingsPermission(settingsPath, req.method) : webhooksPath ? webhooksPermission(webhooksPath) : roles ? "Identity.Roles.Manage" : users ? "Identity.Users.Invite" : shopPath ? shopPermission(shopPath, req.method) : recordsPath ? recordPermission(recordsPath, req.method, fault) : auditList || auditItem ? "Audit.AuditLogs.Read" : req.method === "POST" ? "Widgets.Widgets.Create" : req.method === "PATCH" || req.method === "DELETE" ? "Widgets.Widgets.Update" : "Widgets.Widgets.Read";
      const refused = need && (!principal.permissions.includes(need) || (shopPath && shop.createRefused(shopPath, req.method, tenant)) || (recordsPath && records.createRefused(recordsPath, req.method, tenant)));
      if (refused && fault !== "noPermissionCheck") {
        if (fault !== "noDeniedAudit") {
          record({ tenantId: tenant, actor, kind: auditList || auditItem ? "read" : kindOf, outcome: "denied", operation: auditList ? "auditAuditLogsList" : undefined, traceId });
        }
        return problem(403, "Eolent.Forbidden", "Forbidden");
      }

      if (rolesPath) return rolesStore.handle({ route: rolesPath, req, url, tenant, body: parsedBody(), json, problem, validation });

      if (roles || users) {
        if (users && localRoles) {
          // The stub has no roles, so every id named is unknown.
          if (fault === "emptyRoleId500" && namedRoles.includes("")) return problem(500, "Eolent.Internal", "Something went wrong");
          const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
          const code = (id) => (uuid.test(id) || fault === "invalidRoleIdAsUnknown" ? "Eolent.Validation.UnknownValue" : "Eolent.Validation.Invalid");
          if (namedRoles.length > 0 && fault !== "unknownRoleIdAccepted") return validation(namedRoles.map((id, i) => ({ code: code(id), pointer: `/roleIds/${i}` })));
        }
        if (managedWrite && fault !== "externalNot409") return problem(409, "Eolent.ExternallyManaged", "Managed externally");
        return json(201, { id: randomUUID(), ...(users ? { email: identityBody?.email } : {}) });
      }

      if (access) {
        const tenancy = single !== (fault === "wrongTenancyMode") ? "single" : "multi";
        return json(200, { tenantId: tenant, tenancy, permissions: shop.accessible([...new Set(principal.permissions)].sort(), tenant), features: {} }, {
          "cache-control": fault === "accessCacheable" ? "public, max-age=60" : "private, no-store"
        });
      }

      if (filesPath) {
        const widget = widgets.find((x) => x.id === filesPath.recordId && x.tenantId === tenant);
        return files.handle({ route: filesPath, req, raw: Buffer.concat(chunks), tenant, widget, actor, traceId, res, json, problem, validation });
      }
      if (mailPath) return mail.handle({ tenant, body: parsedBody(), json, validation });
      if (webhooksPath) return webhooks.handle({ route: webhooksPath, req, owner: tenant, body: parsedBody(), json, problem, validation });
      if (settingsPath) return settings.handle({ route: settingsPath, req, tenant, actor, body: parsedBody(), json, problem, validation, traceId });
      if (jobsPath) return jobs.handle({ route: jobsPath, req, query: url.searchParams, tenant, principal, actor, body: parsedBody(), json, problem, validation });

      if (recordsPath) return records.handle({ route: recordsPath, req, url, tenant, actor, traceId, body: parsedBody(), json, problem, validation });

      if (shopPath) {
        let body;
        if (req.method === "POST" || req.method === "PATCH") {
          try { body = JSON.parse(Buffer.concat(chunks).toString("utf8")); } catch { body = undefined; }
        }
        return shop.handle({ route: shopPath, req, url, tenant, body, json, problem, validation });
      }

      if (auditList || auditItem) {
        const visible = audit.filter((e) => e.tenantId === tenant || fault === "auditLeakAcrossTenants");
        if (auditItem) {
          const e = visible.find((x) => x.id === auditItem[1]);
          return e ? json(200, e) : problem(404, "Eolent.NotFound", "Not found");
        }
        if (req.method === "POST") return json(201, {});
        let items = visible;
        for (const [k, v] of url.searchParams) {
          const m = /^filter\[(.+)\]$/.exec(k);
          if (!m) continue;
          const get = (e) => m[1].split(".").reduce((o, p) => o?.[p], e);
          items = items.filter((e) => String(get(e)) === v);
        }
        items = [...items].sort((a, b) => b.occurredAt.localeCompare(a.occurredAt));
        return json(200, { items, nextCursor: null });
      }

      if (item) {
        const w = widgets.find((x) => x.id === item[1] && (x.tenantId === tenant || fault === "crossTenantRead"));
        if (!w) return problem(404, "Eolent.NotFound", "Not found");
        const etag = fault === "noEtag" ? {} : { etag: `"${w.version}"` };
        const notes = fault === "longTextCut" ? w.notes?.slice(0, 100) : w.notes;
        if (req.method === "GET") return json(200, { id: w.id, name: w.name, version: w.version, notes, code: w.code, attributes: w.attributes }, etag);
        // PATCH and DELETE with optimistic concurrency
        const match = req.headers["if-match"];
        if (match === undefined && fault !== "noIfMatchRequired") return problem(428, "Eolent.PreconditionRequired", "Precondition required");
        if (match !== undefined && match !== `"${w.version}"`) return problem(412, "Eolent.PreconditionFailed", "Precondition failed");
        if (req.method === "DELETE") {
          widgets.splice(widgets.indexOf(w), 1);
          files.recordDeleted(w.id, { tenant, actor, traceId });
          record({ tenantId: tenant, actor, kind: "delete", outcome: "succeeded", operation: "widgetsWidgetsDelete", resource: { type: "Widgets.Widget", id: w.id }, traceId });
          res.writeHead(204);
          return res.end();
        }
        let patch;
        try { patch = JSON.parse(Buffer.concat(chunks).toString("utf8")); } catch { return validation([{ code: "Eolent.Validation.Malformed", detail: "Not valid JSON." }]); }
        const before = w.name;
        // Everything is checked before anything is written: a refused request changes nothing.
        if (patch === null || typeof patch !== "object" || Array.isArray(patch)) return validation([{ code: "Eolent.Validation.Invalid", detail: "The body is not a JSON object." }]);
        const bad = patch.attributes === undefined ? undefined : badJson(patch.attributes, fault);
        if (bad) return validation([{ code: bad, pointer: "/attributes", detail: "The value is not accepted." }]);
        if (typeof patch.name === "string") w.name = patch.name;
        if (patch.attributes !== undefined) {
          // The fault merges into the stored object instead of replacing it.
          w.attributes = fault === "jsonFieldMerged" && patch.attributes !== null ? { ...w.attributes, ...patch.attributes } : (patch.attributes ?? undefined);
        }
        w.version = String(Number(w.version) + 1);
        record({ tenantId: tenant, actor, kind: "update", outcome: "succeeded", operation: "widgetsWidgetsUpdate", resource: { type: "Widgets.Widget", id: w.id }, changes: [{ path: "/name", old: before, new: w.name }], traceId });
        return json(200, { id: w.id, name: w.name, version: w.version }, fault === "noEtag" ? {} : { etag: `"${w.version}"` });
      }

      if (req.method === "GET") {
        const bad = [];
        for (const k of url.searchParams.keys()) if (k.startsWith("filter[") && k !== "filter[name]" && !(fault === "jsonFieldFilterable" && k === "filter[attributes]")) bad.push({ code: "Eolent.Validation.UnknownValue", parameter: k, detail: "Unsupported filter." });
        const sort = url.searchParams.get("sort");
        if (sort !== null && !["name", "-name", "code", "-code"].includes(sort)) bad.push({ code: "Eolent.Validation.UnknownValue", parameter: "sort", detail: "Unsupported sort." });
        const limitRaw = url.searchParams.get("limit");
        const limit = limitRaw === null ? 50 : Number(limitRaw);
        if (limitRaw !== null && fault !== "noLimitValidation" && !(Number.isInteger(limit) && limit >= 1 && limit <= 200)) {
          bad.push({ code: "Eolent.Validation.OutOfRange", parameter: "limit", detail: "Must be 1 to 200." });
        }
        if (bad.length && fault !== "ignoreUnknownFilter") return validation(bad);
        let items = widgets.filter((w) => w.tenantId === tenant || fault === "crossTenantList");
        const q = url.searchParams.get("q");
        if (q !== null) items = items.filter((w) => w.name.toLowerCase().includes(q.toLowerCase()));
        const name = url.searchParams.get("filter[name]");
        if (name !== null && !(q !== null && fault === "searchIgnoresFilter")) items = items.filter((w) => w.name === name);
        const sortable = !(q !== null && fault === "searchIgnoresSort");
        if (sortable && sort === "name") items = [...items].sort((a, b) => a.name.localeCompare(b.name));
        if (sortable && sort === "-name") items = [...items].sort((a, b) => b.name.localeCompare(a.name));
        // A property that may be empty: the records without a value come last in both directions. The fault sortEmptyFirst puts them first in the descending order, as a database does by itself.
        if (sortable && (sort === "code" || sort === "-code")) {
          const direction = sort === "code" ? 1 : -1;
          const rank = (w) => (w.code === undefined || w.code === null ? 1 : 0) * (fault === "sortEmptyFirst" && direction < 0 ? -1 : 1);
          items = [...items].sort((a, b) => rank(a) - rank(b) || direction * ((a.code ?? "").localeCompare(b.code ?? "") || a.id.localeCompare(b.id)));
        }
        const total = items.length;
        const start = fault === "ignoreCursor" ? 0 : Number(Buffer.from(url.searchParams.get("cursor") ?? "MA", "base64url").toString() || 0);
        const page = items.slice(start, start + (Number.isFinite(limit) && limit > 0 ? limit : 50));
        const next = start + page.length < total && !(q !== null && fault === "searchOnePage") ? Buffer.from(String(start + page.length)).toString("base64url") : null;
        const body = { items: page.map((w) => ({ id: w.id, name: w.name, code: w.code, ...(fault === "longTextInList" && w.notes !== undefined ? { notes: w.notes } : {}), ...(fault === "jsonFieldInList" && w.attributes !== undefined ? { attributes: w.attributes } : {}) })), nextCursor: next };
        if (url.searchParams.get("includeTotal") === "true" && fault !== "noTotalCount") body.totalCount = total;
        return json(200, body);
      }

      // POST /widgets
      const raw = Buffer.concat(chunks).toString("utf8");
      let body;
      try {
        body = JSON.parse(raw);
      } catch {
        return validation([{ code: fault === "noMalformedItem" ? "Eolent.Validation.Invalid" : "Eolent.Validation.Malformed", detail: "The body is not valid JSON." }]);
      }
      if ((typeof body?.name !== "string" || body.name === "") && fault !== "acceptsEmptyBody") {
        kafka.refused({ specversion: "1.0", id: randomUUID(), source: "urn:eolent:module:widgets", type: "widgets.widget.created", time: new Date().toISOString(), subject: randomUUID(), tenantid: tenant, traceparent: `00-${traceId}-00f067aa0ba902b7-01`, data: {} });
        return validation([{ code: "Eolent.Validation.Required", pointer: "/name", detail: "Name is required." }]);
      }
      const key = req.headers["idempotency-key"];
      const hash = createHash("sha1").update(raw).digest("hex");
      if (key !== undefined && fault !== "idempotencyIgnored") {
        const seen = idempotency.get(`${tenant}:${key}`);
        if (seen) {
          if (seen.hash !== hash) return problem(422, "Eolent.IdempotencyKeyReuse", "Idempotency key reused");
          return json(seen.status, seen.body, { etag: `"${seen.body.version}"` });
        }
      }
      if (typeof body?.notes === "string" && body.notes.length > 5000 && fault !== "longTextNoLimit") return validation([{ code: "Eolent.Validation.TooLong", pointer: "/notes", detail: "The value is too long." }]);
      // A unique rule with no code of the module (spec/error-format.md section 4a), within the tenant.
      if (typeof body?.code === "string" && widgets.some((x) => x.tenantId === tenant && x.code === body.code)) {
        if (fault === "duplicate500") return problem(500, "Eolent.Internal", "Something went wrong");
        return problem(409, "Eolent.Duplicate", "This value is already in use", { detail: fault === "duplicateNamesValue" ? `Another record has the code ${body.code}.` : "Another record has the same code.", properties: ["code"] });
      }
      const bad = body?.attributes === undefined ? undefined : badJson(body.attributes, fault);
      if (bad) return validation([{ code: bad, pointer: "/attributes", detail: "The value is not accepted." }]);
      const w = { id: randomUUID(), tenantId: tenant, name: body?.name ?? "", notes: body?.notes, code: body?.code, attributes: body?.attributes, version: "1" };
      widgets.push(w);
      const out = { id: w.id, name: w.name, notes: w.notes, code: w.code, attributes: w.attributes, version: w.version };
      if (key !== undefined) idempotency.set(`${tenant}:${key}`, { hash, status: 201, body: out });
      const created = {
        specversion: "1.0", id: randomUUID(), source: "urn:eolent:module:widgets", type: "widgets.widget.created", time: new Date().toISOString(),
        datacontenttype: "application/json", subject: w.id, tenantid: tenant, traceparent: `00-${traceId}-00f067aa0ba902b7-01`, actortype: "user", actorid: principal.id,
        data: { id: w.id, name: w.name }
      };
      webhooks.publish(created);
      kafka.publish(created);
      record({ tenantId: tenant, actor, kind: "create", outcome: "succeeded", operation: "widgetsWidgetsCreate", resource: { type: "Widgets.Widget", id: w.id }, changes: [{ path: "/name", new: w.name }], traceId });
      json(201, out, fault === "noEtag" ? {} : { etag: `"${w.version}"` });
    });
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const arg = (name) => {
    const i = process.argv.indexOf(name);
    return i === -1 ? undefined : process.argv[i + 1];
  };
  const port = Number(arg("--port") ?? 8080);
  createStub({ fault: arg("--fault"), single: process.argv.includes("--single"), localRoles: process.argv.includes("--local-roles"), permissionServiceUrl: arg("--permission-service"), mailSmtp: arg("--mail-smtp") ? { host: arg("--mail-smtp").split(":")[0], port: Number(arg("--mail-smtp").split(":")[1]) } : undefined, webhookAllow: process.argv.flatMap((a, i) => (process.argv[i - 1] === "--webhook-allow" ? [a] : [])) }).listen(port, () => console.log(`stub listening on http://localhost:${port}`));
}
