import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { checkData, renderTable, replaceTable, START, END } from "./commercial-add-ons.mjs";

const catalog = { modules: [{ name: "approvals" }, { name: "parties" }] };
const item = (o = {}) => ({ id: "a", name: "A", module: null, package: null, status: "planned", covers: "c", staysFree: "f", ...o });

test("a consistent file has no problems", () => {
  const data = { plannedModules: [{ name: "crm" }], addOns: [item({ module: "crm" }), item({ id: "b", module: "approvals" })] };
  assert.deepEqual(checkData(data, catalog), []);
});

test("an add-on of an unknown module is reported", () => {
  const data = { plannedModules: [], addOns: [item({ module: "nope" })] };
  assert.match(checkData(data, catalog)[0], /neither in modules\/catalog\.json nor in plannedModules/);
});

test("a planned module that joined the catalog is reported", () => {
  const data = { plannedModules: [{ name: "parties" }], addOns: [] };
  assert.match(checkData(data, catalog)[0], /already/);
});

test("duplicate ids are reported", () => {
  const data = { plannedModules: [], addOns: [item(), item()] };
  assert.match(checkData(data, catalog)[0], /more than once/);
});

test("the table names the package in code font", () => {
  const t = renderTable({ addOns: [item({ name: "CRM sequences", package: "crm-pro" })] });
  assert.match(t, /\| \*\*CRM sequences \(`crm-pro`\)\*\* \| c \| f \|/);
});

test("replaceTable keeps the text around the markers", () => {
  const page = `before\n${START}\n\nold\n\n${END}\nafter`;
  assert.equal(replaceTable(page, "new"), `before\n${START}\n\nnew\n\n${END}\nafter`);
});

test("the page in the repository matches the data file", () => {
  const data = JSON.parse(readFileSync(new URL("../docs/commercial-add-ons.json", import.meta.url), "utf8"));
  const page = readFileSync(new URL("../docs/free-and-commercial.md", import.meta.url), "utf8");
  assert.ok(page.includes(renderTable(data)));
});
