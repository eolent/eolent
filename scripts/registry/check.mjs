// The registry check (docs/plans/api-path-registry.md, section 2): duplicate routes, shadowed parameters,
// duplicate operationId/permission/event/error code, .NET vs Kotlin parity, reserved names.
//   node scripts/registry/check.mjs [--list modules/operations.json] [--reserved modules/reserved-names.json]
//        [--manifest <module.json> --stack dotnet|kotlin [--kernel]]...
// Each --manifest replaces that module's rows with the candidate's (an add-on's CI, a kernel release candidate);
// a swapped module is not checked for parity against the other stack, which its own repository cannot change.
// --list and --reserved may be a path or an https URL.

import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { checkInputs, checkList, checkSpecCopy, swapManifest } from "./lib.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");

async function load(src) {
  return JSON.parse(/^https:/.test(src) ? await (await fetch(src)).text() : readFileSync(resolve(src), "utf8"));
}

const args = process.argv.slice(2);
const opts = { list: join(root, "modules/operations.json"), reserved: join(root, "modules/reserved-names.json"), swaps: [] };
for (let i = 0; i < args.length; i++) {
  if (args[i] === "--list") opts.list = args[++i];
  else if (args[i] === "--reserved") opts.reserved = args[++i];
  else if (args[i] === "--manifest") opts.swaps.push({ file: args[++i], stack: null, kernel: false });
  else if (args[i] === "--stack" || args[i] === "--kernel") {
    if (!opts.swaps.length) {
      console.error(`${args[i]} comes after the --manifest it belongs to`);
      process.exit(2);
    }
    if (args[i] === "--stack") opts.swaps.at(-1).stack = args[++i];
    else opts.swaps.at(-1).kernel = true;
  }
  else {
    console.error(`unknown argument ${args[i]}`);
    process.exit(2);
  }
}

let list = await load(opts.list);
const reserved = await load(opts.reserved);
for (const s of opts.swaps) {
  if (!["dotnet", "kotlin"].includes(s.stack)) {
    console.error(`--manifest ${s.file} needs --stack dotnet or --stack kotlin`);
    process.exit(2);
  }
  list = swapManifest(list, JSON.parse(readFileSync(resolve(s.file), "utf8")), s.stack, s.kernel ? "kernel" : "add-on");
}

const problems = checkList(list, reserved);
if (opts.list === join(root, "modules/operations.json")) {
  problems.push(...checkSpecCopy(readFileSync(join(root, "spec/api-conventions.md"), "utf8"), reserved));
  problems.push(...checkInputs(await load(join(root, "modules/registry-inputs.json")), await load(join(root, "modules/catalog.json"))));
}
if (problems.length) {
  console.error(`registry check failed:\n${problems.map((p) => `  - ${p}`).join("\n")}`);
  process.exit(1);
}
console.log(`registry check passed: ${list.modules.length} modules, ${list.modules.reduce((n, m) => n + m.operations.length, 0)} operations`);
