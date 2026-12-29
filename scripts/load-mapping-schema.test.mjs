// Tests of spec/load-mapping.schema.json and of the pinned values of a load (spec/load.md section 8).

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import Ajv2020 from "ajv/dist/2020.js";
import { legacyId, loadedId, keyFingerprint } from "../conformance/lib/load.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (...p) => JSON.parse(readFileSync(join(root, ...p), "utf8"));
const validate = new Ajv2020({ allErrors: true, strict: true, allowUnionTypes: true }).compile(read("spec", "load-mapping.schema.json"));
const examples = (kind) => readdirSync(join(root, "spec", "load-examples", kind)).map((f) => [f, read("spec", "load-examples", kind, f)]);

test("every valid mapping example passes", () => {
  assert.ok(examples("valid").length > 0);
  for (const [name, mapping] of examples("valid")) assert.equal(validate(mapping), true, `${name}: ${JSON.stringify(validate.errors)}`);
});

test("every invalid mapping example is refused", () => {
  assert.ok(examples("invalid").length > 0);
  for (const [name, mapping] of examples("invalid")) assert.equal(validate(mapping), false, `${name} passed`);
});

test("the load vectors are what the rules give", () => {
  const v = read("conformance", "data", "load-vectors.json");
  assert.equal(keyFingerprint(v.loadKey), v.fingerprint);
  for (const c of v.records) {
    const id = legacyId(c.source, c.name, c.key);
    assert.equal(id, c.legacyId, c.about);
    assert.ok(id.length <= 100, c.about);
    assert.equal(loadedId(v.loadKey, v.tenantId, c.entity, id), c.id, c.about);
  }
});
