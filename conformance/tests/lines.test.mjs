// Category: lines (spec/lines.md). Runs when the deployment claims the capability "lines". The fixtures name an entity
// with lines and soft delete, and optionally one without soft delete and one with own records. Every test makes records
// of its own.

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { loadConfig, needs, multiOnly } from "../lib/config.mjs";
import { request, listAll, waitFor, newTrace } from "../lib/http.mjs";
import { assertProblem, assertValidationItems } from "../lib/problem.mjs";

const cfg = loadConfig();
// A deployment that does not claim the capability has no such fixtures: the category is skipped, never a crash.
const ln = cfg.fixtures.lines ?? { collectionPath: "/", record: {}, line: {}, lineCollectionPath: "/", parentProperty: "x", textProperty: "x", change: {}, computed: {}, incompleteWithout: "x", maxLines: 1, principals: {} };

const fresh = () => `ln${randomUUID().replaceAll("-", "").slice(0, 16)}`;
const one = (path, id) => `${path}/${id}`;
const item = (i, property) => `/lines/${i}${property ? `/${property}` : ""}`;

// A right line with a text of its own, so that a test can tell its lines apart.
const line = (extra = {}, kind = ln) => ({ ...kind.line, [ln.textProperty]: fresh(), ...extra });
const body = (lines, kind = ln, extra = {}) => ({ ...kind.record, lines, ...extra });
const texts = (lines) => lines.map((l) => l[ln.textProperty]);

const post = (value, { kind = ln, principal = "tenantA", headers } = {}) => request(cfg, { method: "POST", path: kind.collectionPath, principal, headers, body: value });
const get = (id, { kind = ln, principal = "tenantA" } = {}) => request(cfg, { path: one(kind.collectionPath, id), principal });

async function read(id, options) {
  const res = await get(id, options);
  assert.equal(res.status, 200, `reading the record: ${res.status} ${res.text.slice(0, 200)}`);
  assert.ok(Array.isArray(res.json.lines), "the record has no lines array");
  return res.json;
}

async function create(lines, { kind = ln, principal = "tenantA", headers } = {}) {
  const res = await post(body(lines, kind), { kind, principal, headers });
  assert.equal(res.status, 201, `creating a record with lines: ${res.status} ${res.text.slice(0, 300)}`);
  return read(res.json.id, { kind, principal });
}

const patch = (record, value, { kind = ln, principal = "tenantA", headers = {}, version = record.version } = {}) =>
  request(cfg, {
    method: "PATCH",
    path: one(kind.collectionPath, record.id),
    principal,
    headers: { "content-type": "application/merge-patch+json", ...(version === null ? {} : { "if-match": `"${version}"` }), ...headers },
    body: value
  });

async function save(record, value, options) {
  const res = await patch(record, value, options);
  assert.equal(res.status, 200, `updating the record: ${res.status} ${res.text.slice(0, 300)}`);
  return read(record.id, options);
}

const remove = (record, { kind = ln, principal = "tenantA", headers = {} } = {}) =>
  request(cfg, { method: "DELETE", path: one(kind.collectionPath, record.id), principal, headers: { "if-match": `"${record.version}"`, ...headers } });

// The lines of one record in the line list, or null when the list is refused.
async function listed(recordId, { kind = ln, principal = "tenantA" } = {}) {
  const res = await request(cfg, { path: `${kind.lineCollectionPath}?filter[${kind.parentProperty}]=${recordId}&limit=200`, principal });
  assert.equal(res.status, 200, `the line list: ${res.status} ${res.text.slice(0, 200)}`);
  return res.json.items;
}
async function allLines({ kind = ln, principal = "tenantA" } = {}) {
  const { res, items } = await listAll(cfg, kind.lineCollectionPath, principal);
  assert.equal(res?.status, 200, "the line list cannot be listed in full");
  return items;
}

// The status and the (code, pointer) items of a refusal.
function refused(res) {
  const problem = assertProblem(res, { status: 400, code: "Eolent.Validation" });
  assertValidationItems(problem);
  return problem.errors.map((e) => `${e.pointer} ${e.code}`).sort();
}
const items = (...pairs) => pairs.map(([pointer, code]) => `${pointer} Eolent.Validation.${code}`).sort();

const preview = (value, { principal = "tenantA", headers } = {}) => request(cfg, { method: "POST", path: `${ln.collectionPath}/actions/preview`, principal, headers, body: value });
async function previewed(value, options) {
  const res = await preview(value, options);
  assert.equal(res.status, 200, `preview: ${res.status} ${res.text.slice(0, 300)}`);
  assert.ok(Array.isArray(res.json.lines), "the preview has no lines array");
  assert.equal(res.json.lines.length, value.lines?.length ?? 0, "the preview does not have one item for each line");
  return res.json;
}
// The computed values of a record or of a preview.
const figures = (r) => ({ record: r[ln.computed.record], lines: r.lines.map((l) => l[ln.computed.line]) });

async function logged(traceId, principal = "tenantA") {
  const res = await request(cfg, { path: `/api/v1/audit-logs?filter[traceId]=${traceId}&limit=200`, principal });
  assert.equal(res.status, 200, `reading the audit log: ${res.status}`);
  return res.json.items;
}
// Waits for at least n entries of the request, then a little longer for one too many.
async function entries(traceId, n) {
  assert.ok(await waitFor(cfg, async () => (await logged(traceId)).length >= n), `fewer than ${n} audit entries of the request`);
  await new Promise((r) => setTimeout(r, 300));
  return logged(traceId);
}
// What each entry says: whose it is, what happened and to which record it belongs.
const said = (all) => all.map((e) => `${e.resource?.type} ${e.resource?.id} ${e.kind} ${e.parent ? `${e.parent.type} ${e.parent.id}` : "-"}`).sort();
const ofRecord = (r, kind) => `${ln.resourceType} ${r.id} ${kind} -`;
const ofLine = (r, l, kind) => `${ln.lineResourceType} ${l.id} ${kind} ${ln.resourceType} ${r.id}`;
const traced = () => {
  const t = newTrace();
  return { headers: { traceparent: t.header }, traceId: t.traceId };
};

describe("lines", { skip: needs(cfg, "cap:lines") }, () => {
  test("a create with lines saves them in the order of the array", async () => {
    const sent = [line(), line(), line()];
    const made = await create(sent);
    assert.deepEqual(texts(made.lines), texts(sent));
    assert.equal(new Set(made.lines.map((l) => l.id)).size, 3, "the lines have no ids of their own");
    assert.equal(typeof made.version, "string", "the record has no version");
    assert.deepEqual((await create([])).lines, [], "a record without lines has an empty array");
  });

  test("the list of the records does not carry the lines", async () => {
    const made = await create([line()]);
    const { res, items: all } = await listAll(cfg, ln.collectionPath, "tenantA");
    assert.equal(res?.status, 200);
    const mine = all.find((x) => x.id === made.id);
    assert.ok(mine, "the record is not listed");
    assert.equal(mine.lines, undefined, "an item of the list carries the lines");
  });

  test("a patch adds, changes and removes lines, in the order sent", async () => {
    const made = await create([line(), line(), line()]);
    const [a, , c] = made.lines;
    const added = line();
    const after = await save(made, { lines: [c, added, { ...a, [ln.change.property]: ln.change.value }] });
    assert.deepEqual(texts(after.lines), texts([c, added, a]), "not the lines sent, in the order sent");
    assert.equal(after.lines[0].id, c.id, "a line with an id is not that line any more");
    assert.equal(after.lines[2].id, a.id);
    assert.equal(after.lines[2][ln.change.property], ln.change.value, "the change of a line is not saved");
    assert.deepEqual((await listed(made.id)).map((l) => l.id), after.lines.map((l) => l.id), "the line list does not follow");
  });

  test("a patch without lines leaves them, and an empty array removes them all", async () => {
    const made = await create([line(), line()]);
    const kept = await save(made, { ...ln.recordChange });
    assert.deepEqual(kept.lines.map((l) => l.id), made.lines.map((l) => l.id), "a patch without lines touched them");
    assert.deepEqual(refused(await patch(kept, { lines: null })), items(["/lines", "Invalid"]));
    assert.equal((await read(made.id)).lines.length, 2, "null removed the lines");
    assert.deepEqual((await save(kept, { lines: [] })).lines, []);
    assert.deepEqual(await listed(made.id), []);
  });

  test("a change of lines alone moves the version of the record", async () => {
    const made = await create([line(), line()]);
    const changed = await save(made, { lines: [{ ...made.lines[0], [ln.change.property]: ln.change.value }, made.lines[1]] });
    assert.notEqual(changed.version, made.version, "a changed line did not move the version");
    const reordered = await save(changed, { lines: [...changed.lines].reverse() });
    assert.notEqual(reordered.version, changed.version, "a new order did not move the version");
    const fewer = await save(reordered, { lines: [reordered.lines[0]] });
    assert.notEqual(fewer.version, reordered.version, "a removed line did not move the version");
  });

  test("a stale version or none changes no line", async () => {
    const made = await create([line()]);
    const current = await save(made, { lines: [...made.lines, line()] });
    assertProblem(await patch(current, { lines: [] }, { version: made.version }), { status: 412, code: "Eolent.PreconditionFailed" });
    assertProblem(await patch(current, { lines: [] }, { version: null }), { status: 428, code: "Eolent.PreconditionRequired" });
    assert.deepEqual((await read(made.id)).lines, current.lines);
  });

  test("a create with wrong lines saves nothing and names every wrong one", async () => {
    const marker = fresh();
    const good = line({ [ln.textProperty]: marker });
    const wrong = () => line({ [ln.textProperty]: undefined });
    const res = await post(body([good, wrong(), line(), wrong()], ln, { [ln.requiredProperty]: undefined }));
    assert.deepEqual(refused(res), items([`/${ln.requiredProperty}`, "Required"], [item(1, ln.textProperty), "Required"], [item(3, ln.textProperty), "Required"]));
    assert.ok(!(await allLines()).some((l) => l[ln.textProperty] === marker), "a right line was saved next to a wrong one");
    assert.deepEqual(refused(await post(body("none"))), items(["/lines", "Invalid"]));
    assert.deepEqual(refused(await post(body([line(), 7]))), items([item(1), "Invalid"]));
  });

  test("a patch with a wrong line changes nothing", async () => {
    const made = await create([line(), line()]);
    const res = await patch(made, { ...ln.recordChange, lines: [{ ...made.lines[0], [ln.change.property]: ln.change.value }, line({ [ln.textProperty]: undefined }), line()] });
    assert.deepEqual(refused(res), items([item(1, ln.textProperty), "Required"]));
    assert.deepEqual(await read(made.id), made, "a refused patch changed the record");
  });

  test("an id that is not a line of the record is an error of that line", async () => {
    const other = await create([line()]);
    const made = await create([line()]);
    const stranger = { ...other.lines[0] };
    const res = await patch(made, { lines: [made.lines[0], stranger, line({ id: randomUUID() })] });
    assert.deepEqual(refused(res), items([item(1, "id"), "UnknownValue"], [item(2, "id"), "UnknownValue"]));
    assert.deepEqual((await read(other.id)).lines, other.lines, "the line of another record was touched");
    assert.deepEqual((await read(made.id)).lines, made.lines);
    assert.deepEqual(refused(await post(body([stranger]))), items([item(0, "id"), "UnknownValue"]));
    assert.deepEqual((await read(other.id)).lines, other.lines, "a create took the line of another record");
  });

  test("one id in two lines is an error of both", async () => {
    const made = await create([line()]);
    const res = await patch(made, { lines: [made.lines[0], line(), made.lines[0]] });
    assert.deepEqual(refused(res), items([item(0, "id"), "Duplicate"], [item(2, "id"), "Duplicate"]));
    assert.deepEqual((await read(made.id)).lines, made.lines);
  });

  test("an id of a line of another tenant is an error of that line", { skip: multiOnly(cfg) || needs(cfg, "tenantB") }, async () => {
    const theirs = await create([line()], { principal: "tenantB" });
    const made = await create([line()]);
    const res = await patch(made, { lines: [made.lines[0], theirs.lines[0]] });
    assert.deepEqual(refused(res), items([item(1, "id"), "UnknownValue"]));
    assert.deepEqual((await read(theirs.id, { principal: "tenantB" })).lines, theirs.lines, "another tenant's line was touched");
  });

  test("a rule between the lines is judged on the set as it will be after the save", { skip: !ln.uniqueLineProperty && "the fixtures name no property that is unique among the lines" }, async () => {
    const { name, code = "Eolent.Validation.Duplicate" } = ln.uniqueLineProperty ?? {};
    const value = () => fresh().slice(0, 12);
    const [first, second, third] = [value(), value(), value()];
    const made = await create([line({ [name]: first }), line({ [name]: second })]);
    const [a, b] = made.lines;
    const swapped = await save(made, { lines: [{ ...a, [name]: second }, { ...b, [name]: first }] });
    assert.deepEqual(swapped.lines.map((l) => l[name]), [second, first], "the two values were not swapped");
    const taken = await save(swapped, { lines: [swapped.lines[0], line({ [name]: first })] });
    assert.deepEqual(taken.lines.map((l) => l[name]), [second, first], "a new line did not take the value of the removed one");
    const both = (i, j) => [`${item(i, name)} ${code}`, `${item(j, name)} ${code}`].sort();
    assert.deepEqual(refused(await patch(taken, { lines: [taken.lines[0], taken.lines[1], line({ [name]: second })] })), both(0, 2));
    assert.deepEqual(refused(await post(body([line({ [name]: third }), line(), line({ [name]: third })]))), both(0, 2));
    assert.deepEqual((await read(made.id)).lines, taken.lines);
    // Another record may have the same value.
    await create([line({ [name]: second })]);
  });

  test("as many lines as the limit are saved, and one more is refused", async () => {
    const full = Array.from({ length: ln.maxLines }, () => line());
    const made = await create(full);
    assert.equal(made.lines.length, ln.maxLines);
    const marker = fresh();
    assert.deepEqual(refused(await post(body([...full, line({ [ln.textProperty]: marker })]))), items(["/lines", "OutOfRange"]));
    assert.ok(!(await allLines()).some((l) => l[ln.textProperty] === marker));
    assert.deepEqual(refused(await patch(made, { lines: [...made.lines, line()] })), items(["/lines", "OutOfRange"]));
    assert.equal((await read(made.id)).lines.length, ln.maxLines);
    assert.deepEqual(refused(await preview(body([...full, line()]))), items(["/lines", "OutOfRange"]));
  });

  test("the line list shows the lines of a record with its id, and has no way to write them", async () => {
    const other = await create([line()]);
    const made = await create([line(), line()]);
    const mine = await listed(made.id);
    assert.deepEqual(mine.map((l) => l.id), made.lines.map((l) => l.id));
    for (const l of mine) assert.equal(l[ln.parentProperty], made.id);
    assert.ok((await allLines()).some((l) => l.id === other.lines[0].id), "the list has not the lines of all records");
    const written = { ...line(), [ln.parentProperty]: made.id };
    const attempts = [
      await request(cfg, { method: "POST", path: ln.lineCollectionPath, principal: "tenantA", body: written }),
      await request(cfg, { method: "PATCH", path: one(ln.lineCollectionPath, mine[0].id), principal: "tenantA", headers: { "content-type": "application/merge-patch+json", "if-match": `"${made.version}"` }, body: written }),
      await request(cfg, { method: "DELETE", path: one(ln.lineCollectionPath, mine[0].id), principal: "tenantA", headers: { "if-match": `"${made.version}"` } })
    ];
    for (const res of attempts) assert.ok([404, 405].includes(res.status), `a line has an operation of its own: ${res.status}`);
    assert.deepEqual((await read(made.id)).lines, made.lines);
  });

  test("a caller who may only read reads the lines and previews, and cannot save", { skip: needs(cfg, "ln.reader") }, async () => {
    const made = await create([line()]);
    assert.deepEqual((await read(made.id, { principal: "ln.reader" })).lines, made.lines);
    assert.equal((await listed(made.id, { principal: "ln.reader" })).length, 1);
    await previewed(body(made.lines, ln, { id: made.id }), { principal: "ln.reader" });
    assertProblem(await post(body([line()]), { principal: "ln.reader" }), { status: 403, code: "Eolent.Forbidden" });
    assertProblem(await patch(made, { lines: [] }, { principal: "ln.reader" }), { status: 403, code: "Eolent.Forbidden" });
    assert.deepEqual((await read(made.id)).lines, made.lines);
  });

  test("a caller without the read permission gets no lines and no preview", { skip: needs(cfg, "ln.none") }, async () => {
    assertProblem(await request(cfg, { path: ln.lineCollectionPath, principal: "ln.none" }), { status: 403, code: "Eolent.Forbidden" });
    assertProblem(await preview(body([line()]), { principal: "ln.none" }), { status: 403, code: "Eolent.Forbidden" });
  });

  test("another tenant sees none of the lines", { skip: multiOnly(cfg) || needs(cfg, "tenantB") }, async () => {
    const made = await create([line()]);
    assertProblem(await get(made.id, { principal: "tenantB" }), { status: 404, code: "Eolent.NotFound" });
    assert.deepEqual(await listed(made.id, { principal: "tenantB" }), []);
    assert.ok(!(await allLines({ principal: "tenantB" })).some((l) => l.id === made.lines[0].id));
    assertProblem(await preview(body([], ln, { id: made.id }), { principal: "tenantB" }), { status: 404, code: "Eolent.NotFound" });
  });

  test("a soft-deleted record has no lines in the list, and a restore brings them back", async () => {
    const made = await create([line(), line()]);
    const deleting = traced();
    assert.equal((await remove(made, { headers: deleting.headers })).status, 204);
    assertProblem(await get(made.id), { status: 404, code: "Eolent.NotFound" });
    assert.deepEqual(await listed(made.id), [], "the lines of a deleted record are listed");
    assert.ok(!(await allLines()).some((l) => l.id === made.lines[0].id), "the lines of a deleted record are listed without a filter");
    const restoring = traced();
    const res = await request(cfg, { method: "POST", path: `${one(ln.collectionPath, made.id)}/actions/restore`, principal: "tenantA", headers: restoring.headers });
    assert.equal(res.status, 200, `restore: ${res.status} ${res.text.slice(0, 200)}`);
    assert.deepEqual((await read(made.id)).lines, made.lines, "the lines did not come back as they were");
    assert.deepEqual(said(await entries(deleting.traceId, 1)), [ofRecord(made, "delete")], "a soft delete has entries of lines");
    assert.deepEqual(said(await entries(restoring.traceId, 1)), [ofRecord(made, "restore")], "a restore has entries of lines");
  });

  test("a delete of a record without soft delete removes its lines, each with its entry", { skip: !ln.plain && "the fixtures name no entity with lines and without soft delete" }, async () => {
    const kind = ln.plain;
    const made = await create([line({}, kind), line({}, kind)], { kind });
    assert.equal((await listed(made.id, { kind })).length, 2);
    const trace = traced();
    assert.equal((await remove(made, { kind, headers: trace.headers })).status, 204);
    assert.deepEqual(await listed(made.id, { kind }), [], "the lines are still there");
    assert.ok(!(await allLines({ kind })).some((l) => l.id === made.lines[0].id));
    const expected = [
      `${kind.resourceType} ${made.id} delete -`,
      ...made.lines.map((l) => `${kind.lineResourceType} ${l.id} delete ${kind.resourceType} ${made.id}`)
    ].sort();
    assert.deepEqual(said(await entries(trace.traceId, 3)), expected);
  });

  test("each new line has its entry that names its record", async () => {
    const trace = traced();
    const made = await create([line(), line()], { headers: trace.headers });
    const all = await entries(trace.traceId, 3);
    assert.deepEqual(said(all), [ofRecord(made, "create"), ...made.lines.map((l) => ofLine(made, l, "create"))].sort());
  });

  test("a change has an entry for each line added, changed or removed, and none for the others", async () => {
    const made = await create([line(), line(), line()]);
    const [kept, changed, removed] = made.lines;
    const trace = traced();
    const after = await save(made, { lines: [{ ...changed, [ln.change.property]: ln.change.value }, kept, line()] }, { headers: trace.headers });
    const all = await entries(trace.traceId, 4);
    const added = after.lines[2];
    assert.deepEqual(said(all), [ofRecord(made, "update"), ofLine(made, changed, "update"), ofLine(made, removed, "delete"), ofLine(made, added, "create")].sort());
    const update = all.find((e) => e.resource.id === changed.id);
    assert.ok(update.changes?.some((c) => c.path === `/${ln.change.property}`), "the entry of the changed line does not say what changed");
    assert.ok(!(all.find((e) => e.resource.id === made.id).changes ?? []).some((c) => c.path.startsWith("/lines")), "the entry of the record repeats the lines");
  });

  test("the preview computes what a save then stores", async () => {
    const sent = body([line(), line({ [ln.change.property]: ln.change.value })]);
    const first = await previewed(sent);
    assert.ok(first[ln.computed.record] != null && first.lines.every((l) => l[ln.computed.line] != null), "the preview computed nothing");
    const res = await post(sent);
    assert.equal(res.status, 201, `creating the previewed record: ${res.status}`);
    const made = await read(res.json.id);
    assert.deepEqual(figures(first), figures(made), "the save did not store what the preview showed");
    const lines = [{ ...made.lines[1], [ln.change.property]: ln.change.value + 1 }, line(), made.lines[0]];
    const again = await previewed(body(lines, ln, { id: made.id }));
    assert.deepEqual(figures(again), figures(await save(made, { ...ln.record, lines })), "the preview of a saved record differs from the save");
  });

  test("the preview writes nothing and records nothing", async () => {
    const made = await create([line()]);
    const marker = fresh();
    const trace = traced();
    await previewed(body([{ ...made.lines[0], [ln.change.property]: ln.change.value }, line({ [ln.textProperty]: marker })], ln, { id: made.id }), { headers: trace.headers });
    await previewed(body([line({ [ln.textProperty]: marker })]), { headers: trace.headers });
    assert.deepEqual(await read(made.id), made, "a preview changed the record");
    assert.ok(!(await allLines()).some((l) => l[ln.textProperty] === marker), "a preview saved a line");
    // A save after it is waited for, so that an entry of the preview had the time to arrive.
    const later = traced();
    await create([line()], { headers: later.headers });
    await entries(later.traceId, 2);
    assert.deepEqual(await logged(trace.traceId), [], "a preview wrote audit entries");
  });

  test("the preview uses up no number", { skip: !ln.serialProperty && "the fixtures name no numbered property" }, async () => {
    const serial = async () => Number((await create([line()]))[ln.serialProperty]);
    // Other tests create records of the same series at the same time, so numbers between two creates of this test may
    // be theirs. A preview that takes a number leaves the two creates never next to each other; a correct one does so
    // in one of these attempts.
    const gaps = [];
    for (let attempt = 0; attempt < 20 && !gaps.includes(1); attempt++) {
      if (attempt) await new Promise((resolve) => setTimeout(resolve, Math.random() * 500));
      const first = await serial();
      await previewed(body([line()]));
      await previewed(body([line()]));
      gaps.push((await serial()) - first);
    }
    assert.ok(gaps.includes(1), `the preview used up numbers: after two previews the next number was ${gaps.join(", ")} higher`);
  });

  test("the preview accepts unfinished lines and gives them no amount", async () => {
    const unfinished = line({ [ln.incompleteWithout]: undefined, [ln.textProperty]: undefined });
    const answer = await previewed({ ...ln.record, [ln.requiredProperty]: undefined, lines: [line(), unfinished, {}] });
    assert.ok(answer.lines[0][ln.computed.line] != null, "the finished line has no amount");
    assert.equal(answer.lines[1][ln.computed.line] ?? null, null, "a line that cannot be computed has an amount");
    assert.equal(answer.lines[2][ln.computed.line] ?? null, null, "an empty line has an amount");
  });

  test("the preview refuses what cannot be read, as a create does", async () => {
    const mistyped = body([line(), line({ [ln.incompleteWithout]: {} })]);
    const answer = refused(await preview(mistyped));
    assert.deepEqual(answer, items([`/lines/1/${ln.incompleteWithout}`, "Invalid"]));
    assert.deepEqual(answer, refused(await post(mistyped)), "a create refuses it in another way");
    refused(await preview({ ...ln.record, lines: {} }));
  });

  describe("lines of own records", { skip: (!ln.owned && "the fixtures name no entity with lines and own records") || needs(cfg, "ln.owner", "ln.other") }, () => {
    const kind = ln.owned ?? {};

    test("a person sees and writes only the lines of the records they see", async () => {
      const mine = await create([line({}, kind)], { kind, principal: "ln.owner" });
      assert.equal((await listed(mine.id, { kind, principal: "ln.owner" })).length, 1);
      assert.ok((await allLines({ kind })).some((l) => l.id === mine.lines[0].id), "a holder of readAll does not see the line");
      assertProblem(await get(mine.id, { kind, principal: "ln.other" }), { status: 404, code: "Eolent.NotFound" });
      assert.deepEqual(await listed(mine.id, { kind, principal: "ln.other" }), [], "the lines of another person's record are listed");
      assert.ok(!(await allLines({ kind, principal: "ln.other" })).some((l) => l.id === mine.lines[0].id), "the lines of another person's record are listed without a filter");
      assertProblem(await patch(mine, { lines: [] }, { kind, principal: "ln.other" }), { status: 404, code: "Eolent.NotFound" });
      const theirs = await create([line({}, kind)], { kind, principal: "ln.other" });
      assert.deepEqual(refused(await patch(theirs, { lines: [mine.lines[0]] }, { kind, principal: "ln.other" })), items([item(0, "id"), "UnknownValue"]));
      assert.deepEqual((await read(mine.id, { kind, principal: "ln.owner" })).lines, mine.lines);
    });

    test("an entry of a line is shown only to a reader of all the records", { skip: needs(cfg, "ln.auditor") }, async () => {
      const trace = traced();
      const made = await create([line({}, kind)], { kind, principal: "ln.owner", headers: trace.headers });
      const all = await entries(trace.traceId, 2);
      assert.ok(all.some((e) => e.resource.id === made.lines[0].id && e.parent?.id === made.id), "a holder of readAll has not the entry of the line");
      assert.deepEqual(await logged(trace.traceId, "ln.auditor"), [], "an entry of a record or of its line is shown without readAll");
    });
  });
});
