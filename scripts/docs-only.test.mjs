import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { changedFiles, docsOnly } from "./docs-only.mjs";

test("Markdown outside conformance/ is documentation", () => {
  assert.equal(docsOnly(["README.md", "docs/adr/0001-x.md", "spec/mail.md", "modules/README.md"]), true);
});

test("one other file makes the self-test run", () => {
  for (const file of ["spec/supported-cultures.json", "conformance/README.md", "conformance/tests/mail.test.mjs", "package.json",
    ".github/workflows/conformance.yml", "docs/commercial-add-ons.schema.json", "docs/readme.md.mjs"])
    assert.equal(docsOnly(["README.md", file]), false, file);
});

test("no changed files is not documentation only", () => assert.equal(docsOnly([]), false));

test("a code file renamed to Markdown is listed under both names", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "docs-only-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const git = (...args) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "commit.gpgsign=false", ...args], { cwd: dir, encoding: "utf8" });
  git("init", "-q");
  mkdirSync(join(dir, "docs"));
  writeFileSync(join(dir, "tool.mjs"), "export const a = 1;\n");
  git("add", "."); git("commit", "-q", "-m", "one");
  renameSync(join(dir, "tool.mjs"), join(dir, "docs", "é.md"));
  git("add", "-A"); git("commit", "-q", "-m", "two");
  const files = changedFiles("HEAD^1", "HEAD", dir);
  assert.deepEqual(files.sort(), ["docs/é.md", "tool.mjs"]);
  assert.equal(docsOnly(files), false);
  assert.throws(() => changedFiles("no-such-commit", "HEAD", dir));
});
