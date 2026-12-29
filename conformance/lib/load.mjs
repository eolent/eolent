// The identifiers of a load (spec/load.md section 8).

import { createHash, createHmac } from "node:crypto";

// key: the values of the key columns, already written as text.
export function legacyId(source, name, key) {
  const escaped = key.map((v) => v.replaceAll("%", "%25").replaceAll(":", "%3A").replaceAll("+", "%2B")).join("+");
  const full = `${source}:${name}:${escaped}`;
  return full.length <= 100 ? full : `${source}:${name}:${createHash("sha256").update(escaped, "utf8").digest("hex")}`;
}

const hmac = (loadKey, text) => createHmac("sha256", Buffer.from(loadKey, "base64")).update(text, "utf8").digest();

export function loadedId(loadKey, tenantId, entity, id) {
  const b = hmac(loadKey, `${tenantId.toLowerCase()}\n${entity}\n${id}`).subarray(0, 16);
  b[6] = (b[6] & 0x0f) | 0x80;
  b[8] = (b[8] & 0x3f) | 0x80;
  return b.toString("hex").replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, "$1-$2-$3-$4-$5");
}

export const keyFingerprint = (loadKey) => hmac(loadKey, "eolent-load-key").toString("hex");
