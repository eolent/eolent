// Helpers for the imported-module categories (fixtures importedModule; ADR 0017, ADR 0018).

import assert from "node:assert/strict";
import { execSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { request } from "./http.mjs";

export const uuidRe = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const newMarker = () => randomBytes(4).toString("hex");

// Replaces {name} placeholders in every string of a fixtures value. A string that is exactly one placeholder takes
// the value as it is, so "{ref}" becomes the referenced id and not a string that contains it.
export function fill(value, vars) {
  if (typeof value === "string") {
    const whole = /^\{(\w+)\}$/.exec(value);
    if (whole && whole[1] in vars) return vars[whole[1]];
    return value.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m));
  }
  if (Array.isArray(value)) return value.map((v) => fill(v, vars));
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, fill(v, vars)]));
  return value;
}

// The id of a row of the referenced entity, read in the bound tenant.
export async function referencedId(cfg, mod) {
  const res = await request(cfg, { path: `${mod.reference.collectionPath}?limit=1`, principal: "tenantA" });
  assert.equal(res.status, 200, `listing ${mod.reference.collectionPath} as tenant A failed: ${res.status} ${res.text.slice(0, 200)}`);
  const id = res.json?.items?.[0]?.id;
  assert.ok(id, `${mod.reference.collectionPath} has no row in the bound tenant; load the sample shop's seed data`);
  return id;
}

// Creates a row of the imported entity in the bound tenant and returns it with the marker it carries.
export async function createInBoundTenant(cfg, mod, ref) {
  const marker = newMarker();
  const res = await request(cfg, { method: "POST", path: mod.collectionPath, principal: "tenantA", body: fill(mod.createBody, { marker, ref }) });
  assert.equal(res.status, 201, `creating a row of ${mod.collectionPath} as tenant A failed: ${res.status} ${res.text.slice(0, 200)}`);
  assert.ok(res.json?.id, "the created row must have an id");
  return { row: res.json, marker };
}

// Runs one statement against the deployment's database with the command from EOLENT_SQL_COMMAND (or the variable the
// fixtures name), the way the other application would write.
export function runSql(cfg, statement) {
  execSync(cfg.sqlCommand, { input: statement, stdio: ["pipe", "ignore", "pipe"], timeout: cfg.timeoutMs, env: process.env });
}
