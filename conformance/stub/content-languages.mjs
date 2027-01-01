// A stub of a deployment with texts in several languages (spec/content-languages.md), used only to prove the runner's
// category "content languages". A server of its own, like the soft delete stub.
//
//   node conformance/stub/content-languages.mjs [--port 8084] [--fault <name>]
//
// Faults (each breaks one rule; selftest-expectations.json says which tests must fail): see FAULTS below.

import { createServer } from "node:http";
import { randomUUID, randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";

export const CL_TENANT_A = "6b1f0f7e-3b0e-4b8c-8f6f-1a2d6f7c9e10";
export const CL_TENANT_B = "9c2d1a3e-4f5b-4a6c-8d7e-0f1a2b3c4d5e";
export const CL_TOKENS = { "token-cl-a": { tenant: CL_TENANT_A }, "token-cl-b": { tenant: CL_TENANT_B } };
export const FAULTS = ["clMainNotFirst", "clAcceptsBadSetting", "clNoTranslations", "clMergeReplaces", "clPlainChangeDrops", "clEmptyKept", "clAcceptsUnknown", "clNoParentFallback", "clReplacesPlain", "clListTranslations", "clListNotLocalized", "clSearchMainOnly", "clSortsByLanguage", "clOtherTenantReads", "clVersionKept", "clNotAudited", "clHiddenShown", "clHiddenDeleted"];

const TAG = /^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})*$/;

export function createContentLanguagesStub({ fault, auditDelayMs = 50 } = {}) {
  const settings = new Map(); // tenant -> [tags]
  const records = []; // { id, tenantId, name, code, version, texts: Map(lowercase tag -> text) }
  const audit = [];

  return createServer((req, res) => {
    const url = new URL(req.url, "http://stub");
    const problem = (status, code, extra = {}) => {
      res.writeHead(status, { "content-type": "application/problem+json", "cache-control": "no-store" });
      res.end(JSON.stringify({ type: `urn:eolent:error:${code}`, title: code, status, code, traceId: randomBytes(16).toString("hex"), ...extra }));
    };
    const json = (status, body, headers = {}) => {
      res.writeHead(status, { "content-type": "application/json", ...headers });
      res.end(JSON.stringify(body));
    };
    const invalid = (code, pointer) => problem(400, "Eolent.Validation", { errors: [{ code, pointer }] });

    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    const handle = () => {
      const p = CL_TOKENS[/^Bearer (.+)$/.exec(req.headers.authorization ?? "")?.[1]];
      if (!p) return problem(401, "Eolent.Unauthenticated");
      const raw = Buffer.concat(chunks).toString("utf8");
      let body;
      try {
        body = raw ? JSON.parse(raw) : undefined;
      } catch {
        return invalid("Eolent.Validation.Invalid", "");
      }
      if (!["GET", "HEAD", "DELETE"].includes(req.method) && (body === null || typeof body !== "object" || Array.isArray(body))) return invalid("Eolent.Validation.Invalid", "");
      const languages = settings.get(p.tenant) ?? [];
      const offered = languages.slice(1);
      const offeredTag = (tag) => offered.find((t) => t.toLowerCase() === tag.toLowerCase());

      if (url.pathname === "/api/v1/settings/Localization.ContentLanguages") {
        if (req.method === "DELETE") {
          settings.delete(p.tenant);
          return res.writeHead(204).end();
        }
        if (typeof body.value !== "string") return invalid("Eolent.Validation.Invalid", "/value");
        const tags = body.value === "" ? [] : body.value.split(",");
        const bad = tags.some((t) => !TAG.test(t)) || new Set(tags.map((t) => t.toLowerCase())).size !== tags.length;
        if (bad && fault !== "clAcceptsBadSetting") return invalid("Eolent.Validation.Invalid", "/value");
        if (!bad) settings.set(p.tenant, tags);
        return json(200, { value: body.value, isSet: true });
      }
      if (url.pathname === "/api/v1/localization/content-languages") return json(200, { languages: fault === "clMainNotFirst" ? [...languages].sort() : languages });
      if (url.pathname === "/api/v1/audit-logs") {
        const byId = url.searchParams.get("filter[resource.id]");
        return json(200, { items: audit.filter((e) => e.tenantId === p.tenant && (byId === null || e.resource.id === byId)), nextCursor: null });
      }

      const language = url.searchParams.get("language");
      if (language !== null && !TAG.test(language)) return invalid("Eolent.Validation.Invalid", "/language");
      const visible = (r) => [...r.texts].filter(([tag]) => fault === "clHiddenShown" || offeredTag(tag)).map(([tag, text]) => [offeredTag(tag) ?? tag, text]);
      const translations = (r) => (fault === "clNoTranslations" ? undefined : Object.fromEntries(visible(r).map(([tag, text]) => [tag, { name: text }])));
      const localized = (r) => {
        const texts = new Map(visible(r).map(([tag, text]) => [tag.toLowerCase(), text]));
        const parts = language.toLowerCase().split("-");
        let text;
        for (let n = parts.length; n > 0 && text === undefined; n = fault === "clNoParentFallback" ? 0 : n - 1) text = texts.get(parts.slice(0, n).join("-"));
        return { language, name: text ?? r.name };
      };
      const show = (r, inList) => {
        const out = { id: r.id, name: r.name, ...(r.code === undefined ? {} : { code: r.code }), version: String(r.version) };
        if (!inList || (fault === "clListTranslations" && translations(r))) out.translations = translations(r);
        if (language !== null && !(inList && fault === "clListNotLocalized")) {
          out.localized = localized(r);
          if (fault === "clReplacesPlain") out.name = out.localized.name;
        }
        return out;
      };

      // The changes of translations that a body asks for: [tag, text or undefined], or a problem already written.
      const wanted = (r) => {
        const given = body.translations;
        if (given === null) return [...r.texts.keys()].filter((t) => offeredTag(t) || fault === "clHiddenDeleted").map((t) => [t, undefined]);
        const out = fault === "clMergeReplaces" ? [...r.texts.keys()].filter((t) => offeredTag(t)).map((t) => [t, undefined]) : [];
        for (const [tag, values] of Object.entries(given)) {
          if (!offeredTag(tag) && fault !== "clAcceptsUnknown") return void invalid("Eolent.Validation.UnknownValue", `/translations/${tag}`);
          if (values === null) out.push([tag.toLowerCase(), undefined]);
          else {
            for (const [property, value] of Object.entries(values)) {
              if (property !== "name") {
                if (fault === "clAcceptsUnknown") continue;
                return void invalid("Eolent.Validation.UnknownValue", `/translations/${tag}/${property}`);
              }
              if (value !== null && typeof value !== "string") return void invalid("Eolent.Validation.Invalid", `/translations/${tag}/${property}`);
              out.push([tag.toLowerCase(), value === null || (value.trim() === "" && fault !== "clEmptyKept") ? undefined : value]);
            }
          }
        }
        return out;
      };

      const m = /^\/api\/v1\/products(?:\/([^/]+))?$/.exec(url.pathname);
      if (!m) return problem(404, "Eolent.NotFound");
      if (m[1] === undefined && req.method === "GET") {
        const q = url.searchParams.get("q")?.toLowerCase();
        const mine = records.filter((r) => r.tenantId === p.tenant);
        const found = q === undefined ? mine : mine.filter((r) => r.name.toLowerCase().includes(q) || (fault !== "clSearchMainOnly" && visible(r).some(([, t]) => t.toLowerCase().includes(q))));
        if (url.searchParams.get("sort") === "name") {
          const key = (r) => (fault === "clSortsByLanguage" && language !== null ? localized(r).name : r.name);
          found.sort((a, b) => key(a).localeCompare(key(b)));
        }
        return json(200, { items: found.map((r) => show(r, true)), nextCursor: null });
      }
      const creating = m[1] === undefined;
      if (req.method !== "GET" && body?.name !== undefined && typeof body.name !== "string") return invalid("Eolent.Validation.Invalid", "/name");
      const r = creating ? { id: randomUUID(), tenantId: p.tenant, name: body.name, code: body.code, version: 1, texts: new Map() } : records.find((x) => x.id === m[1] && (x.tenantId === p.tenant || fault === "clOtherTenantReads"));
      if (!r) return problem(404, "Eolent.NotFound");
      if (req.method === "GET") return json(200, show(r, false), { etag: `"${r.version}"` });
      if (!creating && req.headers["if-match"] !== `"${r.version}"`) return problem(412, "Eolent.PreconditionFailed");
      const changes = body.translations === undefined ? (fault === "clPlainChangeDrops" && !creating ? [...r.texts.keys()].map((t) => [t, undefined]) : []) : wanted(r);
      if (changes === undefined) return;
      const before = new Map(r.texts);
      for (const [tag, text] of changes) {
        if (text === undefined) r.texts.delete(tag);
        else r.texts.set(tag, text);
      }
      const items = [];
      for (const tag of new Set([...before.keys(), ...r.texts.keys()])) if (before.get(tag) !== r.texts.get(tag)) items.push({ path: `/translations/${offeredTag(tag) ?? tag}/name`, old: before.get(tag), new: r.texts.get(tag) });
      if (creating) records.push(r);
      else {
        if (typeof body.name === "string") r.name = body.name;
        if (!(fault === "clVersionKept" && body.name === undefined)) r.version++;
      }
      if (fault !== "clNotAudited") {
        const entry = { id: randomUUID(), occurredAt: new Date().toISOString(), tenantId: p.tenant, kind: creating ? "create" : "update", outcome: "succeeded", resource: { type: "Catalog.Product", id: r.id }, changes: items };
        setTimeout(() => audit.push(entry), auditDelayMs);
      }
      return json(creating ? 201 : 200, show(r, false), { etag: `"${r.version}"`, ...(creating ? { location: `/api/v1/products/${r.id}` } : {}) });
    };
    // A field of an unexpected type must not stop the stub for the tests that follow.
    req.on("end", () => {
      try {
        handle();
      } catch {
        if (!res.headersSent) invalid("Eolent.Validation.Invalid", "");
      }
    });
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const arg = (name) => args[args.indexOf(name) + 1];
  const port = Number(args.includes("--port") ? arg("--port") : 8084);
  const server = createContentLanguagesStub({ fault: args.includes("--fault") ? arg("--fault") : undefined });
  server.listen(port, "127.0.0.1", () => console.log(`content languages stub on http://127.0.0.1:${port}`));
}
