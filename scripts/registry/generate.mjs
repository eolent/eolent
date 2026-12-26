// Generates modules/operations.json and docs/api-paths.md from the manifests named by modules/registry-inputs.json.
// The inputs are pinned versions (tags of the implementation repositories), so the output is a pure function of
// that file and of modules/catalog.json. Reads the manifests of public repositories over HTTPS.
//   node scripts/registry/generate.mjs           write both files
//   node scripts/registry/generate.mjs --check   fail if the committed files differ from what the pins produce

import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { buildList, buildModule, checkInputs, manifestPath, renderMarkdown, STACKS } from "./lib.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const readJson = (p) => JSON.parse(readFileSync(join(root, p), "utf8"));

async function fetchText(url) {
  for (let attempt = 1; ; attempt++) {
    const res = await fetch(url);
    if (res.ok) return res.text();
    if (res.status === 404 || attempt === 4) throw new Error(`${url}: HTTP ${res.status}`);
    await new Promise((r) => setTimeout(r, 1000 * attempt));
  }
}

const raw = (repo, tag, path) => `https://raw.githubusercontent.com/eolent/${repo}/v${tag}/${path}`;

/** @param {(url: string) => Promise<string>} fetcher */
export async function generate(inputs, catalog, fetcher = fetchText) {
  const pins = checkInputs(inputs, catalog);
  if (pins.length) throw new Error(pins.join("\n"));
  const jobs = [];
  for (const name of inputs.kernel.modules) {
    jobs.push({ name, kind: "kernel", version: inputs.kernel.version, repos: { dotnet: "eolent-dotnet", kotlin: "eolent-kotlin" } });
  }
  for (const m of catalog.modules) {
    const impls = m.implementations;
    jobs.push({
      name: m.name,
      kind: "add-on",
      version: inputs.addOns[m.name].version,
      repos: Object.fromEntries(STACKS.filter((s) => impls[s]).map((s) => [s, impls[s].repository.split("/").pop()])),
    });
  }
  const modules = await Promise.all(
    jobs.map(async (j) => {
      const manifests = {};
      for (const [stack, repo] of Object.entries(j.repos)) {
        manifests[stack] = JSON.parse(await fetcher(raw(repo, j.version, manifestPath(stack, j.name, j.kind))));
      }
      if (j.kind === "add-on") {
        for (const [stack, m] of Object.entries(manifests)) {
          if (m.version !== j.version) throw new Error(`${j.name} (${stack}): the manifest at the pinned tag v${j.version} says version ${m.version}`);
        }
      }
      return buildModule({ name: j.name, kind: j.kind, manifests });
    }),
  );
  return buildList(modules, inputs);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const inputs = readJson("modules/registry-inputs.json");
  const catalog = readJson("modules/catalog.json");
  const list = await generate(inputs, catalog);
  const json = JSON.stringify(list, null, 2) + "\n";
  const md = renderMarkdown(list) + "\n";
  if (process.argv.includes("--check")) {
    const stale = [];
    if (readFileSync(join(root, "modules/operations.json"), "utf8") !== json) stale.push("modules/operations.json");
    if (readFileSync(join(root, "docs/api-paths.md"), "utf8") !== md) stale.push("docs/api-paths.md");
    if (stale.length) {
      console.error(`${stale.join(" and ")} differ from what modules/registry-inputs.json produces. Run: node scripts/registry/generate.mjs`);
      process.exit(1);
    }
    console.log("registry list is up to date with its pinned inputs");
  } else {
    writeFileSync(join(root, "modules/operations.json"), json);
    writeFileSync(join(root, "docs/api-paths.md"), md);
    console.log(`wrote ${list.modules.length} modules, ${list.modules.reduce((n, m) => n + m.operations.length, 0)} operations`);
  }
}
