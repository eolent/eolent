#!/usr/bin/env node
// The invoice print of a repository against docs/languages.md (strategy LANGUAGES-PLAN.md, LQ7, step L6).
//
//   node scripts/check-print-languages.mjs <source file with the ReleasedCultures line> [<source file> ...]
//
// Each file holds a declaration, on one line or wrapped by a formatter, of the cultures released for printing, as the Kotlin and C# modules do (the name is case-insensitive, with or without the underscore):
//   val RELEASED_CULTURES: Set<String> = setOf("en", "cs")
//   public static readonly string[] ReleasedCultures = ["en", "cs"];
// The list is compared with the column "Invoice print" of docs/languages.md of this repository (see culture-checks.mjs, checkPrintReleased). Exit code 1 when they disagree.

import { readFileSync } from "node:fs";
import { checkPrintReleased, releasedCultures } from "./culture-checks.mjs";

const here = (path) => new URL(path, import.meta.url);
const list = JSON.parse(readFileSync(here("../spec/supported-cultures.json"), "utf8"));
const doc = readFileSync(here("../docs/languages.md"), "utf8");

const files = process.argv.slice(2);
if (files.length === 0) {
  console.error("usage: node scripts/check-print-languages.mjs <file with ReleasedCultures> ...");
  process.exit(2);
}
let failed = false;
for (const file of files) {
  const released = releasedCultures(readFileSync(file, "utf8"));
  if (released === undefined || released.length === 0) {
    console.error(`${file}: no line that declares ReleasedCultures with quoted cultures`);
    failed = true;
    continue;
  }
  const problems = checkPrintReleased(list, doc, released);
  for (const p of problems) console.error(`${file}: ${p}`);
  if (problems.length === 0) console.log(`${file}: released for printing: ${released.join(", ")}; the rest print in English`);
  failed ||= problems.length > 0;
}
process.exit(failed ? 1 : 0);
