// The table of planned commercial add-ons in docs/free-and-commercial.md is generated from docs/commercial-add-ons.json.
// Usage: node scripts/commercial-add-ons.mjs          rewrite the table
//        node scripts/commercial-add-ons.mjs --check  fail when the page differs from the file (run by npm run validate)

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import Ajv2020 from "ajv/dist/2020.js";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
export const START = "<!-- commercial-add-ons:start (generated from commercial-add-ons.json; do not edit by hand) -->";
export const END = "<!-- commercial-add-ons:end -->";
const ABSOLUTE_DOCS = "https://github.com/eolent/eolent/blob/main/docs/";

/** The data file links with absolute URLs; the page in docs/ links relative to itself. */
export const relativeLinks = (md) => md.replaceAll(`](${ABSOLUTE_DOCS}`, "](");

/** Problems of the data file that the schema cannot express. */
export function checkData(data, catalog, fileExists = () => true) {
  const problems = [];
  const ids = new Set();
  const catalogNames = new Set(catalog.modules.map((m) => m.name));
  const planned = new Set();
  for (const p of data.plannedModules) {
    if (planned.has(p.name)) problems.push(`planned module "${p.name}" is listed more than once`);
    planned.add(p.name);
    if (!fileExists(p.prd)) problems.push(`planned module "${p.name}": prd "${p.prd}" is not a file in the hub`);
    if (catalogNames.has(p.name)) problems.push(`planned module "${p.name}" is in modules/catalog.json already: remove it from plannedModules`);
  }
  for (const a of data.addOns) {
    if (ids.has(a.id)) problems.push(`add-on "${a.id}" is listed more than once`);
    ids.add(a.id);
    if (a.package && a.module === null) problems.push(`add-on "${a.id}" has the package "${a.package}" but extends no module`);
    for (const text of [a.covers, a.staysFree]) {
      for (const [, url] of text.matchAll(/\]\(([^)]+)\)/g)) if (!url.startsWith(ABSOLUTE_DOCS)) problems.push(`add-on "${a.id}": link "${url}" must be an absolute ${ABSOLUTE_DOCS}... URL`);
    }
    if (a.module !== null && !catalogNames.has(a.module) && !planned.has(a.module)) {
      problems.push(`add-on "${a.id}" extends "${a.module}", which is neither in modules/catalog.json nor in plannedModules`);
    }
  }
  return problems;
}

export function renderTable(data) {
  const lines = ["| Planned add-on | What it covers | What stays free next to it |", "|---|---|---|"];
  for (const a of data.addOns) {
    const name = a.package ? `**${a.name} (\`${a.package}\`)**` : `**${a.name}**`;
    lines.push(`| ${name} | ${relativeLinks(a.covers)} | ${relativeLinks(a.staysFree)} |`);
  }
  return lines.join("\n");
}

export function replaceTable(page, table) {
  const s = page.indexOf(START);
  const e = page.indexOf(END);
  if (s < 0 || e < s) throw new Error("docs/free-and-commercial.md: the markers of the generated table are missing");
  return page.slice(0, s + START.length) + "\n\n" + table + "\n\n" + page.slice(e);
}

function main() {
  const read = (p) => JSON.parse(readFileSync(join(root, p), "utf8"));
  const data = read("docs/commercial-add-ons.json");
  const ajv = new Ajv2020({ allErrors: true, strict: true, allowUnionTypes: true });
  const validate = ajv.compile(read("docs/commercial-add-ons.schema.json"));
  const errors = [];
  if (!validate(data)) errors.push(...validate.errors.map((e) => `docs/commercial-add-ons.json${e.instancePath}: ${e.message}`));
  else errors.push(...checkData(data, read("modules/catalog.json"), (p) => existsSync(join(root, p))));
  const pagePath = join(root, "docs", "free-and-commercial.md");
  const page = readFileSync(pagePath, "utf8");
  let next = page;
  if (!errors.length) {
    try {
      next = replaceTable(page, renderTable(data));
    } catch (e) {
      console.error(e.message);
      process.exit(1);
    }
    if (process.argv.includes("--check")) {
      if (next !== page) errors.push("docs/free-and-commercial.md: the add-on table differs from docs/commercial-add-ons.json; run `npm run commercial:generate`");
    } else if (next !== page) {
      writeFileSync(pagePath, next);
      console.log("docs/free-and-commercial.md updated");
    }
  }
  if (errors.length) {
    for (const e of errors) console.error(e);
    process.exit(1);
  }
  if (process.argv.includes("--check")) console.log("commercial add-ons: the page matches the data file");
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
