// Tests of the module catalog schema and its cross-reference checks (ADR 0013).

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import { checkCatalog } from "./catalog-checks.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const ajv = new Ajv2020({ allErrors: true, strict: true });
addFormats(ajv);
const validate = ajv.compile(JSON.parse(readFileSync(join(root, "modules", "catalog.schema.json"), "utf8")));

const entry = (name, extra = {}) => ({
  name,
  displayName: name,
  summary: `Lets an application keep and manage ${name} records.`,
  keywords: [name],
  contract: { prd: `docs/prd/${name}.md` },
  licence: "Apache-2.0",
  implementations: {
    dotnet: {
      repository: `https://github.com/eolent/eolent-${name}-dotnet`,
      package: `Eolent.${name[0].toUpperCase()}${name.slice(1)}`,
      kernel: ">=0.2.0-alpha.1 <0.3.0",
      module: "X.Api.XModule",
      endpoints: "MapEolentX"
    }
  },
  ...extra
});
const catalog = (...modules) => ({ catalogVersion: "1", modules });
const exists = () => true;

test("the catalog in the repository validates", () => {
  const real = JSON.parse(readFileSync(join(root, "modules", "catalog.json"), "utf8"));
  assert.equal(validate(real), true, JSON.stringify(validate.errors));
});

test("a full entry validates and has no problems", () => {
  const c = catalog(
    entry("parties"),
    entry("invoicing", {
      dependencies: [{ name: "parties", versionRange: ">=0.2.0-alpha.1 <0.3.0" }],
      settings: ["Invoicing:PublicBaseUrl"],
      agentGuide: "AGENTS.md",
      contract: { prd: "docs/prd/invoicing.md", erd: "docs/erd/invoicing.md" }
    })
  );
  c.modules[1].implementations.react = {
    repository: "https://github.com/eolent/eolent-invoicing-react",
    package: "@eolent/invoicing",
    kernel: ">=0.2.0-alpha.1 <0.3.0",
    module: "invoicingModule"
  };
  assert.equal(validate(c), true, JSON.stringify(validate.errors));
  assert.deepEqual(checkCatalog(c, exists), []);
});

test("the schema refuses an unknown format version, stack or field, and an entry without an implementation", () => {
  assert.equal(validate({ catalogVersion: "2", modules: [] }), false);
  assert.equal(validate(catalog(entry("x", { implementations: { cobol: entry("x").implementations.dotnet } }))), false);
  assert.equal(validate(catalog(entry("x", { owner: "me" }))), false);
  assert.equal(validate(catalog(entry("x", { implementations: {} }))), false);
  assert.equal(validate(catalog(entry("Bad_Name"))), false);
  assert.equal(validate(catalog(entry("x", { dependencies: [{ name: "y" }] }))), false);
});

test("duplicate names, unknown and self dependencies are reported", () => {
  const p = checkCatalog(
    catalog(entry("a", { dependencies: [{ name: "a", versionRange: "*" }, { name: "zz", versionRange: "*" }] }), entry("a")),
    exists
  );
  assert.ok(p.some((x) => x.includes('"a" is listed more than once')));
  assert.ok(p.some((x) => x.includes("depends on itself")));
  assert.ok(p.some((x) => x.includes('depends on "zz"')));
});

test("a dependency cycle is reported once", () => {
  const p = checkCatalog(
    catalog(entry("a", { dependencies: [{ name: "b", versionRange: "*" }] }), entry("b", { dependencies: [{ name: "a", versionRange: "*" }] })),
    exists
  );
  assert.deepEqual(p.filter((x) => x.startsWith("dependency cycle")).length, 1);
});

test("a contract path must exist in the hub, a URL is not checked", () => {
  assert.ok(checkCatalog(catalog(entry("a")), () => false).some((x) => x.includes("contract.prd")));
  assert.deepEqual(checkCatalog(catalog(entry("a", { contract: { prd: "https://example.com/prd.md" } })), () => false), []);
});

test("an Eolent add-on repository is named eolent-<module>-<stack>, a third-party one is free", () => {
  const wrong = entry("a");
  wrong.implementations.dotnet.repository = "https://github.com/eolent/eolent-dotnet-a";
  assert.ok(checkCatalog(catalog(wrong), exists).some((x) => x.includes('"eolent-a-dotnet"')));
  const other = entry("a");
  other.implementations.dotnet.repository = "https://github.com/acme/whatever";
  assert.deepEqual(checkCatalog(catalog(other), exists), []);
});

test("a version range must be well formed", () => {
  const withRange = (r) => catalog(entry("x", { dependencies: [{ name: "x", versionRange: r }] }));
  for (const good of ["*", ">=0.2.0-alpha.1 <0.3.0", "^1.2.3", "~0.2.0", "1.0.0", ">=1.0.0 <2.0.0 || >=3.0.0"]) {
    assert.equal(validate(withRange(good)), true, good);
  }
  for (const bad of [">=0.2.0-alpha.1 <0.3", "latest", ">= 1.0.0", "1.0", "", " >=1.0.0", ">=1.0.0  <2.0.0", "01.0.0"]) {
    assert.equal(validate(withRange(bad)), false, bad);
  }
  const k = entry("x");
  k.implementations.dotnet.kernel = "0.2";
  assert.equal(validate(catalog(k)), false);
});

test("a repository URL with a trailing .git or / is refused, so the naming rule cannot be skipped", () => {
  for (const url of ["https://github.com/eolent/eolent-x-dotnet.git", "https://github.com/eolent/eolent-x-dotnet/"]) {
    const e = entry("x");
    e.implementations.dotnet.repository = url;
    assert.equal(validate(catalog(e)), false, url);
  }
  const upper = entry("x");
  upper.implementations.dotnet.repository = "https://github.com/Eolent/eolent-dotnet-x";
  assert.ok(checkCatalog(catalog(upper), exists).some((p) => p.includes('"eolent-x-dotnet"')));
});
