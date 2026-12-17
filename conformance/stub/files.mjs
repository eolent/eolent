// The files of the stub's widgets (spec/files.md): /api/v1/widgets/{widgetId}/files, kept in memory. The server has
// checked authentication, tenancy and the permission of the record before it calls handle.
//
// Faults (selected with --fault, like the faults of server.mjs):
//   filesOtherTenantRead, filesWrongRecordRead, filesNoSizeLimit, filesAnyType, filesContentNotChecked, filesEmptyAccepted,
//   filesPathKept, filesInline, filesNoNosniff, filesChangeVersion, filesRemovedServed, filesKeptWithDeletedRecord,
//   filesRowsKeptWithDeletedRecord, filesDownloadNotAudited, filesContentChanged, filesKeyIgnored, filesRequestTypeTrusted

import { randomUUID, createHash } from "node:crypto";

// The same number as files.maxBytes of the fixtures example, example-shop and example-single.
export const FILES_MAX_BYTES = 65536;
const TYPES = { pdf: "application/pdf", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", txt: "text/plain; charset=utf-8", csv: "text/csv; charset=utf-8", zip: "application/zip" };
// What the content of a type starts with, as latin1; "." is any byte.
const STARTS = { pdf: /^%PDF-/, png: /^\x89PNG\r\n\x1a\n/, jpg: /^\xff\xd8\xff/, jpeg: /^\xff\xd8\xff/, gif: /^GIF8[79]a/, webp: /^RIFF[^]{4}WEBP/ };

export function filesRoute(path) {
  const m = /^\/api\/v1\/widgets\/([^/]+)\/files(?:\/([^/]+)(\/content)?)?$/.exec(path);
  return m ? { recordId: m[1], fileId: m[2], content: m[3] !== undefined } : undefined;
}

export const filesAllowed = (route) => (route.content ? ["GET"] : route.fileId ? ["DELETE"] : ["GET", "POST"]);
export const filesPermission = (method) => (method === "GET" ? "Widgets.Widgets.Read" : "Widgets.Widgets.Update");

export function createFiles({ fault, record }) {
  const files = []; // { id, tenantId, recordId, name, contentType, content, createdAt, createdBy }
  const deletedRecords = new Set(); // filesKeptWithDeletedRecord: the records whose files are still served
  const keys = new Map(); // "<tenant>:<key>" -> { hash, file }
  const shown = (f) => ({ id: f.id, name: f.name, contentType: f.contentType, size: f.content.length, createdAt: f.createdAt, updatedAt: f.createdAt, createdBy: f.createdBy });

  return {
    // The record's row is gone: its files' rows go in the same unit of work, each with the audit entry of a removal
    // (spec/files.md section 5). filesRowsKeptWithDeletedRecord hides the files (the record is not found) but keeps their rows.
    recordDeleted(recordId, { tenant, actor, traceId }) {
      if (fault === "filesKeptWithDeletedRecord") return deletedRecords.add(recordId);
      if (fault === "filesRowsKeptWithDeletedRecord") return;
      for (let i = files.length - 1; i >= 0; i--) {
        const f = files[i];
        if (f.recordId !== recordId) continue;
        files.splice(i, 1);
        record({ tenantId: tenant, actor, kind: "delete", outcome: "succeeded", resource: { type: "Files.StoredFile", id: f.id }, traceId, changes: [["name", f.name], ["contentType", f.contentType], ["size", f.content.length], ["ownerType", "Widgets.Widget"], ["ownerId", f.recordId]].map(([p, v]) => ({ path: `/${p}`, old: v })) });
      }
    },

    async handle({ route, req, raw, tenant, widget, actor, traceId, res, json, problem, validation }) {
      const notFound = () => problem(404, "Eolent.NotFound", "Not found");
      const entry = (kind, file, more = {}) => record({ tenantId: tenant, actor, kind, outcome: "succeeded", resource: { type: "Files.StoredFile", id: file.id }, traceId, ...more });
      const audited = (file) => [["name", file.name], ["contentType", file.contentType], ["size", file.content.length], ["ownerType", "Widgets.Widget"], ["ownerId", file.recordId]];
      // The record first (F1), then the file of that record (F2).
      const orphan = deletedRecords.has(route.recordId) && route.fileId;
      if (!widget && fault !== "filesOtherTenantRead" && !orphan) return notFound();

      if (!route.fileId && req.method === "GET") {
        const items = files.filter((f) => f.recordId === route.recordId).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
        return json(200, { items: items.map(shown), nextCursor: null });
      }

      if (!route.fileId) {
        const invalid = (code) => validation([{ code, pointer: "/file", detail: `Allowed types: ${Object.keys(TYPES).join(", ")}.` }]);
        let parts;
        try {
          parts = [...(await new Response(raw, { headers: { "content-type": req.headers["content-type"] ?? "" } }).formData()).entries()];
        } catch {
          return invalid("Eolent.Validation.Malformed");
        }
        if (parts.length !== 1 || parts[0][0] !== "file" || typeof parts[0][1] === "string") return invalid("Eolent.Validation.Required");
        const file = parts[0][1];
        const content = Buffer.from(await file.arrayBuffer());
        // eslint-disable-next-line no-control-regex
        const name = fault === "filesPathKept" ? file.name : file.name.split(/[/\\]/).pop().replace(/[\u0000-\u001f\u007f]/g, "");
        if (name === "") return invalid("Eolent.Validation.Required");
        if (name.length > 255) return invalid("Eolent.Validation.TooLong");
        if (content.length > FILES_MAX_BYTES && fault !== "filesNoSizeLimit") return problem(413, "Eolent.PayloadTooLarge", "The file is too large");
        const extension = /\.([^.]+)$/.exec(name)?.[1].toLowerCase();
        if (!TYPES[extension] && fault !== "filesAnyType") return invalid("Files.Upload.TypeNotAllowed");
        if (content.length === 0 && fault !== "filesEmptyAccepted") return invalid("Files.Upload.Empty");
        if (STARTS[extension] && !STARTS[extension].test(content.subarray(0, 16).toString("latin1")) && fault !== "filesContentNotChecked") return invalid("Files.Upload.ContentMismatch");
        const location = (f) => ({ location: `/api/v1/widgets/${route.recordId}/files/${f.id}/content` });
        const key = req.headers["idempotency-key"];
        const hash = createHash("sha256").update(name).update("\0").update(content).digest("hex");
        if (key !== undefined && fault !== "filesKeyIgnored") {
          const seen = keys.get(`${tenant}:${key}`);
          if (seen && seen.hash !== hash) return problem(422, "Eolent.IdempotencyKeyReuse", "Idempotency key reused");
          if (seen) return json(201, shown(seen.file), location(seen.file));
        }
        const contentType = fault === "filesRequestTypeTrusted" && file.type ? file.type : (TYPES[extension] ?? "application/octet-stream");
        const f = { id: randomUUID(), tenantId: tenant, recordId: route.recordId, name, contentType, content, createdAt: new Date().toISOString(), createdBy: actor.id };
        files.push(f);
        if (key !== undefined) keys.set(`${tenant}:${key}`, { hash, file: f });
        if (fault === "filesChangeVersion" && widget) widget.version = String(Number(widget.version) + 1);
        entry("create", f, { changes: audited(f).map(([p, v]) => ({ path: `/${p}`, new: v })) });
        return json(201, shown(f), location(f));
      }

      const f = files.find((x) => x.id === route.fileId && (!x.removed || fault === "filesRemovedServed") && (x.recordId === route.recordId || fault === "filesWrongRecordRead"));
      if (!f) return notFound();
      if (req.method === "DELETE") {
        f.removed = true;
        if (fault !== "filesRemovedServed") files.splice(files.indexOf(f), 1);
        entry("delete", f, { changes: audited(f).map(([p, v]) => ({ path: `/${p}`, old: v })) });
        res.writeHead(204);
        return res.end();
      }
      if (fault !== "filesDownloadNotAudited") entry("read", f);
      const ascii = f.name.replace(/[^\x20-\x7e]|["\\%]/g, "_");
      res.writeHead(200, {
        "content-type": f.contentType,
        "content-length": f.content.length,
        "content-disposition": fault === "filesInline" ? "inline" : `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(f.name).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)}`,
        ...(fault === "filesNoNosniff" ? {} : { "x-content-type-options": "nosniff" }),
        "content-security-policy": "default-src 'none'; sandbox",
        "cache-control": "private, no-store"
      });
      res.end(fault === "filesContentChanged" ? Buffer.from(f.content.toString("utf8")) : f.content);
    }
  };
}
