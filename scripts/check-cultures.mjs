#!/usr/bin/env node
// Checks the resource files of a repository (spec/localization.md, strategy LANGUAGES-PLAN.md section 3).
//
//   node scripts/check-cultures.mjs --expected en,cs <directory> [<directory> ...]
//
// Finds every directory under an `i18n` folder, or the platform messages folder of a kernel (and the folder itself) that holds an `en.json`, and checks each language in --expected against it: the file
// exists, has exactly the keys of English, the same arguments and the plural forms its language needs. A language of
// the list (spec/supported-cultures.json) that is not expected is counted as missing, never an error; a file for a
// language that is not expected must still be complete. Exit code 1 when there is a problem.

import { readdirSync, readFileSync, existsSync, statSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { checkCultureMessages } from "./culture-checks.mjs";

const skip = new Set(["node_modules", "bin", "obj", "build", "dist", ".git", ".claude", ".gradle", ".cache", "target"]);

export function findI18nDirectories(root) {
  const found = [];
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (!entry.isDirectory() || skip.has(entry.name) || entry.name.endsWith("-wt") || entry.name.includes("-wt-")) continue;
      const path = join(dir, entry.name);
      if (/(^|[\\/])(i18n|Localization[\\/]Platform|kernel[\\/]localization)([\\/]|$)/.test(path) && existsSync(join(path, "en.json"))) found.push(path);
      walk(path);
    }
  };
  walk(root);
  return found.sort();
}

export function checkDirectories(roots, expected, list) {
  const problems = [];
  const missing = new Map();
  const dirs = roots.flatMap((r) => findI18nDirectories(r));
  for (const dir of dirs) {
    const read = (file) => {
      try {
        return JSON.parse(readFileSync(file, "utf8"));
      } catch (e) {
        problems.push(`${file}: ${e.message}`);
        return undefined;
      }
    };
    const source = read(join(dir, "en.json"));
    if (source === undefined) continue;
    const files = new Set(readdirSync(dir).filter((f) => f.endsWith(".json")).map((f) => f.slice(0, -5)));
    for (const culture of new Set([...expected, ...list.cultures.map((c) => c.code), ...files])) {
      if (culture === "en") continue;
      if (!files.has(culture)) {
        if (expected.includes(culture)) problems.push(`${dir}: no file for ${culture}`);
        else missing.set(culture, (missing.get(culture) ?? 0) + 1);
        continue;
      }
      const messages = read(join(dir, `${culture}.json`));
      if (messages !== undefined) problems.push(...checkCultureMessages(source, messages, culture).map((p) => `${dir}: ${p}`));
    }
  }
  const notExpected = list.cultures.filter((c) => c.code !== list.source && !expected.includes(c.code));
  return { problems, directories: dirs.length, missing: notExpected.map((c) => [c.code, missing.get(c.code) ?? 0]) };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const at = args.indexOf("--expected");
  if (at === -1 || args[at + 1] === undefined) {
    console.error("usage: check-cultures.mjs --expected en,cs <directory> [...]");
    process.exit(2);
  }
  const expected = args[at + 1].split(",");
  const roots = args.filter((_, i) => i !== at && i !== at + 1);
  const bad = roots.filter((r) => !existsSync(r) || !statSync(r).isDirectory());
  if (roots.length === 0 || bad.length > 0) {
    console.error(`not a directory: ${bad.join(", ") || "(none given)"}`);
    process.exit(2);
  }
  const list = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), "..", "spec", "supported-cultures.json"), "utf8"));
  const { problems, directories, missing } = checkDirectories(roots, expected, list);
  for (const p of problems) console.error(p);
  console.log(`${directories} resource directories checked for ${expected.join(", ")}`);
  for (const [code, n] of missing) console.log(`  ${code}: no file in ${n} of ${directories} (not expected yet)`);
  process.exit(problems.length === 0 ? 0 : 1);
}
