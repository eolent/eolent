// A stub of a deployment that supports the lines contract (spec/lines.md), used only to prove the runner's category
// "lines". It is a separate server, like the import stub.
//
//   node conformance/stub/lines.mjs [--port 8085] [--fault <name>]
//
// Two tenants. Three entities with lines, each line { description (required), quantity, unitPrice, code (optional, unique among the lines of a record) } with amount =
// quantity x unitPrice, and the total of the record: /api/v1/orders (soft delete, a gap-free number), /api/v1/quotes (no
// soft delete) and /api/v1/visits (own records: person). Their line lists are /api/v1/order-lines, quote-lines and
// visit-lines. LINES_MAX is the deployment's limit.
//
// Faults (each breaks one rule; selftest-expectations.json says which tests must fail):
//   lnOrderIgnored, lnListCarriesLines, lnPatchKeepsOmitted, lnAbsentRemoves, lnNullRemoves, lnVersionNotMoved,
//   lnOrderNotVersioned, lnStaleAccepted, lnIfMatchOptional, lnPartialSave, lnStopsAtFirst, lnIndexFromOne,
//   lnForeignIdTaken, lnUnknownIdIsNew, lnOtherTenantIdTaken, lnRepeatedIdAccepted, lnNoLimit, lnLimitTooLow, lnLineWritable,
//   lnReaderWrites, lnLineListOpen, lnPreviewOpen, lnPreviewNeedsCreate, lnOtherTenantList, lnOtherTenantPreview,
//   lnListShowsDeleted, lnRestoreLosesLines, lnDeleteKeepsLines, lnSoftDeleteLogsLines, lnHardDeleteSilent,
//   lnOwnListLeaks, lnOwnIdTaken, lnOwnAuditLeaks, lnNoLineEntries, lnNoParent, lnUnchangedLogged, lnRemovedNotLogged,
//   lnEntryRepeatsLines, lnPreviewDiffers, lnPreviewWrites, lnPreviewAudits, lnPreviewUsesNumber, lnPreviewStrict,
//   lnPreviewGuesses, lnPreviewTakesAnyType, lnUniqueIgnored, lnUniqueInBetween, lnUniqueKeepsRemoved, lnUniqueOneItem

import { createServer } from "node:http";
import { randomUUID, randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";

export const LN_TENANT_A = "6b1f0f7e-3b0e-4b8c-8f6f-1a2d6f7c9e10";
export const LN_TENANT_B = "9c2d1a3e-4f5b-4a6c-8d7e-0f1a2b3c4d5e";
export const LINES_MAX = 6;

const KINDS = {
  orders: { entity: "Order", lines: "order-lines", parentProperty: "orderId", softDelete: true },
  quotes: { entity: "Quote", lines: "quote-lines", parentProperty: "quoteId" },
  visits: { entity: "Visit", lines: "visit-lines", parentProperty: "visitId", owned: true }
};
const type = (kind) => `Sales.${KINDS[kind].entity}`;
const perm = (kind, verb) => `Sales.${KINDS[kind].entity}s.${verb}`;

const id = (n) => `00000000-0000-4000-8000-0000000000${String(n).padStart(2, "0")}`;
const every = (verbs) => Object.keys(KINDS).flatMap((k) => verbs.map((v) => perm(k, v)));
const write = every(["Read", "Create", "Update", "Delete"]);
const all = [...write, perm("orders", "Restore"), perm("visits", "ReadAll"), perm("visits", "WriteAll"), "Audit.AuditLogs.Read"];
export const LN_TOKENS = {
  "token-ln-admin": { id: id(1), tenant: LN_TENANT_A, permissions: all },
  "token-ln-reader": { id: id(2), tenant: LN_TENANT_A, permissions: every(["Read"]) },
  "token-ln-none": { id: id(3), tenant: LN_TENANT_A, permissions: [] },
  "token-ln-owner": { id: id(4), tenant: LN_TENANT_A, permissions: write },
  "token-ln-other": { id: id(5), tenant: LN_TENANT_A, permissions: write },
  "token-ln-auditor": { id: id(6), tenant: LN_TENANT_A, permissions: [...write, "Audit.AuditLogs.Read"] },
  "token-ln-b": { id: id(7), tenant: LN_TENANT_B, permissions: all }
};

const cents = (n) => Math.round(n * 100) / 100;
const isObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const blank = (v) => v === undefined || v === null || v === "";

export function createLinesStub({ fault, auditDelayMs = 50 } = {}) {
  const records = []; // { id, kind, tenantId, ownerUserId, title, note, number, version, isDeleted, lines }
  const audit = [];
  let lastNumber = 0;

  const record = (entry) => {
    const e = { id: randomUUID(), occurredAt: new Date().toISOString(), outcome: "succeeded", ...entry };
    setTimeout(() => audit.push(e), auditDelayMs);
  };

  // The one function that computes, for the save and for the preview. A line that cannot be computed has no amount.
  const amount = (l) => (typeof l.quantity === "number" && typeof l.unitPrice === "number" ? cents(l.quantity * l.unitPrice) : null);
  const total = (lines) => cents(lines.reduce((sum, l) => sum + (amount(l) ?? 0), 0));

  const stored = (l) => ({ description: l.description, quantity: l.quantity, unitPrice: l.unitPrice, code: l.code ?? undefined });
  const showLine = (l) => ({ id: l.id, ...stored(l), amount: amount(l) });
  const shown = (r) => (fault === "lnOrderIgnored" ? [...r.lines].reverse() : r.lines);
  const head = (r) => ({
    id: r.id,
    title: r.title,
    ...(r.note === undefined ? {} : { note: r.note }),
    ...(r.number === undefined ? {} : { number: r.number }),
    ...(KINDS[r.kind].owned ? { ownerUserId: r.ownerUserId } : {}),
    total: total(r.lines),
    version: String(r.version)
  });
  const show = (r) => ({ ...head(r), lines: shown(r).map(showLine) });

  // The violations of a record and its lines, all at once. existing is the record being updated.
  function check(body, existing, p, requireLines) {
    const errors = [];
    const add = (pointer, code) => errors.push({ pointer, code: `Eolent.Validation.${code}` });
    if (blank(body.title)) add("/title", "Required");
    const lines = body.lines;
    if (lines === undefined && !requireLines) return errors;
    if (!Array.isArray(lines)) {
      add("/lines", "Invalid");
      return errors;
    }
    const limit = fault === "lnLimitTooLow" ? LINES_MAX - 1 : LINES_MAX;
    if (lines.length > limit && fault !== "lnNoLimit") {
      add("/lines", "OutOfRange");
      return errors;
    }
    const at = (i) => `/lines/${fault === "lnIndexFromOne" ? i + 1 : i}`;
    const times = new Map();
    for (const l of lines) if (isObject(l) && l.id !== undefined) times.set(l.id, (times.get(l.id) ?? 0) + 1);
    const mine = new Set((existing?.lines ?? []).map((l) => l.id));
    lines.forEach((l, i) => {
      if (!isObject(l)) return add(at(i), "Invalid");
      if (blank(l.description)) add(`${at(i)}/description`, "Required");
      for (const n of ["quantity", "unitPrice"]) if (!blank(l[n]) && typeof l[n] !== "number") add(`${at(i)}/${n}`, "Invalid");
      if (l.id === undefined) return;
      if (!mine.has(l.id) && !foreignAllowed(l.id, existing, p)) add(`${at(i)}/id`, "UnknownValue");
      else if (times.get(l.id) > 1 && fault !== "lnRepeatedIdAccepted") add(`${at(i)}/id`, "Duplicate");
    });
    // The unique code is judged on the lines as they will be after the save: the lines sent, and nothing from before.
    const codes = new Map();
    lines.forEach((l, i) => {
      if (isObject(l) && !blank(l.code)) codes.set(l.code, [...(codes.get(l.code) ?? []), i]);
    });
    for (const [code, places] of codes) {
      const before = existing?.lines ?? [];
      // The faults judge a state in between: the value another line has now, or the value of a line that is being removed.
      const heldNow = fault === "lnUniqueInBetween" && places.some((i) => before.some((b) => b.code === code && b.id !== lines[i].id && lines.some((l) => l?.id === b.id)));
      const heldByRemoved = fault === "lnUniqueKeepsRemoved" && before.some((b) => b.code === code && !lines.some((l) => l?.id === b.id));
      if ((places.length > 1 && fault !== "lnUniqueIgnored") || heldNow || heldByRemoved) for (const i of fault === "lnUniqueOneItem" ? places.slice(-1) : places) add(`${at(i)}/code`, "Duplicate");
    }
    return fault === "lnStopsAtFirst" ? errors.slice(0, 1) : errors;
  }

  // The faults that let an id that is not the record's pass.
  function foreignAllowed(lineId, existing, p) {
    const holder = records.find((r) => r.lines.some((l) => l.id === lineId));
    if (!holder) return fault === "lnUnknownIdIsNew";
    if (holder.tenantId !== p.tenant) return fault === "lnOtherTenantIdTaken";
    if (KINDS[holder.kind].owned && holder.ownerUserId !== p.id) return fault === "lnOwnIdTaken";
    return fault === "lnForeignIdTaken";
  }

  // The lines of a record after a save that sends them. A line of another record that a fault let pass is moved.
  function replace(r, sent) {
    const next = sent.map((l) => {
      const known = l.id !== undefined && records.some((x) => x.lines.some((y) => y.id === l.id));
      if (known) for (const x of records) if (x !== r) x.lines = x.lines.filter((y) => y.id !== l.id);
      return { id: known ? l.id : randomUUID(), ...stored(l) };
    });
    if (fault === "lnPatchKeepsOmitted") next.push(...r.lines.filter((l) => !next.some((n) => n.id === l.id)));
    return next;
  }

  const diff = (before, after) =>
    Object.keys({ ...before, ...after })
      .filter((k) => k !== "id" && JSON.stringify(before[k]) !== JSON.stringify(after[k]))
      .map((k) => ({ path: `/${k}`, old: before[k], new: after[k] }));

  // The entries of one save or delete: the record's own and one for each line that was added, changed or removed.
  function log(ctx, r, kind, before, after) {
    const entry = (entityType, entityId, entryKind, extra = {}) =>
      record({ actor: { type: "user", id: ctx.p.id }, tenantId: r.tenantId, kind: entryKind, resource: { type: entityType, id: entityId }, traceId: ctx.traceId, owned: KINDS[r.kind].owned === true, ...extra });
    const changes = [];
    if (fault === "lnEntryRepeatsLines" && kind === "update") changes.push({ path: "/lines", old: before, new: after });
    entry(type(r.kind), r.id, kind, changes.length ? { changes } : {});
    if (fault === "lnNoLineEntries") return;
    const line = (lineId, entryKind, lineChanges) =>
      entry(`${type(r.kind)}Line`, lineId, entryKind, { ...(fault === "lnNoParent" ? {} : { parent: { type: type(r.kind), id: r.id } }), ...(lineChanges ? { changes: lineChanges } : {}) });
    for (const l of after) {
      const old = before.find((x) => x.id === l.id);
      if (!old) line(l.id, "create");
      else {
        const changed = diff(showLine(old), showLine(l));
        if (changed.length || fault === "lnUnchangedLogged") line(l.id, "update", changed);
      }
    }
    for (const l of before) if (!after.some((x) => x.id === l.id) && fault !== "lnRemovedNotLogged") line(l.id, "delete");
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
      res.end(JSON.stringify(body));
    };
    const notFound = () => problem(404, "Eolent.NotFound", "Not found");
    const forbidden = () => problem(403, "Eolent.Forbidden", "Forbidden");
    const invalid = (errors) => problem(400, "Eolent.Validation", "The request is not valid", { errors });

    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      const p = LN_TOKENS[/^Bearer (.+)$/.exec(req.headers.authorization ?? "")?.[1]];
      if (!p) return problem(401, "Eolent.Unauthenticated", "Authentication required");
      const ctx = { p, traceId };
      const can = (permission) => p.permissions.includes(permission);
      let body;
      try {
        // Every operation here that reads a body wants an object; without a body it is an empty one, and its missing properties are named.
        body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString("utf8")) : {};
      } catch {
        return invalid([{ code: "Eolent.Validation.Malformed", pointer: "" }]);
      }
      if (!isObject(body)) return invalid([{ code: "Eolent.Validation.Malformed", pointer: "" }]);
      const list = (rows) => {
        const limit = Number(url.searchParams.get("limit") ?? 50);
        const from = Number(url.searchParams.get("cursor") ?? 0);
        const next = from + limit < rows.length ? String(from + limit) : null;
        return json(200, { items: rows.slice(from, from + limit), nextCursor: next });
      };

      const parts = url.pathname.split("/").slice(3); // after /api/v1
      const [segment, second, third, fourth] = parts;

      if (segment === "audit-logs") {
        if (!can("Audit.AuditLogs.Read")) return forbidden();
        const want = url.searchParams.get("filter[traceId]");
        return list(
          audit
            .filter((e) => e.tenantId === p.tenant && (!want || e.traceId === want))
            .filter((e) => !e.owned || can(perm("visits", "ReadAll")) || (fault === "lnOwnAuditLeaks" && e.parent))
            .map(({ owned, ...e }) => e)
        );
      }

      const mayRead = (kind, r) => !KINDS[kind].owned || r.ownerUserId === p.id || can(perm(kind, "ReadAll"));
      const find = (kind, recordId) => records.find((r) => r.kind === kind && r.id === recordId && r.tenantId === p.tenant && mayRead(kind, r));

      // The line lists.
      const lineKind = Object.keys(KINDS).find((k) => KINDS[k].lines === segment);
      if (lineKind) {
        const k = KINDS[lineKind];
        const writing = req.method !== "GET";
        if (writing && fault !== "lnLineWritable") return second ? notFound() : problem(405, "Eolent.MethodNotAllowed", "Method not allowed");
        if (writing) return json(second ? 200 : 201, { id: second ?? randomUUID() });
        if (second) return notFound();
        if (!can(perm(lineKind, "Read")) && fault !== "lnLineListOpen") return forbidden();
        const wanted = url.searchParams.get(`filter[${k.parentProperty}]`);
        const rows = records
          .filter((r) => r.kind === lineKind && (r.tenantId === p.tenant || fault === "lnOtherTenantList"))
          .filter((r) => !r.isDeleted || fault === "lnListShowsDeleted")
          .filter((r) => mayRead(lineKind, r) || fault === "lnOwnListLeaks")
          .filter((r) => !wanted || r.id === wanted)
          .flatMap((r) => r.lines.map((l) => ({ ...showLine(l), [k.parentProperty]: r.id })));
        return list(rows);
      }

      const k = KINDS[segment];
      if (!k) return notFound();
      const kind = segment;
      const allowed = (verb) => can(perm(kind, verb)) || (fault === "lnReaderWrites" && verb !== "Delete" && can(perm(kind, "Read")));

      if (second === "actions" && third === "preview" && req.method === "POST") {
        if (!can(perm(kind, "Read")) && fault !== "lnPreviewOpen") return forbidden();
        if (fault === "lnPreviewNeedsCreate" && !can(perm(kind, "Create"))) return forbidden();
        const lines = body?.lines ?? [];
        if (!Array.isArray(lines) || lines.some((l) => !isObject(l))) return invalid([{ code: "Eolent.Validation.Invalid", pointer: "/lines" }]);
        if (lines.length > LINES_MAX && fault !== "lnNoLimit") return invalid([{ code: "Eolent.Validation.OutOfRange", pointer: "/lines" }]);
        const mistyped = lines.flatMap((l, i) => ["quantity", "unitPrice"].filter((n) => !blank(l[n]) && typeof l[n] !== "number").map((n) => ({ code: "Eolent.Validation.Invalid", pointer: `/lines/${i}/${n}` })));
        if (mistyped.length && fault !== "lnPreviewTakesAnyType") return invalid(mistyped);
        let saved;
        if (body.id !== undefined) {
          saved = find(kind, body.id) ?? (fault === "lnOtherTenantPreview" ? records.find((r) => r.id === body.id) : undefined);
          if (!saved) return notFound();
        }
        if (fault === "lnPreviewStrict") {
          const errors = check(body, saved, p, false);
          if (errors.length) return invalid(errors);
        }
        const figure = (l) => (fault === "lnPreviewGuesses" ? amount(l) ?? 0 : amount(l));
        const answer = {
          total: fault === "lnPreviewDiffers" ? cents(total(lines) + 0.01) : total(lines),
          lines: lines.map((l) => ({ amount: figure(l) }))
        };
        if (fault === "lnPreviewWrites") {
          if (saved) saved.lines = replace(saved, lines);
          else records.push({ id: randomUUID(), kind, tenantId: p.tenant, ownerUserId: p.id, title: body.title, version: 1, lines: lines.map((l) => ({ id: randomUUID(), ...stored(l) })) });
        }
        if (fault === "lnPreviewAudits") record({ actor: { type: "user", id: p.id }, tenantId: p.tenant, kind: "action", action: "preview", resource: { type: type(kind) }, traceId });
        if (fault === "lnPreviewUsesNumber" && k.softDelete) lastNumber++;
        return json(200, answer);
      }

      if (second === undefined) {
        if (req.method === "GET") {
          if (!can(perm(kind, "Read"))) return forbidden();
          return list(records.filter((r) => r.kind === kind && r.tenantId === p.tenant && !r.isDeleted && mayRead(kind, r)).map((r) => (fault === "lnListCarriesLines" ? show(r) : head(r))));
        }
        if (req.method === "POST") {
          if (!allowed("Create")) return forbidden();
          const sent = body.lines ?? [];
          const errors = check({ ...body, lines: sent }, undefined, p, true);
          const lines = () => replace({ lines: [] }, sent);
          if (errors.length) {
            if (fault === "lnPartialSave" && Array.isArray(sent)) {
              records.push({ id: randomUUID(), kind, tenantId: p.tenant, ownerUserId: p.id, title: "partial", version: 1, lines: sent.filter((l) => isObject(l) && !blank(l.description) && l.id === undefined).map((l) => ({ id: randomUUID(), ...stored(l) })) });
            }
            return invalid(errors);
          }
          const r = { id: randomUUID(), kind, tenantId: p.tenant, ownerUserId: p.id, title: body.title, note: body.note, version: 1, lines: [] };
          if (k.softDelete) r.number = ++lastNumber;
          r.lines = lines();
          records.push(r);
          log(ctx, r, "create", [], r.lines);
          return json(201, show(r));
        }
        return problem(405, "Eolent.MethodNotAllowed", "Method not allowed");
      }

      const r = find(kind, second);
      if (third === "actions" && fourth === "restore" && req.method === "POST" && k.softDelete) {
        if (!can(perm(kind, "Restore"))) return forbidden();
        if (!r || !r.isDeleted) return notFound();
        r.isDeleted = false;
        r.version++;
        if (fault === "lnRestoreLosesLines") r.lines = [];
        record({ actor: { type: "user", id: p.id }, tenantId: p.tenant, kind: "restore", resource: { type: type(kind), id: r.id }, traceId });
        return json(200, show(r));
      }
      if (third !== undefined) return notFound();

      const verb = { GET: "Read", PATCH: "Update", DELETE: "Delete" }[req.method];
      if (!verb) return problem(405, "Eolent.MethodNotAllowed", "Method not allowed");
      if (!allowed(verb)) return forbidden();
      if (!r || r.isDeleted) return notFound();
      if (verb === "Read") return json(200, show(r));
      const ifMatch = req.headers["if-match"];
      if (ifMatch === undefined && fault !== "lnIfMatchOptional") return problem(428, "Eolent.PreconditionRequired", "If-Match is required");
      if (ifMatch !== undefined && ifMatch !== `"${r.version}"` && fault !== "lnStaleAccepted") return problem(412, "Eolent.PreconditionFailed", "The record has changed");

      if (verb === "Delete") {
        const before = r.lines;
        if (k.softDelete) {
          r.isDeleted = true;
          r.version++;
          if (fault === "lnSoftDeleteLogsLines") log(ctx, r, "delete", before, []);
          else record({ actor: { type: "user", id: p.id }, tenantId: p.tenant, kind: "delete", resource: { type: type(kind), id: r.id }, traceId, owned: k.owned === true });
        } else {
          if (fault !== "lnDeleteKeepsLines") records.splice(records.indexOf(r), 1);
          log(ctx, r, "delete", fault === "lnHardDeleteSilent" ? [] : before, []);
        }
        res.writeHead(204).end();
        return;
      }

      // Update.
      const errors = check({ title: r.title, ...body, ...(body.lines === null && fault === "lnNullRemoves" ? { lines: [] } : {}) }, r, p, false);
      if (errors.length) {
        if (fault === "lnPartialSave" && Array.isArray(body.lines)) {
          r.lines = replace(r, body.lines.filter((l) => isObject(l) && !blank(l.description)));
          r.version++;
        }
        return invalid(errors);
      }
      const before = r.lines;
      for (const property of ["title", "note"]) if (body[property] !== undefined) r[property] = body[property] ?? undefined;
      let sent = body.lines === null ? [] : body.lines;
      if (sent === undefined && fault === "lnAbsentRemoves") sent = [];
      if (sent !== undefined) r.lines = replace(r, sent);
      const same = before.length === r.lines.length && before.every((l) => r.lines.some((n) => n.id === l.id && JSON.stringify(n) === JSON.stringify(l)));
      const sameOrder = same && before.every((l, i) => r.lines[i].id === l.id);
      const moved = !(fault === "lnVersionNotMoved" && sent !== undefined) && !(fault === "lnOrderNotVersioned" && same && !sameOrder);
      if (moved) r.version++;
      log(ctx, r, "update", before, r.lines);
      return json(200, show(r));
    });
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const arg = (name) => process.argv[process.argv.indexOf(name) + 1];
  const port = process.argv.includes("--port") ? Number(arg("--port")) : 8085;
  createLinesStub({ fault: process.argv.includes("--fault") ? arg("--fault") : undefined }).listen(port, "127.0.0.1", () => console.log(`lines stub on ${port}`));
}
