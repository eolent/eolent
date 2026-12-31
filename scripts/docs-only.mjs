// Says whether a change touches documentation only, so that the runner self-test can be skipped for it
// (.github/workflows/conformance.yml). Prints "docs_only=true" or "docs_only=false" for $GITHUB_OUTPUT.
//
//   node scripts/docs-only.mjs <base> <head>
//
// Documentation is a Markdown file outside conformance/. Other files under docs/ and spec/ count as code: the suite
// reads spec/supported-cultures.json. A change with no files is not documentation, so that a wrong comparison runs
// the self-test. An error of git stops the script, and with it the job.
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";

export const isDocumentation = (file) => file.endsWith(".md") && !file.startsWith("conformance/");
export const docsOnly = (files) => files.length > 0 && files.every(isDocumentation);

// --no-renames lists both names of a moved file, so code that is renamed to .md is seen. -z keeps names unquoted.
export const changedFiles = (base, head, cwd) =>
  execFileSync("git", ["diff", "--name-only", "--no-renames", "-z", base, head, "--"], { cwd, encoding: "utf8" })
    .split("\0").filter(Boolean);

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [base, head] = process.argv.slice(2);
  if (!base || !head) { console.error("usage: node scripts/docs-only.mjs <base> <head>"); process.exit(2); }
  const files = changedFiles(base, head);
  console.error(`${files.length} changed file(s):\n${files.join("\n")}`);
  console.log(`docs_only=${docsOnly(files)}`);
}
