// The registry check for one implementation repository (docs/plans/api-path-registry.md, step R4): finds the module
// manifests of the repository, swaps them into the hub's list and runs the check. One line in a repository's CI:
//   node hub/scripts/registry/check-repo.mjs --stack dotnet|kotlin [--dir <repository>] [--kernel]
// The list, the reserved names and the check are those of the hub checkout this script is in.

import { readdirSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

const skip = new Set([".git", "node_modules", "bin", "obj", "build", "test", "tests", "templates", "samples"]);
const skipAtRoot = new Set(["hub"]); // the checkout of the hub this script runs from
// .NET: src/Eolent.X/Eolent.X.Api/module.json. Kotlin: <module>/eolent-x-api/src/main/resources/META-INF/eolent/modules/x/module.json.
const patterns = {
  dotnet: /^src\/[^/]+\/[^/]+\.Api\/module\.json$/,
  kotlin: /^(?:.+\/)?eolent-[^/]+-api\/src\/main\/resources\/META-INF\/eolent\/modules\/[^/]+\/module\.json$/,
};

export function findManifests(dir, stack) {
  const out = [];
  const walk = (d) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      if (e.isDirectory()) {
        if (!skip.has(e.name) && !(d === dir && skipAtRoot.has(e.name))) walk(join(d, e.name));
      } else if (e.name === "module.json" && patterns[stack].test(relative(dir, join(d, e.name)).split(sep).join("/"))) {
        out.push(join(d, e.name));
      }
    }
  };
  walk(dir);
  return out.sort();
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const opt = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
  const stack = opt("--stack");
  if (!patterns[stack]) {
    console.error("usage: check-repo.mjs --stack dotnet|kotlin [--dir <repository>] [--kernel]");
    process.exit(2);
  }
  const dir = resolve(opt("--dir") ?? ".");
  const manifests = findManifests(dir, stack);
  if (!manifests.length) {
    console.error(`registry check: no module manifest found under ${dir} for the ${stack} layout.`);
    process.exit(1);
  }
  const checkArgs = manifests.flatMap((f) => ["--manifest", f, "--stack", stack, ...(args.includes("--kernel") ? ["--kernel"] : [])]);
  const check = join(dirname(fileURLToPath(import.meta.url)), "check.mjs");
  const res = spawnSync(process.execPath, [check, ...checkArgs], { stdio: "inherit" });
  process.exit(res.status ?? 1);
}
