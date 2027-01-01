// A stub of a deployment with public pictures (spec/files.md section 8), used only to prove the runner's category
// "public images". A server of its own, like the soft delete stub.
//
//   node conformance/stub/public-images.mjs [--port 8083] [--fault <name>]
//
// Its "encoding of a copy" knows PNG written by lib/png.mjs (8 bit RGB or RGBA, filter 0 rows; another PNG gets wrong
// pixels), and JPEG only by leaving out the metadata segments.
// Faults (each breaks one rule; selftest-expectations.json says which tests must fail): see FAULTS below.

import { createServer } from "node:http";
import { randomUUID, randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";
import { writePng, pngInfo, pngPixels } from "../lib/png.mjs";

export const PI_TENANT_A = "6b1f0f7e-3b0e-4b8c-8f6f-1a2d6f7c9e10";
export const PI_TENANT_B = "9c2d1a3e-4f5b-4a6c-8d7e-0f1a2b3c4d5e";
export const PI_MAX_SIDE = 32;
export const FAULTS = ["piNeedsToken", "piDownload", "piNoNosniff", "piNotCacheable", "piTokenIsId", "piListOmitsUrl", "piNewAddressEachTime", "piNoPermission", "piOtherTenantPublishes", "piFileOpen", "piPublishesAnything", "piKeepsMetadata", "piNotScaled", "piUnpublishKeeps", "piSameAddressAgain", "piRemoveKeeps", "piDeleteKeeps", "piNotAudited", "piAuditsAddress"];

const all = ["Products.Products.Create", "Products.Products.Read", "Products.Products.Update", "Products.Products.Delete", "Audit.AuditLogs.Read"];
export const PI_TOKENS = {
  "token-pi-admin": { tenant: PI_TENANT_A, permissions: [...all, "Products.Products.PublishImages"] },
  "token-pi-nopublish": { tenant: PI_TENANT_A, permissions: all },
  "token-pi-b": { tenant: PI_TENANT_B, permissions: [...all, "Products.Products.PublishImages"] }
};

const isPng = (b) => pngInfo(b) !== undefined;
const isJpeg = (b) => b.length > 4 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;

function copyOf(bytes, fault) {
  if (fault === "piKeepsMetadata") return bytes;
  if (isJpeg(bytes)) {
    const parts = [bytes.subarray(0, 2)];
    let i = 2;
    while (bytes[i] === 0xff && bytes[i + 1] !== 0xda) {
      const end = i + 2 + bytes.readUInt16BE(i + 2);
      const marker = bytes[i + 1];
      if (!((marker >= 0xe1 && marker <= 0xef) || marker === 0xfe)) parts.push(bytes.subarray(i, end));
      i = end;
    }
    return Buffer.concat([...parts, bytes.subarray(i)]);
  }
  const { width, height, channels } = pngInfo(bytes);
  const pixels = pngPixels(bytes);
  const factor = fault === "piNotScaled" ? 1 : Math.min(1, PI_MAX_SIDE / Math.max(width, height));
  const w = Math.max(1, Math.round(width * factor));
  const h = Math.max(1, Math.round(height * factor));
  const out = Buffer.alloc(w * h * channels);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const from = (Math.floor(y / factor) * width + Math.floor(x / factor)) * channels;
      pixels.copy(out, (y * w + x) * channels, from, from + channels);
    }
  }
  return writePng(w, h, channels, out);
}

// The one part of a multipart body.
function filePart(raw, contentType) {
  const boundary = /boundary=([^;]+)/.exec(contentType ?? "")?.[1];
  if (!boundary) return undefined;
  const start = raw.indexOf("\r\n\r\n") + 4;
  const end = raw.indexOf(`\r\n--${boundary}`, start);
  const name = /filename="([^"]*)"/.exec(raw.toString("latin1", 0, start))?.[1];
  if (start < 4 || end < 0 || name === undefined) return undefined;
  return { name, bytes: raw.subarray(start, end) };
}

export function createPublicImagesStub({ fault, auditDelayMs = 50 } = {}) {
  const records = new Map(); // id -> { id, tenantId }
  const files = new Map(); // id -> { id, recordId, name, bytes, token }
  const publications = new Map(); // token -> { fileId, copy }
  const lastTokens = new Map(); // fileId -> the token it had
  const audit = [];
  const record = (entry) => setTimeout(() => audit.push({ id: randomUUID(), occurredAt: new Date().toISOString(), ...entry }), auditDelayMs);
  const audited = (tenantId, file, value) => {
    if (fault === "piNotAudited") return;
    record({ tenantId, kind: "update", outcome: "succeeded", resource: { type: "Files.StoredFile", id: file.id }, changes: [{ path: "/public", old: !value, new: value }, ...(fault === "piAuditsAddress" ? [{ path: "/publicUrl", new: `/api/v1/public-images/${file.token}` }] : [])] });
  };
  const show = (f, listed = false) => ({ id: f.id, name: f.name, ...(f.token && !(listed && fault === "piListOmitsUrl") ? { publicUrl: `/api/v1/public-images/${f.token}` } : {}) });
  const end = (tenantId, f) => {
    if (!f.token) return;
    audited(tenantId, f, false);
    publications.delete(f.token);
    lastTokens.set(f.id, f.token);
    delete f.token;
  };

  // A picture with the right first bytes and a broken rest is not a picture.
  const tryCopy = (bytes) => {
    try {
      return copyOf(bytes, fault);
    } catch {
      return undefined;
    }
  };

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
    const notFound = () => problem(404, "Eolent.NotFound");
    const noContent = () => res.writeHead(204).end();

    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      const raw = Buffer.concat(chunks);
      const token = /^Bearer (.+)$/.exec(req.headers.authorization ?? "")?.[1];
      const p = PI_TOKENS[token];

      const open = /^\/api\/v1\/public-images\/([^/]+)$/.exec(url.pathname);
      if (open && req.method === "GET") {
        if (fault === "piNeedsToken" && !p) return problem(401, "Eolent.Unauthenticated");
        const publication = publications.get(open[1]);
        if (!publication) return notFound();
        res.writeHead(200, {
          "content-type": isPng(publication.copy) ? "image/png" : "image/jpeg",
          "content-length": publication.copy.length,
          "content-disposition": fault === "piDownload" ? "attachment" : "inline",
          ...(fault === "piNoNosniff" ? {} : { "x-content-type-options": "nosniff" }),
          "content-security-policy": "default-src 'none'; sandbox",
          "cross-origin-resource-policy": "cross-origin",
          etag: `"${open[1]}"`,
          "cache-control": fault === "piNotCacheable" ? "private, no-store" : "public, max-age=3600"
        });
        return res.end(publication.copy);
      }

      const m = /^\/api\/v1\/products(?:\/([^/]+)(?:\/files(?:\/([^/]+)(?:\/(content|public-image))?)?)?)?$/.exec(url.pathname);
      const fileOpen = fault === "piFileOpen" && m?.[3] === "content";
      if (!p && !fileOpen) return problem(401, "Eolent.Unauthenticated");

      if (url.pathname === "/api/v1/audit-logs") {
        const byId = url.searchParams.get("filter[resource.id]");
        return json(200, { items: audit.filter((e) => e.tenantId === p.tenant && (byId === null || e.resource.id === byId)), nextCursor: null });
      }
      if (!m) return notFound();
      const [, recordId, fileId, what] = m;
      const holds = (permission) => p.permissions.includes(permission);
      const forbidden = () => problem(403, "Eolent.Forbidden");

      if (recordId === undefined) {
        if (!holds("Products.Products.Create")) return forbidden();
        const r = { id: randomUUID(), tenantId: p.tenant };
        records.set(r.id, r);
        return json(201, { id: r.id }, { location: `/api/v1/products/${r.id}`, etag: '"1"' });
      }
      const r = records.get(recordId);
      const reachable = r && (fileOpen || r.tenantId === p.tenant || (what === "public-image" && fault === "piOtherTenantPublishes"));
      const f = fileId === undefined ? undefined : files.get(fileId);
      if (!reachable || (fileId !== undefined && f?.recordId !== r.id)) return notFound();

      if (what === "public-image") {
        if (!(holds("Products.Products.PublishImages") || fault === "piNoPermission") || !holds("Products.Products.Update")) return forbidden();
        if (req.method === "DELETE") {
          if (fault === "piUnpublishKeeps") {
            if (f.token) {
              audited(r.tenantId, f, false);
              delete f.token;
            }
          } else end(r.tenantId, f);
          return noContent();
        }
        if (req.method !== "PUT") return problem(405, "Eolent.MethodNotAllowed");
        const picture = isPng(f.bytes) || isJpeg(f.bytes);
        if (!picture && fault !== "piPublishesAnything") return problem(400, "Eolent.Validation", { errors: [{ code: "Files.Public.NotAnImage" }] });
        if (!f.token || fault === "piNewAddressEachTime") {
          const copy = picture ? tryCopy(f.bytes) : f.bytes;
          if (copy === undefined) return problem(400, "Eolent.Validation", { errors: [{ code: "Files.Public.NotAnImage" }] });
          if (f.token) publications.delete(f.token);
          f.token = fault === "piTokenIsId" ? f.id.replaceAll("-", "") : (fault === "piSameAddressAgain" && lastTokens.get(f.id)) || randomBytes(16).toString("base64url");
          publications.set(f.token, { copy });
          audited(r.tenantId, f, true);
        }
        return json(200, show(f));
      }
      if (what === "content") return res.writeHead(200, { "content-type": "application/octet-stream", "content-disposition": "attachment" }).end(f.bytes);

      if (url.pathname.endsWith("/files") || fileId !== undefined) {
        if (req.method === "GET") return json(200, { items: [...files.values()].filter((x) => x.recordId === r.id).map((x) => show(x, true)), nextCursor: null });
        if (!holds("Products.Products.Update")) return forbidden();
        if (req.method === "POST") {
          const part = filePart(raw, req.headers["content-type"]);
          if (!part) return problem(400, "Eolent.Validation");
          const added = { id: randomUUID(), recordId: r.id, name: part.name, bytes: Buffer.from(part.bytes) };
          files.set(added.id, added);
          return json(201, show(added), { location: `/api/v1/products/${r.id}/files/${added.id}/content` });
        }
        if (req.method === "DELETE") {
          if (fault !== "piRemoveKeeps") end(r.tenantId, f);
          files.delete(f.id);
          return noContent();
        }
        return problem(405, "Eolent.MethodNotAllowed");
      }

      if (req.method === "GET") return json(200, { id: r.id }, { etag: '"1"' });
      if (req.method === "DELETE") {
        if (!holds("Products.Products.Delete")) return forbidden();
        for (const x of [...files.values()].filter((y) => y.recordId === r.id)) {
          if (fault !== "piDeleteKeeps") end(r.tenantId, x);
          files.delete(x.id);
        }
        records.delete(r.id);
        return noContent();
      }
      return problem(405, "Eolent.MethodNotAllowed");
    });
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const arg = (name) => args[args.indexOf(name) + 1];
  const port = Number(args.includes("--port") ? arg("--port") : 8083);
  const server = createPublicImagesStub({ fault: args.includes("--fault") ? arg("--fault") : undefined });
  server.listen(port, "127.0.0.1", () => console.log(`public images stub on http://127.0.0.1:${port}`));
}
