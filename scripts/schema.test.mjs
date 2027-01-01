// Tests of rules that live in the manifest schema itself (spec/module.schema.json).

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const ajv = new Ajv2020({ allErrors: true, strict: true, allowUnionTypes: true });
addFormats(ajv);
const validate = ajv.compile(JSON.parse(readFileSync(join(root, "spec", "module.schema.json"), "utf8")));

const manifest = (entity) => ({ manifestVersion: "0.2", name: "x", version: "0.1.0", entities: [entity] });

test("auditReads is accepted alone and with auditing", () => {
  assert.equal(validate(manifest({ name: "A", auditReads: true })), true);
  assert.equal(validate(manifest({ name: "A", auditReads: true, auditing: true })), true);
});

test("auditReads without auditing is rejected", () => {
  assert.equal(validate(manifest({ name: "A", auditReads: true, auditing: false })), false);
});

test("auditing false alone is accepted", () => {
  assert.equal(validate(manifest({ name: "A", auditing: false })), true);
});

const withJob = (job) => ({ manifestVersion: "0.2", name: "x", version: "0.1.0", jobs: [job] });

test("a job with a schedule, calendar, timeout and retry is accepted", () => {
  const job = {
    name: "X.Rates.Load",
    tenancy: "perTenant",
    schedule: { cron: "45 14 * * 1-5", timeZone: "Europe/Prague", calendar: "workingDays:CZ" },
    timeout: "PT5M",
    retry: { maxAttempts: 5, backoff: "PT2M" },
    missedRuns: "skip"
  };
  assert.equal(validate(withJob(job)), true, JSON.stringify(validate.errors));
});

test("a job needs a tenancy and a five-field cron", () => {
  assert.equal(validate(withJob({ name: "X.A.B" })), false);
  assert.equal(validate(withJob({ name: "X.A.B", tenancy: "perTenant", schedule: { cron: "0 0 14 * * *" } })), false);
  assert.equal(validate(withJob({ name: "X.A.B", tenancy: "everywhere" })), false);
});

test("job durations are ISO 8601", () => {
  assert.equal(validate(withJob({ name: "X.A.B", tenancy: "host", timeout: "P1DT2H" })), true);
  assert.equal(validate(withJob({ name: "X.A.B", tenancy: "host", timeout: "5m" })), false);
  assert.equal(validate(withJob({ name: "X.A.B", tenancy: "host", timeout: "PT" })), false);
  assert.equal(validate(withJob({ name: "X.A.B", tenancy: "host", timeout: "P" })), false);
});

const withSetting = (setting) => ({ manifestVersion: "0.2", name: "x", version: "0.1.0", settings: [setting] });

test("a secret setting is global or tenant and has no default (ADR 0020)", () => {
  assert.equal(validate(withSetting({ name: "X.Register.ApiKey", valueType: "secret", scope: "tenant" })), true);
  assert.equal(validate(withSetting({ name: "X.Register.ApiKey", valueType: "secret" })), true);
  assert.equal(validate(withSetting({ name: "X.Register.ApiKey", valueType: "secret", scope: "user" })), false);
  assert.equal(validate(withSetting({ name: "X.Register.ApiKey", valueType: "secret", default: "abc" })), false);
  assert.equal(validate(withSetting({ name: "X.Register.Url", valueType: "string", scope: "user", default: "https://example.org" })), true);
});

const withDependency = (dependency) => ({ manifestVersion: "0.2", name: "x", version: "0.1.0", dependencies: [dependency] });

test("a dependency may be optional (ADR 0023), and optional is a boolean", () => {
  assert.equal(validate(withDependency({ name: "tenants" })), true);
  assert.equal(validate(withDependency({ name: "tenants", versionRange: ">=0.1.0 <1.0.0", optional: true })), true);
  assert.equal(validate(withDependency({ name: "tenants", optional: false })), true);
  assert.equal(validate(withDependency({ name: "tenants", optional: "yes" })), false);
});

test("linesOf names a parent entity and excludes what lines take from it", () => {
  const lines = (extra) => ({ manifestVersion: "0.2", name: "orders", version: "0.1.0", entities: [{ name: "Order" }, { name: "OrderLine", linesOf: "Orders.Order", ...extra }] });
  assert.equal(validate(lines({})), true);
  assert.equal(validate(lines({ linesOf: "Order" })), false);
  assert.equal(validate(lines({ softDelete: true })), false);
  assert.equal(validate(lines({ import: true })), false);
  assert.equal(validate(lines({ recordAccess: { rule: "person", readAll: "Orders.Orders.ReadAll", writeAll: "Orders.Orders.WriteAll" } })), false);
  assert.equal(validate(lines({ softDelete: false, import: false })), true);
});

test("an entity with history is audited tenant data", () => {
  assert.equal(validate(manifest({ name: "Order", history: true })), true);
  assert.equal(validate(manifest({ name: "Order", history: true, tenancy: "boundTenant" })), true);
  assert.equal(validate(manifest({ name: "Order", history: true, tenancy: "none" })), false);
  assert.equal(validate(manifest({ name: "Order", history: true, auditing: false })), false);
  assert.equal(validate(manifest({ name: "OrderLine", linesOf: "X.Order", history: true })), false);
});

test("lines cannot declare bulk", () => {
  assert.equal(validate(manifest({ name: "Order", bulk: true })), true);
  assert.equal(validate(manifest({ name: "OrderLine", linesOf: "X.Order", bulk: true })), false);
});

test("a warning is a 400, and only a warning names a permission", () => {
  const entry = (error) => validate({ manifestVersion: "0.2", name: "x", version: "0.1.0", errors: [{ code: "X.Order.Late", ...error }] });
  assert.equal(entry({ status: 400, warning: true, permission: "X.Orders.Confirm" }), true);
  assert.equal(entry({ status: 409, warning: true }), false);
  assert.equal(entry({ status: 400, permission: "X.Orders.Confirm" }), false);
  assert.equal(entry({ status: 400, warning: false, permission: "X.Orders.Confirm" }), false);
});
