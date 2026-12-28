import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { checkCultureList, checkCultureMessages, checkLanguagesDoc, checkPrintReleased, negotiateCulture, releasedCultures, pluralBlocks, pluralCategories } from "./culture-checks.mjs";

const list = JSON.parse(readFileSync(new URL("../spec/supported-cultures.json", import.meta.url), "utf8"));
const source = {
  "Billing.Invoices": "Invoices",
  "Billing.Greeting": "Hello, {name}",
  "Billing.Count": "{count, plural, one {# invoice} other {# invoices}}"
};
const problems = (messages, culture, options) => checkCultureMessages(source, messages, culture, options).join("\n");

test("the shipped list is well formed", () => assert.deepEqual(checkCultureList(list), []));
test("a list with a wrong status, a duplicate or a dangling alias is reported", () => {
  const bad = structuredClone(list);
  bad.cultures.push({ code: "cs", name: "x", endonym: "x", status: "done" });
  bad.negotiation.aliases.xx = "yy";
  const text = checkCultureList(bad).join("\n");
  assert.match(text, /appears twice/);
  assert.match(text, /status "done"/);
  assert.match(text, /points to "yy"/);
});

test("plural blocks are read, with nesting and exact values", () => {
  assert.deepEqual(pluralBlocks("{n, plural, =0 {none} one {# x} other {# xs}}"), [{ argument: "n", options: ["=0", "one", "other"] }]);
  assert.deepEqual(pluralBlocks("{a, plural, one {{b, plural, one {x} other {y}}} other {z}}").map((b) => b.argument), ["a", "b"]);
  assert.deepEqual(pluralBlocks("'{n, plural,' no block"), []);
});
test("the plural forms a culture needs come from its rules", () => {
  assert.deepEqual([...pluralCategories("pl").required].sort(), ["few", "many", "one"]);
  assert.deepEqual([...pluralCategories("cs").required].sort(), ["few", "one", "other"]);
  assert.deepEqual([...pluralCategories("sk").required].sort(), ["few", "one", "other"]);
  assert.deepEqual([...pluralCategories("ja").required], ["other"]);
  assert.deepEqual([...pluralCategories("zh-Hans").required], ["other"]);
  assert.deepEqual([...pluralCategories("de").required].sort(), ["one", "other"]);
});

test("a complete, correct translation has no problems", () => {
  const de = { "Billing.Invoices": "Rechnungen", "Billing.Greeting": "Hallo, {name}", "Billing.Count": "{count, plural, one {# Rechnung} other {# Rechnungen}}" };
  assert.equal(problems(de, "de"), "");
});
test("Japanese needs only other, and a Polish plural needs few and many", () => {
  const ja = { ...source, "Billing.Count": "{count, plural, other {#件の請求書}}" };
  assert.equal(problems(ja, "ja"), "");
  assert.match(problems({ ...source, "Billing.Count": "{count, plural, one {# faktura} other {# faktur}}" }, "pl"), /lacks the "few" form/);
  assert.match(problems({ ...source, "Billing.Count": "{count, plural, one {# 件} other {# 件}}" }, "ja"), /form "one", which ja does not use/);
  assert.match(problems({ ...source, "Billing.Count": "{count, plural, one {# x}}" }, "de"), /no "other" form/);
});
test("missing, extra and empty messages are reported", () => {
  assert.match(problems({ "Billing.Invoices": "x" }, "de"), /lacks the key "Billing.Greeting"/);
  assert.equal(problems({ "Billing.Invoices": "x" }, "de", { complete: false }), "");
  assert.match(problems({ ...source, "Billing.Other": "x" }, "de"), /key "Billing.Other" is not in the source/);
  assert.match(problems({ ...source, "Billing.Invoices": " " }, "de"), /is empty/);
});
test("arguments must match the source", () => {
  assert.match(problems({ ...source, "Billing.Greeting": "Hallo" }, "de"), /lacks the argument \{name\}/);
  assert.match(problems({ ...source, "Billing.Greeting": "Hallo {nom}" }, "de"), /uses \{nom\}/);
  assert.match(problems({ ...source, "Billing.Greeting": "Hallo {name" }, "de"), /not valid ICU/);
});
test("a culture that is not a language tag is reported", () => assert.match(problems(source, "not_a_tag"), /not a language tag/));

test("every language of the list needs a row in docs/languages.md", () => {
  assert.deepEqual(checkLanguagesDoc(list, readFileSync(new URL("../docs/languages.md", import.meta.url), "utf8")), []);
  assert.match(checkLanguagesDoc(list, "| `en` | x |").join("\n"), /no row for "de"/);
});

test("a browser language is matched to the list", () => {
  const n = (tag) => negotiateCulture(list, tag);
  assert.equal(n("de-AT"), "de");
  assert.equal(n("cs-CZ"), "cs");
  assert.equal(n("EN-us"), "en");
  assert.equal(n("pt"), "pt-BR");
  assert.equal(n("pt-PT"), "pt-BR");
  assert.equal(n("zh"), "zh-Hans");
  assert.equal(n("zh-CN"), "zh-Hans");
  assert.equal(n("zh-Hans-CN"), "zh-Hans");
  assert.equal(n("zh-TW"), null, "Traditional Chinese is not served in Simplified");
  assert.equal(n("zh-Hant-TW"), null);
  assert.equal(n("ru"), null);
  assert.equal(n("not_a_tag"), null);
});

test("the print column and the released cultures of a repository must agree", () => {
  const doc = readFileSync(new URL("../docs/languages.md", import.meta.url), "utf8");
  assert.deepEqual(checkPrintReleased(list, doc, ["en", "cs"]), []);
  // a culture released for printing while its row does not say it was read
  assert.match(checkPrintReleased(list, doc, ["en", "cs", "de"]).join("\n"), /"de" is released for printing/);
  // a row that says reviewed while the code holds the culture back
  const reviewed = doc.replace(/(\| `pl` \|.*\| )[^|]*\|\s*$/m, "$1reviewed (Anna Nowak, accountant, 2027-01-10) |");
  assert.match(checkPrintReleased(list, reviewed, ["en", "cs"]).join("\n"), /"pl" is marked reviewed/);
  assert.deepEqual(checkPrintReleased(list, reviewed, ["en", "cs", "pl"]), []);
  // the exemptions belong to their codes: another language cannot pass by copying "the source" or "unreviewed (in use)"
  const copied = doc.replace(/(\| `fr` \|.*\| )[^|]*\|\s*$/m, "$1the source |").replace(/(\| `it` \|.*\| )[^|]*\|\s*$/m, "$1unreviewed (in use) |");
  const bad = checkPrintReleased(list, copied, ["en", "cs", "fr", "it"]).join("\n");
  assert.match(bad, /"fr" is released for printing/);
  assert.match(bad, /"it" is released for printing/);
  assert.match(checkPrintReleased(list, doc.replace(/(\| `en` \|.*\| )[^|]*\|\s*$/m, "$1reviewed |"), ["en", "cs"]).join("\n"), /"en" is released for printing/);
  assert.match(checkPrintReleased(list, doc, ["en", "cs", "cs"]).join("\n"), /"cs" is listed more than once/);
  assert.deepEqual(checkPrintReleased(list, doc, []), []);
  assert.match(checkPrintReleased(list, doc, ["en", "xx"]).join("\n"), /"xx" is not in the list/);
  assert.match(checkPrintReleased(list, "| `en` | English | source | x | the source |", ["en"]).join("\n"), /no row for "cs"/);
});

test("the released cultures are read from the Kotlin and the C# declaration", () => {
  assert.deepEqual(releasedCultures('internal val ReleasedCultures: Set<String> = setOf("en", "cs")'), ["en", "cs"]);
  assert.deepEqual(releasedCultures('    public static readonly string[] ReleasedCultures = ["en", "cs", "pt-BR"];'), ["en", "cs", "pt-BR"]);
  assert.deepEqual(releasedCultures('val RELEASED_CULTURES: Set<String> = setOf("en", "cs")'), ["en", "cs"]);
  assert.deepEqual(releasedCultures('val RELEASED_CULTURES: Set<String> =\n    setOf(\n        "en",\n        "cs",\n        "de",\n    )\n\nval x = setOf("zz")'), ["en", "cs", "de"]);
  assert.deepEqual(releasedCultures('public static readonly string[] ReleasedCultures =\n[\n    "en",\n    "cs",\n];'), ["en", "cs"]);
  assert.deepEqual(releasedCultures('/** Held back: see [RELEASED_CULTURES], and <see cref="ReleasedCultures"/> = x. */\nval RELEASED_CULTURES = setOf("en", "cs")'), ["en", "cs"]);
  assert.deepEqual(releasedCultures('val RELEASED_CULTURES = setOf("a[", "cs")'), ["a[", "cs"]);
  assert.deepEqual(releasedCultures('val RELEASED_CULTURES = setOf(\n    "en", // the source )\n    /* "xx" ] */ "cs",\n)'), ["en", "cs"]);
  assert.deepEqual(releasedCultures('val RELEASED_CULTURES = setOf()'), []);
  // the C# forms with a typed array and a collection initializer
  assert.deepEqual(releasedCultures('public static readonly string[] ReleasedCultures = new string[] { "en", "cs" };'), ["en", "cs"]);
  assert.deepEqual(releasedCultures('public static readonly List<string> ReleasedCultures = new() { "en", "cs" };'), ["en", "cs"]);
  assert.deepEqual(releasedCultures('public static IReadOnlyList<string> ReleasedCultures { get; } = ["en", "cs"];'), ["en", "cs"]);
  // a first mention that never closes does not hide the real declaration below it
  assert.deepEqual(releasedCultures('val RELEASED_CULTURES = setOf(\n    "en"\nval RELEASED_CULTURES = setOf("cs")'), ["cs"]);
  assert.equal(releasedCultures('val RELEASED_CULTURES = setOf("en", "cs"'), undefined);
  assert.equal(releasedCultures("nothing here"), undefined);
});

test("a usage line that names the list is not a declaration", () => {
  const src = 'if (ReleasedCultures.Contains(tag)) x = 1;\nvar y = ReleasedCultures;\nbool b = z == ReleasedCultures;\npublic static IReadOnlyList<string> ReleasedCultures { get; } = ["en", "cs"];';
  assert.deepEqual(releasedCultures(src), ["en", "cs"]);
  assert.equal(releasedCultures('if (ReleasedCultures.Contains(tag)) x = ["de"];'), undefined);
});

test("an empty quoted code makes the list unreadable", () => {
  assert.equal(releasedCultures('val RELEASED_CULTURES = setOf("en", "")'), undefined);
});
