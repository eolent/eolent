// Category: content languages (spec/content-languages.md). Runs when the deployment claims the capability
// "contentLanguages". The tests set the languages of tenant A: cs (main), en, en-GB and de.

import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { loadConfig, needs, multiOnly } from "../lib/config.mjs";
import { request, waitFor } from "../lib/http.mjs";
import { assertProblem } from "../lib/problem.mjs";

const cfg = loadConfig();
const cl = cfg.fixtures.contentLanguages;
const skip = needs(cfg, "cap:contentLanguages");
const SETTING = "/api/v1/settings/Localization.ContentLanguages";

async function setLanguages(value) {
  const res = await request(cfg, { method: "PUT", path: SETTING, principal: "tenantA", body: { value } });
  assert.equal(res.status, 200, `setting the languages to "${value}": ${res.status} ${res.text.slice(0, 200)}`);
}

// A text that no other run has, so that a search finds only the records of one test.
const word = () => `w${randomUUID().replaceAll("-", "").slice(0, 16)}`;
const P = cl?.property;

async function create(text, translations, principal = "tenantA") {
  const body = { ...cl.createBody, [P]: text, ...(translations ? { translations } : {}) };
  const res = await request(cfg, { method: "POST", path: cl.collectionPath, principal, body });
  assert.equal(res.status, 201, `creating a record: ${res.status} ${res.text.slice(0, 200)}`);
  return res.json;
}

const pathOf = (r) => `${cl.collectionPath}/${r.id}`;
async function read(r, query = "", principal = "tenantA") {
  const res = await request(cfg, { path: `${pathOf(r)}${query}`, principal });
  assert.equal(res.status, 200, `reading: ${res.status} ${res.text.slice(0, 200)}`);
  return res.json;
}

async function patch(r, body) {
  const current = await read(r);
  return request(cfg, { method: "PATCH", path: pathOf(r), principal: "tenantA", rawBody: JSON.stringify(body), headers: { "content-type": "application/merge-patch+json", ...(current.version ? { "if-match": `"${current.version}"` } : {}) } });
}
async function patched(r, body) {
  const res = await patch(r, body);
  assert.equal(res.status, 200, `changing: ${res.status} ${res.text.slice(0, 200)}`);
  return res.json;
}

async function list(query, principal = "tenantA") {
  const res = await request(cfg, { path: `${cl.collectionPath}?${query}`, principal });
  assert.equal(res.status, 200, `listing: ${res.status} ${res.text.slice(0, 200)}`);
  return res.json.items;
}

function assertItem(res, code, pointer) {
  assertProblem(res, { status: 400, code: "Eolent.Validation" });
  assert.ok(res.json.errors.some((e) => e.code === code && e.pointer === pointer), `no item ${code} at ${pointer} in ${JSON.stringify(res.json.errors)}`);
}

describe("content languages", { skip }, () => {
  before(async () => {
    if (!skip) await setLanguages("cs,en,en-GB,de");
  });
  after(async () => {
    if (!skip) await request(cfg, { method: "DELETE", path: SETTING, principal: "tenantA" });
  });

  test("the languages of the tenant are listed with the main one first", async () => {
    const res = await request(cfg, { path: "/api/v1/localization/content-languages", principal: "tenantA" });
    assert.equal(res.status, 200);
    assert.deepEqual(res.json.languages, ["cs", "en", "en-GB", "de"]);
  });

  test("a list of languages that is not well formed is refused", async () => {
    for (const value of ["cs,not a tag", "cs,en,EN"]) {
      const res = await request(cfg, { method: "PUT", path: SETTING, principal: "tenantA", body: { value } });
      assertProblem(res, { status: 400, code: "Eolent.Validation" });
    }
  });

  test("a record keeps its texts of other languages next to the main one", async () => {
    const main = word();
    const r = await create(main, { en: { [P]: "Chair" } });
    assert.equal(r[P], main);
    assert.deepEqual(r.translations, { en: { [P]: "Chair" } });
    assert.deepEqual((await read(r)).translations, { en: { [P]: "Chair" } });
    assert.deepEqual((await read(await create(word()))).translations, {});
  });

  test("a merge patch changes only the texts that it names", async () => {
    const main = word();
    const r = await create(main, { en: { [P]: "Chair" } });
    let got = await patched(r, { translations: { de: { [P]: "Stuhl" } } });
    assert.deepEqual(got.translations, { en: { [P]: "Chair" }, de: { [P]: "Stuhl" } });
    assert.equal(got[P], main);
    got = await patched(r, { [P]: `${main}2` });
    assert.equal(got[P], `${main}2`);
    assert.deepEqual(got.translations, { en: { [P]: "Chair" }, de: { [P]: "Stuhl" } }, "a change of the main text alone removed translations");
  });

  test("null and an empty text remove a translation", async () => {
    const r = await create(word(), { en: { [P]: "Chair" }, de: { [P]: "Stuhl" } });
    assert.deepEqual((await patched(r, { translations: { en: { [P]: null } } })).translations, { de: { [P]: "Stuhl" } });
    assert.deepEqual((await patched(r, { translations: { de: { [P]: "" } } })).translations, {});
    await patched(r, { translations: { en: { [P]: "Chair" } } });
    assert.deepEqual((await patched(r, { translations: null })).translations, {});
  });

  test("a language that is not offered and a property that is not translated are refused", async () => {
    const r = await create(word());
    assertItem(await patch(r, { translations: { fr: { [P]: "Chaise" } } }), "Eolent.Validation.UnknownValue", "/translations/fr");
    assertItem(await patch(r, { translations: { cs: { [P]: "Židle" } } }), "Eolent.Validation.UnknownValue", "/translations/cs");
    assertItem(await patch(r, { translations: { en: { [cl.otherProperty]: "x" } } }), "Eolent.Validation.UnknownValue", `/translations/en/${cl.otherProperty}`);
    assert.deepEqual((await read(r)).translations, {});
  });

  test("one language is answered apart, with the parent language and the main text as fallback", async () => {
    const main = word();
    const r = await create(main, { en: { [P]: "Chair" } });
    for (const [asked, text] of [["en", "Chair"], ["en-GB", "Chair"], ["de", main], ["fr", main]]) {
      const got = await read(r, `?language=${asked}`);
      assert.equal(got.localized?.language, asked);
      assert.equal(got.localized[P], text, `the text for ${asked}`);
      assert.equal(got[P], main, "the plain property changed with the language");
    }
    assert.equal((await read(r)).localized, undefined);
    assertProblem(await request(cfg, { path: `${pathOf(r)}?language=not%20a%20tag`, principal: "tenantA" }), { status: 400, code: "Eolent.Validation" });
  });

  test("a list has no translations, and has the asked language apart", async () => {
    const main = word();
    await create(main, { en: { [P]: "Chair" } });
    const [plain] = await list(`q=${main}`);
    assert.ok(plain, "the record is not found by its main text");
    assert.equal(plain.translations, undefined);
    const [localized] = await list(`q=${main}&language=en`);
    assert.equal(localized[P], main);
    assert.equal(localized.localized?.[P], "Chair");
  });

  test("a search finds a record by its text in another language", async () => {
    const other = word();
    const r = await create(word(), { de: { [P]: other } });
    assert.deepEqual((await list(`q=${other}`)).map((i) => i.id), [r.id]);
  });

  test("a list is sorted by the main text whatever language is asked", async () => {
    const tail = word();
    const b = await create(`b-${tail}`, { en: { [P]: "Apple" } });
    const a = await create(`a-${tail}`, { en: { [P]: "Zebra" } });
    assert.deepEqual((await list(`q=${tail}&sort=${P}&language=en`)).map((i) => i.id), [a.id, b.id]);
  });

  test("another tenant neither reads nor finds the translations", { skip: multiOnly(cfg) || needs(cfg, "tenantB") }, async () => {
    const other = word();
    const r = await create(word(), { en: { [P]: other } });
    assertProblem(await request(cfg, { path: pathOf(r), principal: "tenantB" }), { status: 404, code: "Eolent.NotFound" });
    assert.deepEqual(await list(`q=${other}`, "tenantB"), []);
  });

  test("a change of a translation changes the version of the record", { skip: needs(cfg, "cap:concurrency") }, async () => {
    const r = await create(word());
    const before_ = (await read(r)).version;
    await patched(r, { translations: { en: { [P]: "Chair" } } });
    assert.notEqual((await read(r)).version, before_);
  });

  test("a change of a translation is in the audit log of the record", { skip: needs(cfg, "cap:audit") }, async () => {
    const r = await create(word(), { en: { [P]: "Chair" } });
    await patched(r, { translations: { en: { [P]: "Seat" } } });
    const change = await waitFor(cfg, async () => {
      const res = await request(cfg, { path: `/api/v1/audit-logs?filter[resource.id]=${r.id}`, principal: "tenantA" });
      return (res.json?.items ?? []).filter((e) => e.kind === "update").flatMap((e) => e.changes ?? []).find((c) => c.path === `/translations/en/${P}`);
    });
    assert.ok(change, "no change item of the translation");
    assert.equal(change.old, "Chair");
    assert.equal(change.new, "Seat");
  });

  test("a language that is taken away is hidden and comes back with its texts", async () => {
    const german = word();
    const r = await create(word(), { de: { [P]: german }, en: { [P]: "Chair" } });
    try {
      await setLanguages("cs,en");
      assert.deepEqual((await read(r)).translations, { en: { [P]: "Chair" } });
      assert.deepEqual(await list(`q=${german}`), [], "a hidden text is found");
      assertItem(await patch(r, { translations: { de: { [P]: "x" } } }), "Eolent.Validation.UnknownValue", "/translations/de");
      await patched(r, { translations: null });
    } finally {
      await setLanguages("cs,en,en-GB,de");
    }
    assert.deepEqual((await read(r)).translations, { de: { [P]: german } }, "the hidden text did not come back, or a removal of the offered texts removed it");
  });
});
