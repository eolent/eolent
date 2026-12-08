// Category: secret settings (spec/settings.md, sections 2 to 4). Runs when the deployment claims the capability
// "secretSettings"; the fixtures name a declared secret setting with scope tenant. Each value written here is a fresh
// random marker, so finding it anywhere in a response or an audit entry is a leak.

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { loadConfig, needs, multiOnly } from "../lib/config.mjs";
import { request, waitFor, newTrace } from "../lib/http.mjs";
import { assertProblem } from "../lib/problem.mjs";

const cfg = loadConfig();
const setting = cfg.fixtures.secretSettings?.name;
const item = (host) => `/api/v1/${host ? "host-settings" : "settings"}/${encodeURIComponent(setting)}`;
const marker = () => `conformance-secret-${randomBytes(12).toString("hex")}`;
const put = (principal, value, { host = false, headers = {} } = {}) => request(cfg, { method: "PUT", path: item(host), principal, body: { value }, headers });

describe("secret settings", { skip: needs(cfg, "cap:secretSettings") }, () => {
  test("a secret setting's value is never returned, only isSet and updatedAt", async () => {
    const value = marker();
    const set = await put("tenantA", value);
    assert.equal(set.status, 200, `setting the value: ${set.status} ${set.text.slice(0, 200)}`);
    assert.ok(!set.text.includes(value), "the answer to the write contains the value");
    const read = await request(cfg, { path: item(), principal: "tenantA" });
    assert.equal(read.status, 200);
    assert.equal(read.json.isSet, true);
    assert.ok(typeof read.json.updatedAt === "string" && !Number.isNaN(Date.parse(read.json.updatedAt)), "updatedAt must be a timestamp");
    assert.ok(!("value" in read.json), "a secret setting has no value property");
    assert.ok(!read.text.includes(value), "the read contains the value");
    const list = await request(cfg, { path: "/api/v1/settings", principal: "tenantA" });
    assert.equal(list.status, 200);
    assert.ok(list.json.items.some((s) => s.name === setting), "the list must contain the secret setting");
    assert.ok(!list.text.includes(value), "the list contains the value");
  });

  test("clearing a secret setting makes isSet false, and an empty value is refused", async () => {
    assert.equal((await put("tenantA", marker())).status, 200);
    const empty = await put("tenantA", "");
    assertProblem(empty, { status: 400, code: "Eolent.Validation" });
    assert.equal((await request(cfg, { path: item(), principal: "tenantA" })).json?.isSet, true, "the refused write must not clear the value");
    const clear = await request(cfg, { method: "DELETE", path: item(), principal: "tenantA" });
    assert.equal(clear.status, 204);
    const read = await request(cfg, { path: item(), principal: "tenantA" });
    assert.equal(read.json?.isSet, false);
  });

  test("a secret setting of one tenant is not set for another", { skip: multiOnly(cfg) }, async () => {
    const value = marker();
    assert.equal((await put("tenantA", value)).status, 200);
    await request(cfg, { method: "DELETE", path: item(), principal: "tenantB" });
    const other = await request(cfg, { path: item(), principal: "tenantB" });
    assert.equal(other.status, 200);
    assert.equal(other.json.isSet, false, "tenant A's value is set for tenant B");
    assert.ok(!other.text.includes(value));
  });

  test("the audit entry of a secret change is redacted", { skip: needs(cfg, "cap:audit") }, async () => {
    const value = marker();
    const trace = newTrace();
    assert.equal((await put("tenantA", value, { headers: { traceparent: trace.header } })).status, 200);
    const entry = await waitFor(cfg, async () => {
      const log = await request(cfg, { path: `/api/v1/audit-logs?filter[traceId]=${trace.traceId}`, principal: "tenantA" });
      return log.status === 200 ? log.json.items?.find((e) => e.traceId === trace.traceId && e.kind === "update") : undefined;
    });
    assert.ok(entry, "no audit entry appeared for the change");
    assert.ok(!JSON.stringify(entry).includes(value), "the audit entry contains the value");
    const change = entry.changes?.find((c) => c.path === "/value");
    assert.ok(change, "the entry must record the change of /value");
    assert.equal(change.redacted, true);
    assert.ok(!("old" in change) && !("new" in change), "a redacted change has no old and no new");
  });

  test("a host principal sets and reads a global secret value without seeing it", { skip: multiOnly(cfg) || needs(cfg, "host") }, async () => {
    const value = marker();
    const set = await put("host", value, { host: true });
    assert.equal(set.status, 200, `the host write: ${set.status} ${set.text.slice(0, 200)}`);
    const read = await request(cfg, { path: item(true), principal: "host" });
    assert.equal(read.status, 200);
    assert.equal(read.json.isSet, true);
    assert.ok(!("value" in read.json) && !read.text.includes(value), "the host read contains the value");
    const list = await request(cfg, { path: "/api/v1/host-settings", principal: "host" });
    assert.ok(list.status === 200 && !list.text.includes(value), "the host list contains the value");
    await request(cfg, { method: "DELETE", path: item(true), principal: "host" });
  });
});
