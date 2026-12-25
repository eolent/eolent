// Validates the Eolent hub repository:
//   1. every .json file parses
//   2. every spec/examples/*.json validates against spec/module.schema.json
//      and passes the cross-reference rules in checkManifest and the localization checks
//   2b. conformance/fixtures/*.json validate against conformance/fixtures.schema.json
//   2c. modules/catalog.json validates against modules/catalog.schema.json and passes checkCatalog
//   2d. spec/tooling/tools.v1.json lists tools sorted by unique name, each with a description and an input schema that compiles, the 12 tools of v1 among them
//   3. relative links in Markdown files and llms.txt files resolve to existing files
// Usage: npm run validate

import { readFileSync, readdirSync, statSync, existsSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import { checkManifest } from "./manifest-checks.mjs";
import { checkLocalization } from "./localization-checks.mjs";
import { checkCultureList, checkLanguagesDoc } from "./culture-checks.mjs";
import { checkDirectories } from "./check-cultures.mjs";
import { checkCatalog } from "./catalog-checks.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const skipDirs = new Set([".git", "node_modules"]);
const errors = [];

function walk(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    if (skipDirs.has(name)) continue;
    const full = join(dir, name);
    if (statSync(full).isDirectory()) out.push(...walk(full));
    else out.push(full);
  }
  return out;
}

const rel = (p) => relative(root, p).split(sep).join("/");
const files = walk(root);

// 1. JSON files parse
const parsed = new Map();
for (const file of files.filter((f) => f.endsWith(".json"))) {
  try {
    parsed.set(file, JSON.parse(readFileSync(file, "utf8")));
  } catch (e) {
    errors.push(`${rel(file)}: invalid JSON (${e.message})`);
  }
}

// 2. Examples validate against the manifest schema
const schemaPath = join(root, "spec", "module.schema.json");
const schema = parsed.get(schemaPath);
if (!schema) {
  errors.push("spec/module.schema.json: missing or unparseable, cannot validate examples");
} else {
  const ajv = new Ajv2020({ allErrors: true, strict: true, allowUnionTypes: true });
  addFormats(ajv);
  let validate = null;
  try {
    validate = ajv.compile(schema);
  } catch (e) {
    errors.push(`spec/module.schema.json: schema does not compile (${e.message})`);
  }
  if (validate) {
    const examplesDir = join(root, "spec", "examples") + sep;
    const examples = [...parsed.keys()].filter((f) => f.startsWith(examplesDir) && !f.startsWith(join(examplesDir, "i18n") + sep));
    if (examples.length === 0) errors.push("spec/examples: no example manifests found");
    for (const file of examples) {
      const manifest = parsed.get(file);
      if (!validate(manifest)) {
        for (const err of validate.errors) {
          errors.push(`${rel(file)}: ${err.instancePath || "/"} ${err.message}`);
        }
        continue; // the cross-reference checks need a schema-valid manifest
      }
      for (const problem of checkManifest(manifest)) errors.push(`${rel(file)}: ${problem}`);
      const resourceFiles = new Map();
      for (const r of manifest.localization?.resources ?? []) {
        try {
          resourceFiles.set(r, JSON.parse(readFileSync(resolve(dirname(file), r), "utf8")));
        } catch {
          resourceFiles.set(r, undefined);
        }
      }
      for (const problem of checkLocalization(manifest, resourceFiles)) errors.push(`${rel(file)}: ${problem}`);
    }
  }
}

// 2a. The languages of the distribution (spec/supported-cultures.json, docs/languages.md): the list is well formed,
// every language has a row in the status table, and the example resource files that exist are correct.
{
  const listPath = join(root, "spec", "supported-cultures.json");
  const list = parsed.get(listPath);
  if (!list) {
    errors.push("spec/supported-cultures.json: missing or unparseable");
  } else {
    for (const problem of checkCultureList(list)) errors.push(`spec/supported-cultures.json: ${problem}`);
    try {
      for (const problem of checkLanguagesDoc(list, readFileSync(join(root, "docs", "languages.md"), "utf8"))) errors.push(problem);
    } catch {
      errors.push("docs/languages.md: missing");
    }
    // The examples are small and need only English; a file that exists in another language must still be correct.
    for (const problem of checkDirectories([join(root, "spec", "examples")], [list.source], list).problems) errors.push(rel(problem));
  }
}

// 2b. Conformance fixtures validate against conformance/fixtures.schema.json.
const fixturesSchemaPath = join(root, "conformance", "fixtures.schema.json");
const fixturesSchema = parsed.get(fixturesSchemaPath);
if (!fixturesSchema) {
  errors.push("conformance/fixtures.schema.json: missing or unparseable");
} else {
  const ajvF = new Ajv2020({ allErrors: true, strict: true });
  addFormats(ajvF);
  try {
    const validateFixtures = ajvF.compile(fixturesSchema);
    const dir = join(root, "conformance", "fixtures") + sep;
    const fixtureFiles = [...parsed.keys()].filter((f) => f.startsWith(dir));
    if (fixtureFiles.length === 0) errors.push("conformance/fixtures: no fixtures found");
    for (const file of fixtureFiles) {
      if (!validateFixtures(parsed.get(file))) {
        for (const err of validateFixtures.errors) errors.push(`${rel(file)}: ${err.instancePath || "/"} ${err.message}`);
      }
    }
  } catch (e) {
    errors.push(`conformance/fixtures.schema.json: schema does not compile (${e.message})`);
  }
}

// 2c. The module catalog (ADR 0013) validates against its schema and passes the cross-reference checks.
const catalogSchemaPath = join(root, "modules", "catalog.schema.json");
const catalogPath = join(root, "modules", "catalog.json");
if (!parsed.get(catalogSchemaPath) || !parsed.get(catalogPath)) {
  errors.push("modules/catalog.json and modules/catalog.schema.json: missing or unparseable");
} else {
  const ajvC = new Ajv2020({ allErrors: true, strict: true });
  addFormats(ajvC);
  try {
    const validateCatalog = ajvC.compile(parsed.get(catalogSchemaPath));
    const catalog = parsed.get(catalogPath);
    if (!validateCatalog(catalog)) {
      for (const err of validateCatalog.errors) errors.push(`modules/catalog.json: ${err.instancePath || "/"} ${err.message}`);
    } else {
      for (const problem of checkCatalog(catalog, (p) => existsSync(join(root, p)))) errors.push(`modules/catalog.json: ${problem}`);
    }
  } catch (e) {
    errors.push(`modules/catalog.schema.json: schema does not compile (${e.message})`);
  }
}

// 2d. The MCP tools contract (spec/tooling/README.md): tools sorted by unique name, each with a description and an
// input schema that compiles. The content itself is the servers' contract and is checked against them in each stack.
const toolsPath = join(root, "spec", "tooling", "tools.v1.json");
const tools = parsed.get(toolsPath);
if (!Array.isArray(tools) || tools.length === 0) {
  errors.push("spec/tooling/tools.v1.json: missing, unparseable or not a non-empty array");
} else {
  const ajvT = new Ajv2020({ allErrors: true, strict: false });
  addFormats(ajvT);
  const names = tools.map((t) => t?.name);
  tools.forEach((tool, i) => {
    const where = `spec/tooling/tools.v1.json: /${i}`;
    if (typeof tool?.name !== "string" || !/^[a-z][a-z0-9_]*$/.test(tool.name)) errors.push(`${where} name must be a snake_case string`);
    if (typeof tool?.description !== "string" || tool.description.trim() === "") errors.push(`${where} (${tool?.name}) needs a description`);
    if (tool?.inputSchema?.type !== "object") errors.push(`${where} (${tool?.name}) inputSchema must be an object schema`);
    else {
      try {
        ajvT.compile(tool.inputSchema);
      } catch (e) {
        errors.push(`${where} (${tool.name}) inputSchema does not compile (${e.message})`);
      }
    }
  });
  const expected = ["add_entity", "add_migration", "add_module", "add_web_project", "get_manifest", "get_module_guide", "list_modules", "list_operations", "new_application", "read_doc", "search_docs", "sync_web_client"];
  // v1 is only ever extended (spec/tooling/README.md): every tool of the first version stays.
  for (const name of expected) if (!names.includes(name)) errors.push(`spec/tooling/tools.v1.json: ${name} is missing; a removal needs tools.v2.json`);
  const sorted = [...names].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  if (new Set(names).size !== names.length) errors.push("spec/tooling/tools.v1.json: tool names must be unique");
  if (names.some((n, i) => n !== sorted[i])) errors.push("spec/tooling/tools.v1.json: tools must be sorted by name (ordinal)");
}

// The hub's llms.txt follows the structure in spec/localization.md section 7.
const llms = join(root, "llms.txt");
if (!existsSync(llms)) {
  errors.push("llms.txt: missing at the repository root");
} else {
  const text = readFileSync(llms, "utf8");
  if (!/^# \S/m.test(text)) errors.push("llms.txt: no first-level heading");
  if (!/^> \S/m.test(text)) errors.push("llms.txt: no summary blockquote");
  for (const section of ["Contract", "Docs"]) {
    if (!new RegExp(`^## ${section}\\s*$`, "m").test(text)) errors.push(`llms.txt: no "## ${section}" section`);
  }
}

// 3. Relative Markdown links resolve.
// Coverage note: only inline links of the form [text](target) are checked.
// Angle-bracket destinations ([x](<path with spaces.md>)), targets containing
// ")" or whitespace, reference-style links and HTML links are not checked.
const linkRe = /\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g;
for (const file of files.filter((f) => f.endsWith(".md") || f.endsWith("/llms.txt"))) {
  const text = readFileSync(file, "utf8").replace(/```[\s\S]*?```/g, "");
  for (const match of text.matchAll(linkRe)) {
    const target = match[1];
    if (/^([a-z][a-z0-9+.-]*:|#|\/\/)/i.test(target)) continue; // external or in-page
    let path;
    try {
      path = decodeURIComponent(target.split("#")[0].split("?")[0]);
    } catch {
      errors.push(`${rel(file)}: malformed link target "${target}"`);
      continue;
    }
    if (!path) continue;
    const resolved = path.startsWith("/") ? join(root, path) : resolve(dirname(file), path);
    if (!existsSync(resolved)) errors.push(`${rel(file)}: broken link to "${target}"`);
  }
}

if (errors.length > 0) {
  console.error(`Validation failed (${errors.length} problem${errors.length === 1 ? "" : "s"}):`);
  for (const e of errors) console.error(`  - ${e}`);
  process.exit(1);
}
console.log(
  `OK: ${parsed.size} JSON file(s) parse, examples, fixtures and the module catalog validate, Markdown links resolve.`
);
