// Category: load (spec/load.md). Runs when the deployment claims the capability "load". A load has no HTTP route, so the
// tests use the test-only operation of the conformance host (section 14). Every test has a source name of its own, so
// its records, legacy identifiers and derived ids are its own.

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { loadConfig, needs, multiOnly } from "../lib/config.mjs";
import { request, listAll, waitFor, newTrace } from "../lib/http.mjs";
import { legacyId, loadedId } from "../lib/load.mjs";

const cfg = loadConfig();
// A deployment that does not claim the capability has no such fixtures: the category is skipped, never a crash.
const ld = cfg.fixtures.load ?? { path: "/", entity: "x.y", collectionPath: "/", createBody: {}, reference: {} };
const ref = ld.reference;
const KEY = ld.keyProperty;
const TEXT = ld.textProperty;
const AMOUNT = ld.amountProperty;
const TABLE = "old_records";
const PARTNERS = "old_partners";

const fresh = () => `s${randomUUID().replaceAll("-", "").slice(0, 16)}`;

// An old database of its own: two partners and the given rows.
function old(rows) {
  const source = fresh();
  const data = {
    source,
    tables: {
      [PARTNERS]: [{ id: 1, name: `${source} one` }, { id: 2, name: `${source} two` }],
      [TABLE]: rows.map((r, i) => ({ id: i + 1, number: `${source}-${i + 1}`, title: `title ${i + 1}`, amount: "10.00", partner: 1, ...r }))
    },
    mapping: {
      mappingVersion: "1",
      source,
      timeZone: "UTC",
      entities: [
        { target: ref.entity, from: PARTNERS, key: ["id"], fields: { [ref.nameProperty]: { column: "name" } } },
        {
          target: ld.entity,
          from: TABLE,
          key: ["id"],
          fields: {
            ...Object.fromEntries(Object.entries(ld.createBody).map(([k, v]) => [k, { value: v }])),
            [KEY]: { column: "number" },
            [TEXT]: { column: "title" },
            [AMOUNT]: { column: "amount" },
            [ref.idProperty]: { ref: ref.entity, column: "partner" }
          }
        }
      ],
      checks: [{ id: "amounts", kind: "sum", table: TABLE, columns: ["amount"], target: { entity: ld.entity, field: AMOUNT } }]
    }
  };
  data.row = (id) => data.tables[TABLE].find((r) => r.id === id);
  data.legacy = (id) => legacyId(source, TABLE, [String(id)]);
  data.id = (id, principal = "a") => loadedId(cfg.loadKey, cfg.fixtures.tenants[principal].id, ld.entity, data.legacy(id));
  return data;
}

const call = (data, command, { principal = "tenantA", headers, ...extra } = {}) =>
  request(cfg, { method: "POST", path: ld.path, principal, headers, body: { command, mapping: data.mapping, tables: data.tables, ...extra } });

async function load(data, command = "run", options) {
  const res = await call(data, command, options);
  assert.equal(res.status, 200, `load ${command}: ${res.status} ${res.text.slice(0, 300)}`);
  return res.json;
}

const get = (id, principal = "tenantA") => request(cfg, { path: `${ld.collectionPath}/${id}`, principal });

async function record(data, n) {
  const res = await get(data.id(n));
  assert.equal(res.status, 200, `the loaded record ${n} is not at its derived id: ${res.status}`);
  return res;
}

// Every record of this old database that the collection lists.
async function records(data, principal = "tenantA") {
  const { res, items } = await listAll(cfg, ld.collectionPath, principal);
  assert.equal(res?.status, 200, "the collection cannot be listed in full");
  return items.filter((x) => String(x[KEY]).startsWith(`${data.source}-`));
}

async function changeByHand(data, n, text) {
  const current = await record(data, n);
  const res = await request(cfg, {
    method: "PATCH",
    path: `${ld.collectionPath}/${data.id(n)}`,
    principal: "tenantA",
    headers: { "content-type": "application/merge-patch+json", "if-match": current.headers.get("etag") },
    body: { [TEXT]: text }
  });
  assert.equal(res.status, 200, `changing a loaded record: ${res.status} ${res.text.slice(0, 200)}`);
}

async function entries(query) {
  const res = await request(cfg, { path: `/api/v1/audit-logs?${query}&limit=200`, principal: "tenantA" });
  assert.equal(res.status, 200, `reading the audit log: ${res.status}`);
  return res.json.items;
}

const listedCodes = (report, legacy) => (report.listed ?? []).filter((l) => l.legacyId === legacy).map((l) => l.code);
const countsOf = (report) => report.counts.find((c) => c.entity === ld.entity);

describe("load", { skip: needs(cfg, "cap:load") }, () => {
  test("a plan writes nothing", async () => {
    const data = old([{}, {}]);
    const report = await load(data, "plan");
    assert.deepEqual(report.rejected, []);
    assert.deepEqual(await records(data), []);
  });

  test("a run creates records with derived ids, their values and their references", async () => {
    const data = old([{}, { partner: 2, amount: "7.50" }]);
    const report = await load(data);
    assert.equal(countsOf(report).created, 2);
    const two = (await record(data, 2)).json;
    assert.equal(two[KEY], data.row(2).number);
    assert.equal(Number(two[AMOUNT]), 7.5);
    assert.equal(two[ref.idProperty], loadedId(cfg.loadKey, cfg.fixtures.tenants.a.id, ref.entity, legacyId(data.source, PARTNERS, ["2"])));
    assert.ok(!("legacyId" in two), "the legacy identifier is in the API");
  });

  test("a row that breaks a business rule is loaded and marked, although a create refuses it", async () => {
    const data = old([{ amount: "-5.00" }]);
    const report = await load(data);
    assert.equal(Number((await record(data, 1)).json[AMOUNT]), -5);
    assert.ok(report.marked.some((m) => m.legacyId === data.legacy(1) && m.code === ld.ruleCode && m.id === data.id(1)), "the record is not marked");
    const partnerId = (await record(data, 1)).json[ref.idProperty];
    const created = await request(cfg, { method: "POST", path: ld.collectionPath, principal: "tenantA", body: { ...ld.createBody, [KEY]: `${data.source}-new`, [TEXT]: "x", [AMOUNT]: "-5.00", [ref.idProperty]: partnerId } });
    assert.ok(created.status >= 400 && created.status < 500, `an ordinary create accepted what only a load may: ${created.status}`);
  });

  test("a row that cannot be stored is rejected and the others are loaded", async () => {
    const data = old([{}, { partner: 99 }, {}, {}, {}]);
    data.row(3).number = data.row(1).number; // a repeated unique key
    data.row(4).title = ""; // a required value without a default
    const report = await load(data);
    assert.deepEqual(report.rejected.map((r) => r.legacyId).sort(), [2, 3, 4].map(data.legacy).sort());
    assert.equal((await records(data)).length, 2, "a row after the rejected ones was not loaded");
    const c = countsOf(report);
    assert.equal(c.read, 5);
    assert.equal(c.created + c.rejected, 5);
    assert.equal(report.verdict, "failed");
  });

  test("a rejected row is accepted only by a line with the code of its rejection", async () => {
    const data = old([{}, { partner: 99, amount: "0.00" }]);
    await load(data);
    const report = await load(data, "check");
    assert.equal(report.verdict, "failed");
    const { code } = report.rejected.find((r) => r.legacyId === data.legacy(2));
    const line = { entity: ld.entity, legacyId: data.legacy(2), reason: "typed again by hand" };
    assert.equal((await load(data, "check", { accepted: [line] })).verdict, "failed", "a line without a code accepted a rejected row");
    const other = await load(data, "check", { accepted: [{ ...line, code: `${code}.Other` }] });
    assert.equal(other.verdict, "failed", "a line with another code accepted the rejected row");
    assert.ok(listedCodes(other, data.legacy(2)).includes("unused-acceptance"), "the line that matches nothing is not listed");
    assert.equal((await load(data, "check", { accepted: [{ ...line, code }] })).verdict, "passed");
  });

  test("a run writes one load entry per entity with the count and no entry per record", async () => {
    const data = old([{}, {}]);
    const trace = newTrace();
    await load(data, "run", { headers: { traceparent: trace.header } });
    const found = await waitFor(cfg, async () => {
      const items = await entries(`filter[traceId]=${trace.traceId}`);
      return items.filter((e) => e.action === "load").length >= 2 ? items : undefined;
    });
    assert.ok(found, "the load entries did not appear");
    const mine = found.filter((e) => e.resource?.type === ld.entity);
    assert.equal(mine.length, 1, "not exactly one entry for the entity");
    assert.equal(mine[0].kind, "action");
    assert.equal(mine[0].count, 2);
    assert.equal(mine[0].actor.type, "system");
    assert.equal(mine[0].resource.id, undefined);
    assert.deepEqual(await entries(`filter[resource.id]=${data.id(1)}`), [], "a loaded record has an entry of its own");
  });

  test("a second run changes nothing and writes no entry", async () => {
    const data = old([{}, {}]);
    await load(data);
    const before = (await record(data, 1)).headers.get("etag");
    const trace = newTrace();
    const report = await load(data, "run", { headers: { traceparent: trace.header } });
    assert.equal(countsOf(report).unchanged, 2);
    assert.equal(countsOf(report).created + countsOf(report).updated, 0);
    assert.equal((await record(data, 1)).headers.get("etag"), before);
    assert.equal((await records(data)).length, 2);
    await new Promise((r) => setTimeout(r, 500));
    assert.deepEqual(await entries(`filter[traceId]=${trace.traceId}`), []);
  });

  test("a changed old row updates a record nobody changed", async () => {
    const data = old([{}]);
    await load(data);
    data.row(1).title = "changed in the old system";
    const report = await load(data);
    assert.equal(countsOf(report).updated, 1);
    assert.equal((await record(data, 1)).json[TEXT], "changed in the old system");
  });

  test("a change made in the application is kept, and two changes are a conflict that fails the check", async () => {
    const data = old([{}, {}]);
    await load(data);
    await changeByHand(data, 1, "typed by a person");
    await changeByHand(data, 2, "typed by a person");
    data.row(2).title = "changed in the old system";
    const report = await load(data);
    assert.equal((await record(data, 1)).json[TEXT], "typed by a person");
    assert.equal((await record(data, 2)).json[TEXT], "typed by a person");
    assert.equal(countsOf(report).kept, 2);
    assert.deepEqual(report.conflicts.map((c) => c.legacyId), [data.legacy(2)]);
    assert.equal((await load(data, "check")).verdict, "failed");
    const accepted = [{ entity: ld.entity, legacyId: data.legacy(2), reason: "the new value is right" }];
    assert.equal((await load(data, "check", { accepted })).verdict, "passed");
  });

  test("a deleted record stays deleted, and a gone row is deleted only on request", async () => {
    const data = old([{}, {}]);
    await load(data);
    const current = await record(data, 1);
    const del = await request(cfg, { method: "DELETE", path: `${ld.collectionPath}/${data.id(1)}`, principal: "tenantA", headers: { "if-match": current.headers.get("etag") } });
    assert.equal(del.status, 204, `deleting a loaded record: ${del.status}`);
    let report = await load(data);
    assert.equal((await get(data.id(1))).status, 404, "a deleted record was brought back");
    assert.ok(listedCodes(report, data.legacy(1)).includes("deleted"));
    data.tables[TABLE] = data.tables[TABLE].filter((r) => r.id !== 2);
    report = await load(data);
    assert.ok(listedCodes(report, data.legacy(2)).includes("gone"));
    assert.equal((await get(data.id(2))).status, 200, "a gone row was deleted without being asked");
    await load(data, "run", { options: { deleteGone: true } });
    assert.equal((await get(data.id(2))).status, 404);
  });

  test("a check passes only when old and new sums agree, with no tolerance", async () => {
    const data = old([{ amount: "10.00" }, { amount: "20.00" }]);
    await load(data);
    assert.equal((await load(data, "check")).verdict, "passed");
    data.row(2).amount = "20.01";
    const report = await load(data, "check");
    assert.equal(report.verdict, "failed");
    const sum = report.sums.find((s) => s.check === "amounts");
    assert.equal(Number(sum.difference), -0.01);
    const line = { check: "amounts", difference: sum.difference, reason: "changed after the load" };
    assert.equal((await load(data, "check", { accepted: [line] })).verdict, "passed");
    assert.equal((await load(data, "check", { accepted: [{ ...line, difference: "-0.02" }] })).verdict, "failed");
  });

  test("an accepted difference is compared as a number", async () => {
    const data = old([{ amount: "10.00" }, { amount: "20.00" }]);
    await load(data);
    data.row(2).amount = "19.99";
    const sum = (await load(data, "check")).sums.find((s) => s.check === "amounts");
    assert.equal(Number(sum.difference), 0.01);
    // The same number written in another way: a sign in front and a zero behind.
    const written = `+${sum.difference}${sum.difference.includes(".") ? "0" : ".0"}`;
    const line = { check: "amounts", difference: written, reason: "changed after the load" };
    assert.equal((await load(data, "check", { accepted: [line] })).verdict, "passed", `${written} did not accept ${sum.difference}`);
  });

  test("every accepted line that accepts nothing is listed", async () => {
    const data = old([{}]);
    await load(data);
    const reason = "no longer true";
    const accepted = [
      { entity: ld.entity, legacyId: data.legacy(98), reason },
      { entity: ld.entity, legacyId: data.legacy(99), code: "Eolent.Validation.Required", reason },
      { entity: ld.entity, legacyId: data.legacy(1), reason },
      { check: "amounts", difference: "5", reason },
      { check: "no-such-check", difference: "1", reason }
    ];
    const report = await load(data, "check", { accepted });
    assert.equal(report.verdict, "passed", "a line that accepts nothing failed the check");
    const unused = report.listed.filter((l) => l.code === "unused-acceptance").map((l) => `${l.entity} ${l.legacyId}`);
    assert.deepEqual(unused.sort(), accepted.map((a) => `${a.entity ?? a.check} ${a.legacyId ?? ""}`).sort());
  });

  test("a mapping that names a secret column or is not valid is refused and writes nothing", async () => {
    for (const spoil of [
      (d) => (d.mapping.entities[1].fields[TEXT] = { column: "api_token" }),
      (d) => (d.mapping.entities[1].fields[TEXT] = { column: "title", value: "two rules" })
    ]) {
      const data = old([{ api_token: "not-a-real-token" }]);
      spoil(data);
      const res = await call(data, "run");
      assert.equal(res.status, 400, `the mapping was not refused: ${res.status} ${res.text.slice(0, 200)}`);
      assert.equal(res.json?.code, "Eolent.Validation");
      assert.ok(!res.text.includes("not-a-real-token"), "the answer holds a value of a secret column");
      assert.deepEqual(await records(data), []);
    }
  });

  test("only a confirmed group of duplicates is merged", async () => {
    const data = old([{ partner: 2 }]);
    const group = (of, confirmed) => [1, 2].map((n) => ({ entity: ref.entity, group: "g1", legacyId: legacyId(of.source, PARTNERS, [String(n)]), survivor: n === 1 ? "yes" : "no", confirmed }));
    const partnerId = (n) => loadedId(cfg.loadKey, cfg.fixtures.tenants.a.id, ref.entity, legacyId(data.source, PARTNERS, [String(n)]));
    const other = old([{ partner: 2 }]);
    await load(other, "run", { merge: group(other, "") });
    assert.equal((await record(other, 1)).json[ref.idProperty], loadedId(cfg.loadKey, cfg.fixtures.tenants.a.id, ref.entity, legacyId(other.source, PARTNERS, ["2"])), "an unconfirmed pair was merged");
    const report = await load(data, "run", { merge: group(data, "yes") });
    assert.equal((await record(data, 1)).json[ref.idProperty], partnerId(1), "the reference does not point to the survivor");
    assert.equal(report.merged.length, 1);
    assert.equal(report.merged[0].into, legacyId(data.source, PARTNERS, ["1"]));
  });

  test("another tenant sees none of the loaded records", { skip: multiOnly(cfg) || needs(cfg, "tenantB") }, async () => {
    const data = old([{}]);
    await load(data);
    assert.equal((await get(data.id(1), "tenantB")).status, 404);
    assert.deepEqual(await records(data, "tenantB"), []);
  });
});
