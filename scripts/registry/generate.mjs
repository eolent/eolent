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

// raw.githubusercontent.com answers 429 and 5xx now and then, and this script asks for about fifty files at once. So: at most
// MAX_CONCURRENT requests at a time, a timeout on each, and up to ATTEMPTS tries with a growing wait (1, 2, 4, 8, 16 seconds
// with some jitter, or the server's Retry-After when it is longer) for a network error, a timeout, 408, 429 and 5xx. Any other
// answer (404 above all: the tag or the file is wrong) fails at once. A request holds its slot while it waits to retry, on
// purpose: a server that answers 5xx or 429 gets fewer new requests, not the same number again. Retry-After is honoured up to
// 30 seconds; a longer wait would only stall a CI job, which fails with the answer it got instead. The limit is one per
// process (module state), which is right for this script, the only caller; a caller that runs several generates at once
// shares it.
const ATTEMPTS = 6;
const MAX_CONCURRENT = 6;
const TIMEOUT_MS = 20_000;
const RETRIED = (status) => status === 408 || status === 429 || status >= 500;

/** A limiter of `max` tasks at a time. A finished task hands its slot straight to the next waiter, so the count never dips while a slot is passed on. */
export function createLimiter(max) {
  let running = 0;
  const waiting = [];
  return async (task) => {
    if (running < max) running++;
    else await new Promise((resolve) => waiting.push(resolve));
    try {
      return await task();
    } finally {
      const next = waiting.shift();
      if (next) next();
      else running--;
    }
  };
}
const limited = createLimiter(MAX_CONCURRENT);

/** Exported for the tests, which pass a scripted `fetchFn` and a `sleep` that does not wait. */
/** @param {{ fetchFn?: typeof fetch, sleep?: (ms: number) => Promise<void>, attempts?: number }} [deps] */
export async function fetchText(url, { fetchFn = fetch, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), attempts = ATTEMPTS } = {}) {
  for (let attempt = 1; ; attempt++) {
    let failure;
    let waitMs = 1000 * 2 ** (attempt - 1) + Math.floor(Math.random() * 250);
    try {
      const res = await fetchFn(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
      if (res.ok) return await res.text();
      if (!RETRIED(res.status)) throw new Error(`${url}: HTTP ${res.status}`);
      failure = `HTTP ${res.status}`;
      const retryAfter = Number(res.headers?.get?.("retry-after"));
      if (Number.isFinite(retryAfter) && retryAfter > 0) waitMs = Math.max(waitMs, Math.min(retryAfter, 30) * 1000);
    } catch (e) {
      if (e instanceof Error && e.message.startsWith(`${url}: HTTP `)) throw e;
      failure = e instanceof Error ? e.message : String(e);
    }
    if (attempt >= attempts) throw new Error(`${url}: ${failure} (after ${attempt} attempts)`);
    await sleep(waitMs);
  }
}

const fetchLimited = (url) => limited(() => fetchText(url));

const raw = (repo, tag, path) => `https://raw.githubusercontent.com/eolent/${repo}/v${tag}/${path}`;

/** @param {(url: string) => Promise<string>} fetcher */
export async function generate(inputs, catalog, fetcher = fetchLimited) {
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
