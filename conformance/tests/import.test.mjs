// Category: import (spec/import.md). Runs when the deployment claims the capability "import". The fixtures name an entity
// with import true, a unique key and a reference to another entity. Every test uses keys and names of its own.

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { loadConfig, needs, multiOnly } from "../lib/config.mjs";
import { request, listAll, waitFor, newTrace } from "../lib/http.mjs";
import { assertProblem } from "../lib/problem.mjs";

const cfg = loadConfig();
// A deployment that does not claim the capability has no such fixtures: the category is skipped, never a crash.
const im = cfg.fixtures.import ?? { collectionPath: "/", row: {}, keyProperty: "key", resourceType: "x", reference: {}, maxRows: 1, principals: {} };
const ref = im.reference;
const action = `${im.collectionPath}/actions/import`;

const fresh = () => `im${randomUUID().replaceAll("-", "").slice(0, 16)}`;

async function partner(name = fresh(), principal = "tenantA") {
  const res = await request(cfg, { method: "POST", path: ref.collectionPath, principal, body: { ...ref.createBody, [ref.nameProperty]: name } });
  assert.equal(res.status, 201, `creating a ${ref.collectionPath} record: ${res.status} ${res.text.slice(0, 200)}`);
  return { id: res.json.id, name };
}

// A right row with a key of its own that names the referenced record by text.
const row = (name, extra = {}) => ({ ...im.row, [im.keyProperty]: fresh(), [ref.textProperty]: name, ...extra });

const send = (rows, { dryRun = true, principal = "tenantA", headers } = {}) => request(cfg, { method: "POST", path: action, principal, headers, body: { dryRun, rows } });

async function run(rows, options = {}) {
  const res = await send(rows, options);
  assert.equal(res.status, 200, `import: ${res.status} ${res.text.slice(0, 300)}`);
  assert.equal(res.json.dryRun, options.dryRun ?? true, "the answer does not say whether it was a check");
  assert.ok(Array.isArray(res.json.errors), "the answer has no errors array");
  return res.json;
}

async function records(principal = "tenantA") {
  const { res, items } = await listAll(cfg, im.collectionPath, principal);
  assert.equal(res?.status, 200, "the collection cannot be listed in full");
  return items;
}
const withKeys = async (rows) => {
  const keys = new Set(rows.map((r) => r[im.keyProperty]));
  return (await records()).filter((x) => keys.has(x[im.keyProperty]));
};

async function logged(query) {
  const res = await request(cfg, { path: `/api/v1/audit-logs?${query}`, principal: "tenantA" });
  assert.equal(res.status, 200, `reading the audit log: ${res.status}`);
  return res.json.items;
}
// The audit log has no filter on the action, so the entries of the request are picked from all of its entries.
const importEntries = async (traceId) => (await logged(`filter[traceId]=${traceId}`)).filter((e) => e.action === "import");

// Which rows have errors, and with what code and field.
const found = (answer) => answer.errors.map((e) => `${e.row} ${e.field ?? "-"} ${e.code}`).sort();

describe("import", { skip: needs(cfg, "cap:import") }, () => {
  test("a check reports every wrong row with its position, field and code", async () => {
    const p = await partner();
    const rows = [row(p.name), row(fresh()), row(p.name, { [im.requiredProperty]: undefined })];
    const answer = await run(rows);
    assert.deepEqual(found(answer), [`2 ${ref.textProperty} Eolent.Validation.UnknownValue`, `3 ${im.requiredProperty} Eolent.Validation.Required`]);
    assert.equal(answer.wouldCreate, 1);
    assert.equal(answer.skipped, 0);
    assert.equal(answer.created, undefined, "a check does not say created");
  });

  test("a check writes no record and no audit entry", async () => {
    const p = await partner();
    const rows = [row(p.name), row(p.name)];
    const trace = newTrace();
    const answer = await run(rows, { headers: { traceparent: trace.header } });
    assert.equal(answer.wouldCreate, 2);
    assert.deepEqual(await withKeys(rows), [], "a check created records");
    // A real import after it is waited for, so that an entry of the check had the time to arrive.
    const later = newTrace();
    await run([row(p.name)], { dryRun: false, headers: { traceparent: later.header } });
    assert.ok(await waitFor(cfg, async () => (await importEntries(later.traceId)).length), "no entry of the import");
    assert.deepEqual(await logged(`filter[traceId]=${trace.traceId}`), [], "a check wrote audit entries");
  });

  test("a check uses up no number", { skip: !im.serialProperty && "the fixtures name no numbered property" }, async () => {
    const p = await partner();
    const serial = async () => {
      const r = row(p.name);
      await run([r], { dryRun: false });
      return (await withKeys([r]))[0][im.serialProperty];
    };
    const first = await serial();
    await run([row(p.name), row(p.name)]);
    assert.equal(Number(await serial()), Number(first) + 1, "the check used up numbers");
  });

  test("with a wrong row nothing is created", async () => {
    const p = await partner();
    const rows = [row(p.name), row(fresh())];
    const answer = await run(rows, { dryRun: false });
    assert.equal(answer.created, 0);
    assert.equal(answer.errors.length, 1);
    assert.deepEqual(await withKeys(rows), [], "right rows were created next to a wrong one");
  });

  test("right rows are created, each with its entry, and the import has one entry with the count", async () => {
    const p = await partner();
    const rows = [row(p.name), row(`  ${p.name.toUpperCase()} `)];
    const trace = newTrace();
    const answer = await run(rows, { dryRun: false, headers: { traceparent: trace.header } });
    assert.equal(answer.created, 2);
    assert.deepEqual(answer.errors, []);
    const made = await withKeys(rows);
    assert.equal(made.length, 2);
    for (const x of made) assert.equal(x[ref.idProperty], p.id, "the name was not turned into the id");
    const entries = await waitFor(cfg, async () => {
      const all = await logged(`filter[traceId]=${trace.traceId}`);
      return all.filter((e) => e.kind === "create").length === 2 && all.some((e) => e.action === "import") && all;
    });
    assert.ok(entries, "the create entries and the import entry did not both arrive");
    const own = entries.filter((e) => e.action === "import");
    assert.equal(own.length, 1, "not exactly one import entry");
    assert.equal(own[0].kind, "action");
    assert.equal(own[0].resource.type, im.resourceType);
    assert.equal(own[0].resource.id, undefined);
    assert.equal(own[0].count, 2);
  });

  test("the same rows sent again are skipped", async () => {
    const p = await partner();
    const rows = [row(p.name), row(p.name)];
    await run(rows, { dryRun: false });
    const checked = await run(rows);
    assert.equal(checked.skipped, 2);
    assert.equal(checked.wouldCreate, 0);
    const again = await run(rows, { dryRun: false });
    assert.equal(again.created, 0);
    assert.equal(again.skipped, 2);
    assert.deepEqual(again.errors, []);
    assert.equal((await withKeys(rows)).length, 2);
  });

  test("a row that exists and is wrong is reported, not skipped", async () => {
    const p = await partner();
    const one = row(p.name);
    await run([one], { dryRun: false });
    const answer = await run([{ ...one, [ref.textProperty]: fresh() }]);
    assert.deepEqual(found(answer), [`1 ${ref.textProperty} Eolent.Validation.UnknownValue`]);
    assert.equal(answer.skipped, 0);
  });

  test("two rows with one key are errors of both", async () => {
    const p = await partner();
    const one = row(p.name);
    const rows = [one, row(p.name), { ...one }];
    const answer = await run(rows, { dryRun: false });
    assert.deepEqual(found(answer), [`1 ${im.keyProperty} Eolent.Validation.Duplicate`, `3 ${im.keyProperty} Eolent.Validation.Duplicate`]);
    assert.equal(answer.created, 0);
    assert.deepEqual(await withKeys(rows), []);
  });

  test("two keys are the same exactly when a create refuses the second", async () => {
    const p = await partner();
    const one = row(p.name);
    await run([one], { dryRun: false });
    const upper = one[im.keyProperty].toUpperCase();
    const pair = row(p.name);
    const existing = await run([{ ...one, [im.keyProperty]: upper }]);
    const together = await run([pair, { ...pair, [im.keyProperty]: pair[im.keyProperty].toUpperCase() }]);
    const res = await request(cfg, { method: "POST", path: im.collectionPath, principal: "tenantA", body: { ...im.row, [im.keyProperty]: upper, [ref.idProperty]: p.id } });
    assert.ok([201, 409, 422].includes(res.status), `creating a record: ${res.status} ${res.text.slice(0, 200)}`);
    const same = res.status !== 201;
    assert.equal(existing.skipped, same ? 1 : 0, `a create ${same ? "refuses" : "accepts"} a key that differs only in case, and the import does not`);
    assert.deepEqual(found(together), same ? [1, 2].map((n) => `${n} ${im.keyProperty} Eolent.Validation.Duplicate`) : [], "two rows of one request are compared differently from a create");
  });

  test("a row that breaks another unique rule is an error of that row", { skip: !im.uniqueProperty && "the fixtures name no other unique property" }, async () => {
    const p = await partner();
    const taken = fresh();
    await run([row(p.name, { [im.uniqueProperty]: taken })], { dryRun: false });
    const twice = fresh();
    const rows = [row(p.name, { [im.uniqueProperty]: taken }), row(p.name, { [im.uniqueProperty]: twice }), row(p.name, { [im.uniqueProperty]: twice }), row(fresh())];
    for (const dryRun of [true, false]) {
      const answer = await run(rows, { dryRun });
      assert.deepEqual([...new Set(answer.errors.map((e) => e.row))].sort(), [1, 3, 4], "not exactly the wrong rows are reported");
      // The module's own code for the duplicate, or the platform's where it has none (spec/import.md section 5).
      for (const e of answer.errors.filter((x) => x.row !== 4)) assert.equal(e.code, im.uniqueCode ?? "Eolent.Validation.Duplicate", "the code of a duplicate");
    }
    assert.deepEqual(await withKeys(rows), []);
  });

  test("a property the create request does not declare is an error of the row", async () => {
    const p = await partner();
    const answer = await run([row(p.name, { id: randomUUID() })]);
    assert.deepEqual(found(answer), ["1 id Eolent.Validation.UnknownValue"]);
  });

  test("a name that two records have is ambiguous", { skip: ref.uniqueName && "the referenced entity's names are unique" }, async () => {
    const name = fresh();
    await partner(name);
    await partner(name);
    assert.deepEqual(found(await run([row(name)])), [`1 ${ref.textProperty} Eolent.Validation.Ambiguous`]);
  });

  test("an id and a name for one reference together are an error", async () => {
    const p = await partner();
    const answer = await run([row(p.name, { [ref.idProperty]: p.id })]);
    assert.deepEqual(found(answer), [`1 ${ref.textProperty} Eolent.Validation.Invalid`]);
  });

  test("a name that only another tenant has matches nothing", { skip: multiOnly(cfg) || needs(cfg, "tenantB") }, async () => {
    const theirs = await partner(fresh(), "tenantB");
    assert.deepEqual(found(await run([row(theirs.name)])), [`1 ${ref.textProperty} Eolent.Validation.UnknownValue`]);
  });

  test("a key that only another tenant has is free", { skip: multiOnly(cfg) || needs(cfg, "tenantB") }, async () => {
    const theirs = row((await partner(fresh(), "tenantB")).name);
    assert.equal((await run([theirs], { dryRun: false, principal: "tenantB" })).created, 1);
    const mine = { ...theirs, [ref.textProperty]: (await partner()).name };
    const answer = await run([mine], { dryRun: false });
    assert.deepEqual([answer.created, answer.skipped, answer.errors], [1, 0, []], "another tenant's key is skipped or refused, which also tells that it exists");
  });

  test("a caller without the import permission is refused", { skip: needs(cfg, "im.creator") }, async () => {
    const res = await send([row(fresh())], { principal: "im.creator" });
    assertProblem(res, { status: 403, code: "Eolent.Forbidden" });
  });

  test("a caller without the create permission is refused", { skip: needs(cfg, "im.importer") }, async () => {
    const res = await send([row(fresh())], { principal: "im.importer" });
    assertProblem(res, { status: 403, code: "Eolent.Forbidden" });
  });

  test("more rows than the limit, no rows and a missing dryRun are refused as a whole", async () => {
    const p = await partner();
    const over = Array.from({ length: im.maxRows + 1 }, () => row(p.name));
    assertProblem(await send(over), { status: 400, code: "Eolent.Validation" });
    assertProblem(await send([]), { status: 400, code: "Eolent.Validation" });
    assertProblem(await request(cfg, { method: "POST", path: action, principal: "tenantA", body: { rows: [row(p.name)] } }), { status: 400, code: "Eolent.Validation" });
  });
});
