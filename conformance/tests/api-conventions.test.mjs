// Category: API conventions (spec/api-conventions.md, section 9).

import { test, describe, before } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { loadConfig, needs } from "../lib/config.mjs";
import { request, listAll } from "../lib/http.mjs";
import { assertProblem } from "../lib/problem.mjs";

const cfg = loadConfig();
const optionalSort = cfg.fixtures.optionalSort;
const { collectionPath, createBody, updateBody, sortProperty, longText, jsonField, unique, search } = cfg.fixtures.resource;

describe("API conventions", () => {
  const created = [];
  before(async () => {
    for (let i = 0; i < 3; i++) {
      const res = await request(cfg, { method: "POST", path: collectionPath, principal: "tenantA", body: { ...createBody, name: `${createBody.name} ${randomUUID()}` } });
      assert.equal(res.status, 201);
      created.push(res.json);
    }
  });

  test("a list returns the envelope with items", async () => {
    const res = await request(cfg, { path: collectionPath, principal: "tenantA" });
    assert.equal(res.status, 200);
    assert.ok(Array.isArray(res.json.items));
    assert.ok("nextCursor" in res.json || res.json.nextCursor === undefined);
  });

  test("following nextCursor returns every item once", async () => {
    const seen = [];
    let cursor;
    for (let page = 0; page < 1000; page++) {
      const q = `${collectionPath}?limit=1${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`;
      const res = await request(cfg, { path: q, principal: "tenantA" });
      assert.equal(res.status, 200);
      assert.ok(res.json.items.length <= 1, "limit=1 must return at most one item");
      seen.push(...res.json.items.map((i) => i.id));
      cursor = res.json.nextCursor;
      if (!cursor) break;
    }
    assert.equal(new Set(seen).size, seen.length, "an item appeared on two pages");
    for (const c of created) assert.ok(seen.includes(c.id), "an item created earlier is missing from the pages");
  });

  test("a limit outside 1 to 200 is a validation error for the parameter", async () => {
    for (const limit of ["0", "201"]) {
      const res = await request(cfg, { path: `${collectionPath}?limit=${limit}`, principal: "tenantA" });
      const p = assertProblem(res, { status: 400, code: "Eolent.Validation" });
      assert.ok(p.errors?.some((e) => e.code === "Eolent.Validation.OutOfRange" && e.parameter === "limit"), `limit=${limit}: expected an OutOfRange item for limit`);
    }
  });

  test("totalCount is present only when includeTotal is true", async () => {
    const without = await request(cfg, { path: collectionPath, principal: "tenantA" });
    assert.equal(without.json.totalCount, undefined);
    const withTotal = await request(cfg, { path: `${collectionPath}?includeTotal=true&limit=1`, principal: "tenantA" });
    assert.equal(withTotal.status, 200);
    assert.ok(Number.isInteger(withTotal.json.totalCount) && withTotal.json.totalCount >= 3);
  });

  test("a declared sort property is accepted and an undeclared one is rejected", { skip: !sortProperty && "no sortProperty in the fixtures" }, async () => {
    const ok = await request(cfg, { path: `${collectionPath}?sort=-${sortProperty}`, principal: "tenantA" });
    assert.equal(ok.status, 200);
    const bad = await request(cfg, { path: `${collectionPath}?sort=noSuchProperty`, principal: "tenantA" });
    const p = assertProblem(bad, { status: 400, code: "Eolent.Validation" });
    assert.ok(p.errors?.some((e) => e.code === "Eolent.Validation.UnknownValue" && e.parameter === "sort"));
  });

  test("a sort by a property that may be empty has the empty values last in both directions", { skip: !optionalSort && "no optionalSort in the fixtures" }, async () => {
    const { collectionPath: path, createBody: body, property } = optionalSort;
    // A name, where the record has one, is made unique for each record, as the other cases do.
    const withValue = (value) => ({ ...body, ...(typeof body.name === "string" ? { name: `${body.name} ${randomUUID()}` } : {}), ...(value === undefined ? {} : { [property]: value }) });
    const create = (value) => request(cfg, { method: "POST", path, principal: "tenantA", body: withValue(value) });
    const make = async (value) => {
      const res = await create(value);
      assert.equal(res.status, 201, `creating a record to sort: ${res.status} ${res.text.slice(0, 200)}`);
      return res.json.id;
    };
    // Two records with a value and two without: with one record on a page, the pages cross from one group into the other.
    const stem = `s${randomUUID().replaceAll("-", "").slice(0, 16)}`;
    const emptyOne = await make(undefined);
    const second = await make(`${stem}b`);
    const emptyTwo = await make(undefined);
    const first = await make(`${stem}a`);
    const mine = [first, second, emptyOne, emptyTwo];
    // An empty text is a value. A deployment may refuse it (a rule of the property, or a unique value that an earlier run took)
    // or store nothing for it; where its list shows it as the empty text, it stands before every other text.
    const blank = await create("");
    assert.ok([201, 400, 409].includes(blank.status), `creating a record with an empty text: ${blank.status} ${blank.text.slice(0, 200)}`);

    for (const sort of [property, `-${property}`]) {
      const seen = [];
      let cursor;
      for (let page = 0; page < 2000; page++) {
        const q = `${path}?sort=${sort}&limit=1${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`;
        const res = await request(cfg, { path: q, principal: "tenantA" });
        assert.equal(res.status, 200, `sort=${sort}: ${res.status} ${res.text.slice(0, 200)}`);
        seen.push(...res.json.items);
        cursor = res.json.nextCursor;
        if (!cursor) break;
      }
      assert.ok(!cursor, `sort=${sort}: the list has more pages than the case reads; run it against a reset deployment`);
      const ids = seen.map((i) => i.id);
      assert.equal(new Set(ids).size, ids.length, `sort=${sort}: an item appeared on two pages`);
      const empty = (item) => item[property] === undefined || item[property] === null;
      const from = seen.findIndex(empty);
      assert.ok(from >= 0 && seen.slice(from).every(empty), `sort=${sort}: an item with a value follows one without`);
      const descending = sort.startsWith("-");
      const kept = seen.find((i) => i.id === blank.json?.id);
      if (kept?.[property] === "") {
        const order = ids.filter((id) => [first, second, kept.id].includes(id));
        assert.deepEqual(order, descending ? [second, first, kept.id] : [kept.id, first, second], `sort=${sort}: an empty text is not in its place among the values`);
      }
      const order = ids.filter((id) => mine.includes(id));
      assert.deepEqual(order.slice(0, 2), descending ? [second, first] : [first, second], `sort=${sort}: the items with a value are missing or out of order`);
      assert.deepEqual(order.slice(2).sort(), [emptyOne, emptyTwo].sort(), `sort=${sort}: the items without a value are missing`);
    }
  });

  describe("long text", { skip: !longText && "no longText in the fixtures" }, () => {
    const create = (value) => request(cfg, { method: "POST", path: collectionPath, principal: "tenantA", body: { ...createBody, name: `long ${randomUUID()}`, [longText?.property]: value } });
    // Lines and a character outside ASCII: nothing of the value may be changed on the way.
    const valueOf = (length) => "line \u017e\n".repeat(Math.ceil(length / 7)).slice(0, length);

    test("a read returns the whole value and no item of the list has the property", async () => {
      const value = valueOf(longText.maxLength);
      const made = await create(value);
      assert.equal(made.status, 201, `creating a record with a long text: ${made.status} ${made.text.slice(0, 200)}`);
      assert.equal(made.json[longText.property], value, "the answer of create does not have the whole value");
      const read = await request(cfg, { path: `${collectionPath}/${made.json.id}`, principal: "tenantA" });
      assert.equal(read.status, 200);
      assert.equal(read.json[longText.property], value, "the read does not have the whole value");
      const { res, items } = await listAll(cfg, collectionPath, "tenantA");
      assert.equal(res?.status, 200, "the collection cannot be listed in full");
      assert.ok(items.some((i) => i.id === made.json.id), "the record is not in the list");
      assert.ok(items.every((i) => !(longText.property in i)), "an item of the list has the long-text property");
    });

    test("the description of a list item does not have the long-text property", async () => {
      const res = await request(cfg, { path: "/openapi/v1.json" });
      assert.equal(res.status, 200);
      const resolve = (schema) => (schema?.$ref ? schema.$ref.slice(2).split("/").reduce((o, k) => o?.[k], res.json) : schema);
      const list = resolve(res.json.paths?.[collectionPath]?.get?.responses?.["200"]?.content?.["application/json"]?.schema);
      const item = resolve(resolve(list?.properties?.items)?.items);
      assert.ok(item?.properties, "the list operation does not describe its items");
      assert.ok(!(longText.property in item.properties), "the item schema of the list has the long-text property");
    });

    test("a value over the largest length is a validation error at its pointer", async () => {
      const res = await create(valueOf(longText.maxLength + 1));
      const p = assertProblem(res, { status: 400, code: "Eolent.Validation" });
      assert.ok(p.errors?.some((e) => e.code === "Eolent.Validation.TooLong" && e.pointer === `/${longText.property}`), "expected a TooLong item at the property");
    });
  });

  describe("JSON field", { skip: !jsonField && "no jsonField in the fixtures" }, () => {
    const name = jsonField?.property;
    const create = (value) => request(cfg, { method: "POST", path: collectionPath, principal: "tenantA", body: { ...createBody, name: `json ${randomUUID()}`, [name]: value } });
    const read = (id) => request(cfg, { path: `${collectionPath}/${id}`, principal: "tenantA" });
    const sample = { text: "line \u017e\n", none: null, yes: true, whole: 9007199254740991, part: 1.5, list: [1, "two", { three: 3 }], nested: { empty: {}, "a b": "c" } };

    test("a read returns an equal value and no item of the list has the property", async () => {
      const made = await create(sample);
      assert.equal(made.status, 201, `creating a record with a JSON value: ${made.status} ${made.text.slice(0, 200)}`);
      assert.deepEqual(made.json[name], sample, "the answer of create does not have the value");
      assert.deepEqual((await read(made.json.id)).json[name], sample, "the read does not have the value");
      const { res, items } = await listAll(cfg, collectionPath, "tenantA");
      assert.equal(res?.status, 200);
      assert.ok(items.some((i) => i.id === made.json.id), "the record is not in the list");
      assert.ok(items.every((i) => !(name in i)), "an item of the list has the JSON field");
    });

    test("a patch replaces the whole value, leaves it when not named and clears it with null", async () => {
      const made = await create({ keep: 1, drop: 2 });
      const path = `${collectionPath}/${made.json.id}`;
      const patch = async (body) => {
        const before = await read(made.json.id);
        const headers = { "content-type": "application/merge-patch+json", ...(before.headers.get("etag") ? { "if-match": before.headers.get("etag") } : {}) };
        const res = await request(cfg, { method: "PATCH", path, principal: "tenantA", body, headers });
        assert.equal(res.status, 200, `patching: ${res.status} ${res.text.slice(0, 200)}`);
        return (await read(made.json.id)).json;
      };
      assert.deepEqual((await patch({ [name]: { keep: 3, empty: null } }))[name], { keep: 3, empty: null }, "the value was merged, not replaced");
      assert.deepEqual((await patch({ name: `renamed ${randomUUID()}` }))[name], { keep: 3, empty: null }, "a patch that does not name the property changed it");
      assert.equal((await patch({ [name]: null }))[name] ?? null, null, "null did not clear the value");
    });

    test("a value that is not an object, is too large or holds U+0000 is a validation error at its pointer", async () => {
      const cases = [["Invalid", [1, 2]], ["Invalid", "{}"], ["Invalid", { a: "x\u0000y" }], ["TooLong", { a: "x".repeat(jsonField.maxLength) }]];
      for (const [code, value] of cases) {
        const p = assertProblem(await create(value), { status: 400, code: "Eolent.Validation" });
        assert.ok(p.errors?.some((e) => e.code === `Eolent.Validation.${code}` && e.pointer === `/${name}`), `expected a ${code} item at the property for ${JSON.stringify(value).slice(0, 40)}`);
      }
    });

    test("the list does not sort or filter by it", async () => {
      for (const query of [`sort=${name}`, `filter[${name}]=x`]) assertProblem(await request(cfg, { path: `${collectionPath}?${query}`, principal: "tenantA" }), { status: 400, code: "Eolent.Validation" });
    });
  });

  describe("search", { skip: !search && "no search in the fixtures" }, () => {
    // A word of its own, so that nothing else in the data set matches.
    const word = `q${randomUUID().replaceAll("-", "").slice(0, 12)}`;
    const made = [];
    before(async () => {
      for (const suffix of ["a", "b", "c"]) {
        const res = await request(cfg, { method: "POST", path: collectionPath, principal: "tenantA", body: { ...createBody, [search?.property]: `${word} ${suffix}` } });
        assert.equal(res.status, 201, `creating a record to search for: ${res.status} ${res.text.slice(0, 200)}`);
        made.push(res.json);
      }
    });
    const list = async (query) => {
      const res = await request(cfg, { path: `${collectionPath}?q=${word}${query}`, principal: "tenantA" });
      assert.equal(res.status, 200, `a search with ${query || "nothing else"}: ${res.status} ${res.text.slice(0, 200)}`);
      return res.json;
    };
    const ids = (items) => items.map((i) => i.id).sort();

    test("a search with more matches than limit gives a nextCursor, and following it returns every match once", async () => {
      const seen = [];
      let cursor;
      for (let page = 0; page < 10; page++) {
        const body = await list(`&limit=1&includeTotal=true${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`);
        assert.ok(body.items.length <= 1, "limit=1 must return at most one item");
        assert.equal(body.totalCount, made.length, "totalCount is not the number of matches");
        seen.push(...body.items);
        cursor = body.nextCursor;
        if (!cursor) break;
      }
      assert.deepEqual(ids(seen), ids(made), "the pages of the search do not hold every match once");
    });

    test("a search composes with a sort", { skip: !sortProperty && "no sortProperty in the fixtures" }, async () => {
      const up = (await list(`&sort=${sortProperty}`)).items;
      const down = (await list(`&sort=-${sortProperty}`)).items;
      assert.deepEqual(ids(up), ids(made), "the sorted search does not return the matches");
      assert.deepEqual(down.map((i) => i.id), up.map((i) => i.id).reverse(), "the sort does not order the matches of a search");
    });

    test("a search composes with a filter", { skip: !search?.filter && "no search.filter in the fixtures" }, async () => {
      const one = made[1];
      const value = search.filter === "id" ? one.id : one[search.filter];
      const body = await list(`&filter[${search.filter}]=${encodeURIComponent(value)}`);
      assert.deepEqual(ids(body.items), [one.id], "the filter does not narrow the matches of a search");
    });
  });

  describe("unique values", { skip: !unique && "no unique in the fixtures" }, () => {
    test("a taken value is 409 Eolent.Duplicate that names properties and never the value", async () => {
      const value = `u${randomUUID().replaceAll("-", "").slice(0, 16)}`;
      const create = () => request(cfg, { method: "POST", path: collectionPath, principal: "tenantA", body: { ...createBody, name: `unique ${randomUUID()}`, [unique.property]: value } });
      const first = await create();
      assert.equal(first.status, 201, `creating a record: ${first.status} ${first.text.slice(0, 200)}`);
      const second = await create();
      const p = assertProblem(second, { status: 409, code: "Eolent.Duplicate" });
      assert.ok(!second.text.includes(value), "the answer repeats the value");
      assert.ok(!second.text.includes(first.json.id), "the answer names the other record");
      if (p.properties === undefined) {
        assert.equal(p.detail, undefined, "a detail without properties");
      } else {
        assert.ok(Array.isArray(p.properties) && p.properties.length > 0, "properties is not a list of names");
        assert.ok(p.properties.every((n) => n in first.json), "a name is not a property of the resource");
      }
    });
  });

  describe("concurrency", { skip: needs(cfg, "cap:concurrency") || !updateBody && "no updateBody in the fixtures" }, () => {
    test("a read returns the version as a property and as a strong ETag", async () => {
      const res = await request(cfg, { path: `${collectionPath}/${created[0].id}`, principal: "tenantA" });
      assert.equal(res.status, 200);
      assert.ok(res.json.version, "the resource must have a version property");
      assert.equal(res.headers.get("etag"), `"${res.json.version}"`);
    });

    test("a change without If-Match returns 428 and a stale one returns 412", async () => {
      const path = `${collectionPath}/${created[1].id}`;
      const none = await request(cfg, { method: "PATCH", path, principal: "tenantA", body: updateBody, headers: { "content-type": "application/merge-patch+json" } });
      assertProblem(none, { status: 428, code: "Eolent.PreconditionRequired" });
      const stale = await request(cfg, { method: "PATCH", path, principal: "tenantA", body: updateBody, headers: { "content-type": "application/merge-patch+json", "if-match": '"stale-version"' } });
      assertProblem(stale, { status: 412, code: "Eolent.PreconditionFailed" });
    });

    test("a change with the current version succeeds and returns a new version", async () => {
      const path = `${collectionPath}/${created[2].id}`;
      const current = await request(cfg, { path, principal: "tenantA" });
      const res = await request(cfg, { method: "PATCH", path, principal: "tenantA", body: updateBody, headers: { "content-type": "application/merge-patch+json", "if-match": current.headers.get("etag") } });
      assert.equal(res.status, 200);
      assert.notEqual(res.json.version, current.json.version);
    });
  });

  describe("idempotency", { skip: needs(cfg, "cap:idempotency") }, () => {
    test("the same key and body return the original result, another body returns 422", async () => {
      const key = randomUUID();
      const body = { ...createBody, name: `idempotent ${key}` };
      const first = await request(cfg, { method: "POST", path: collectionPath, principal: "tenantA", body, headers: { "idempotency-key": key } });
      assert.equal(first.status, 201);
      const again = await request(cfg, { method: "POST", path: collectionPath, principal: "tenantA", body, headers: { "idempotency-key": key } });
      assert.equal(again.json.id, first.json.id, "a repeated request must return the original result");
      const other = await request(cfg, { method: "POST", path: collectionPath, principal: "tenantA", body: { ...body, name: "something else" }, headers: { "idempotency-key": key } });
      assertProblem(other, { status: 422, code: "Eolent.IdempotencyKeyReuse" });
    });
  });
});
