// Checks that the messages of one culture are a correct translation of the source (English) messages
// (spec/localization.md and strategy LANGUAGES-PLAN.md, section 3). Pure functions: the caller reads the files.

import { messageArguments } from "./localization-checks.mjs";

const isObject = (x) => x !== null && typeof x === "object" && !Array.isArray(x);

// The index of the brace that closes the one at `open`, honouring ICU quoting, or -1.
function matchBrace(message, open) {
  let depth = 0;
  let quoted = false;
  for (let i = open; i < message.length; i++) {
    const c = message[i];
    if (c === "'") {
      if (message[i + 1] === "'") i++;
      else if (quoted) quoted = false;
      else if (message[i + 1] === "{" || message[i + 1] === "}") quoted = true;
    } else if (!quoted && c === "{") depth++;
    else if (!quoted && c === "}") {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}

// The message with quoted literal text ('{' ... ') blanked out, so that a quoted brace is never read as syntax.
function maskQuoted(message) {
  let out = "";
  for (let i = 0; i < message.length; i++) {
    if (message[i] === "'" && message[i + 1] === "'") {
      out += "''";
      i++;
    } else if (message[i] === "'" && (message[i + 1] === "{" || message[i + 1] === "}")) {
      let end = i + 1;
      while (end < message.length && !(message[end] === "'" && message[end + 1] !== "'")) end += message[end] === "'" ? 2 : 1;
      out += " ".repeat(Math.min(end, message.length - 1) - i + 1);
      i = end;
    } else out += message[i];
  }
  return out;
}

// The plural forms of a message: for each `{name, plural, ...}` the names of its options (`one`, `few`, `=0`).
export function pluralBlocks(source) {
  const message = maskQuoted(source);
  const blocks = [];
  const start = /\{\s*([A-Za-z_][A-Za-z0-9_]*)\s*,\s*plural\s*,/g;
  let m;
  while ((m = start.exec(message)) !== null) {
    const options = [];
    let i = m.index + m[0].length;
    for (;;) {
      while (/\s/.test(message[i] ?? "")) i++;
      if (i >= message.length || message[i] === "}") break;
      const key = /^(offset:\s*\d+|[^\s{}]+)/.exec(message.slice(i));
      if (!key) break;
      i += key[0].length;
      while (/\s/.test(message[i] ?? "")) i++;
      if (message[i] !== "{") break;
      const end = matchBrace(message, i);
      if (end === -1) break;
      if (!key[0].startsWith("offset:")) options.push(key[0]);
      i = end + 1;
    }
    blocks.push({ argument: m[1], options });
  }
  return blocks;
}

// What a culture's plural rules need. `required`: the categories that whole numbers up to 1000 select, so a message
// that lacks one would show the wrong form (Polish: one, few, many, other; Czech and Slovak: one, few, other;
// Japanese and Chinese: other). `allowed`: every category the rules know, including those only fractions select.
export function pluralCategories(culture) {
  const rules = new Intl.PluralRules(culture);
  const required = new Set();
  for (let n = 0; n <= 1000; n++) required.add(rules.select(n));
  return { required, allowed: new Set(rules.resolvedOptions().pluralCategories) };
}

// source, messages: flat objects of key to ICU message. Returns a list of problems (empty: the translation is sound).
// complete: false allows keys of the source to be missing (a language still being translated); extra keys and bad
// messages are problems either way.
export function checkCultureMessages(source, messages, culture, { complete = true } = {}) {
  const out = [];
  if (!isObject(source) || !isObject(messages)) return ["source and messages must be JSON objects"];
  let categories;
  try {
    categories = pluralCategories(culture);
  } catch {
    return [`"${culture}" is not a language tag`];
  }
  for (const key of Object.keys(messages)) {
    if (!Object.hasOwn(source, key)) out.push(`${culture}: key "${key}" is not in the source file`);
  }
  for (const [key, text] of Object.entries(source)) {
    if (!Object.hasOwn(messages, key)) {
      if (complete) out.push(`${culture}: lacks the key "${key}"`);
      continue;
    }
    const value = messages[key];
    if (typeof value !== "string") {
      out.push(`${culture}: value of "${key}" must be a string`);
      continue;
    }
    if (value.trim() === "" && text.trim() !== "") {
      out.push(`${culture}: message "${key}" is empty`);
      continue;
    }
    const want = messageArguments(text);
    const have = messageArguments(value);
    if (have === null) {
      out.push(`${culture}: message "${key}" is not valid ICU MessageFormat`);
      continue;
    }
    if (want !== null) {
      const missing = [...want].filter((a) => !have.has(a));
      const extra = [...have].filter((a) => !want.has(a));
      if (missing.length > 0) out.push(`${culture}: message "${key}" lacks the argument ${missing.map((a) => `{${a}}`).join(", ")} of the source`);
      if (extra.length > 0) out.push(`${culture}: message "${key}" uses ${extra.map((a) => `{${a}}`).join(", ")}, which the source does not`);
    }
    for (const block of pluralBlocks(value)) {
      const names = new Set(block.options);
      if (!names.has("other")) out.push(`${culture}: plural of {${block.argument}} in "${key}" has no "other" form`);
      for (const need of categories.required) {
        if (!names.has(need)) out.push(`${culture}: plural of {${block.argument}} in "${key}" lacks the "${need}" form that ${culture} needs`);
      }
      for (const name of names) {
        if (!name.startsWith("=") && !categories.allowed.has(name)) {
          out.push(`${culture}: plural of {${block.argument}} in "${key}" has the form "${name}", which ${culture} does not use`);
        }
      }
    }
  }
  return out;
}

// The list of languages (spec/supported-cultures.json). Returns the problems of its shape.
export function checkCultureList(list) {
  const out = [];
  if (!isObject(list) || !Array.isArray(list.cultures)) return ["supported-cultures.json must have a cultures array"];
  const seen = new Set();
  for (const c of list.cultures) {
    if (!isObject(c) || typeof c.code !== "string") {
      out.push("every culture needs a code");
      continue;
    }
    try {
      if (Intl.getCanonicalLocales(c.code)[0] !== c.code) out.push(`culture "${c.code}" is not in canonical form`);
    } catch {
      out.push(`culture "${c.code}" is not a language tag`);
    }
    if (seen.has(c.code.toLowerCase())) out.push(`culture "${c.code}" appears twice`);
    seen.add(c.code.toLowerCase());
    if (typeof c.name !== "string" || typeof c.endonym !== "string") out.push(`culture "${c.code}" needs a name and an endonym`);
    if (!["source", "translated", "planned"].includes(c.status)) out.push(`culture "${c.code}" has the status "${c.status}": source, translated or planned`);
  }
  const sources = list.cultures.filter((c) => c.status === "source");
  if (sources.length !== 1 || sources[0].code !== list.source) out.push("exactly one culture, the one named in source, has the status source");
  const codes = new Set(list.cultures.map((c) => c.code));
  for (const [from, to] of Object.entries(list.negotiation?.aliases ?? {})) {
    if (!codes.has(to)) out.push(`alias "${from}" points to "${to}", which is not in the list`);
  }
  return out;
}

// docs/languages.md: every language of the list must have a row (the table is the only statement of what is reviewed).
export function checkLanguagesDoc(list, markdown) {
  const lines = markdown.split(/\r?\n/);
  return list.cultures
    .filter((c) => !lines.some((line) => line.startsWith(`| \`${c.code}\` |`)))
    .map((c) => `docs/languages.md has no row for "${c.code}"`);
}

// The invoice print (LANGUAGES-PLAN.md, LQ7): the cultures a repository releases for printing (the list in its code) against the column "Invoice print" of docs/languages.md.
// A released culture needs "the source" (English), "reviewed ..." or the old "unreviewed (in use ...)" of Czech; a culture whose cell says "reviewed ..." must be released, and every held culture must not say it.
export function checkPrintReleased(list, markdown, released) {
  const rows = new Map();
  for (const line of markdown.split(/\r?\n/)) {
    const cells = line.split("|").map((c) => c.trim());
    const match = /^`([^`]+)`$/.exec(cells[1] ?? "");
    if (match && cells.length >= 6) rows.set(match[1], cells[cells.length - 2]);
  }
  const problems = [];
  const codes = new Set(list.cultures.map((c) => c.code));
  for (const code of new Set(released.filter((c, i) => released.indexOf(c) !== i))) problems.push(`the released print culture "${code}" is listed more than once`);
  for (const code of released) if (!codes.has(code)) problems.push(`the released print culture "${code}" is not in the list of supported cultures`);
  for (const culture of list.cultures) {
    const cell = rows.get(culture.code);
    if (cell === undefined) {
      problems.push(`docs/languages.md has no row for "${culture.code}"`);
      continue;
    }
    const isReleased = released.includes(culture.code);
    // The two exemptions belong to their codes: English is the source, Czech was in use before the review rule existed. Every other language needs "reviewed".
    const readOrGrandfathered = culture.code === "en" ? /^the source/.test(cell) : culture.code === "cs" ? /^(reviewed\b|unreviewed \(in use)/.test(cell) : /^reviewed\b/.test(cell);
    if (isReleased && !readOrGrandfathered) problems.push(`"${culture.code}" is released for printing, but its "Invoice print" cell says "${cell}", not that a native speaker or accountant has read it`);
    if (!isReleased && /^reviewed\b/.test(cell)) problems.push(`"${culture.code}" is marked reviewed for printing in docs/languages.md, but the code does not release it`);
  }
  return problems;
}

// The cultures a source file releases for printing: the quoted codes in the list after the "=" of the declaration of ReleasedCultures or RELEASED_CULTURES (Kotlin setOf("en", "cs"), C# ["en", "cs"]); undefined without such a line.
export function releasedCultures(source) {
  // A declaration is code, not a comment or a usage that names the list: its line starts with a word, has no slash, star or equals sign before the name, and the name is followed directly by an optional type or { get; } and then the single "=". The first one that closes wins.
  for (const match of source.matchAll(/^[ \t]*[^\s/*][^\n/*=]*?\breleased_?cultures\b\s*(?::[^=\n(]*|\{[^}\n]*\}\s*)?=(?![=>])/gim)) {
    const codes = readList(source.slice(match.index + match[0].length));
    if (codes !== undefined) return codes;
  }
  return undefined;
}

// The quoted codes from the first opening bracket to its closing one, over as many lines as a formatter made of it. Brackets inside a quoted code and inside // and /* */ comments are not counted, and a commented-out code is not a code.
function readList(text) {
  let depth = 0;
  let code = null;
  const codes = [];
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (code !== null) {
      if (c === '"') {
        codes.push(code);
        code = null;
      } else code += c;
    } else if (c === '"') {
      if (depth > 0) code = "";
      else return undefined;
    } else if (c === "/" && text[i + 1] === "/") i = text.indexOf("\n", i) < 0 ? text.length : text.indexOf("\n", i);
    else if (c === "/" && text[i + 1] === "*") i = text.indexOf("*/", i + 2) < 0 ? text.length : text.indexOf("*/", i + 2) + 1;
    else if (c === "[" && text[i + 1] === "]") i++; // the empty brackets of an array type, string[]
    else if ("([{".includes(c)) depth++;
    else if (")]}".includes(c) && depth > 0 && --depth === 0) {
      // new() { "en" } and new string[0] { "en" }: empty brackets followed by an initializer are the constructor, not the list.
      if (codes.length === 0 && /^\s*[{[]/.test(text.slice(i + 1))) continue;
      // An empty quoted code is a mistake in the list, not something to drop: the list is unreadable.
      return codes.includes("") ? undefined : codes;
    }
  }
  return undefined;
}

// The culture of the list that a browser language is served in, or null for the default culture (spec/supported-cultures.json, negotiation).
export function negotiateCulture(list, tag) {
  let canonical;
  try {
    canonical = Intl.getCanonicalLocales(tag)[0];
  } catch {
    return null;
  }
  const lower = (s) => s.toLowerCase();
  const toDefault = (list.negotiation?.toDefault ?? []).map(lower);
  const aliases = new Map(Object.entries(list.negotiation?.aliases ?? {}).map(([k, v]) => [lower(k), v]));
  const codes = new Map(list.cultures.map((c) => [lower(c.code), c.code]));
  const parts = canonical.split("-");
  if (toDefault.some((d) => lower(canonical) === d || lower(canonical).startsWith(d + "-"))) return null;
  for (let n = parts.length; n >= 1; n--) {
    const candidate = lower(parts.slice(0, n).join("-"));
    if (toDefault.includes(candidate)) return null;
    if (codes.has(candidate)) return codes.get(candidate);
    if (aliases.has(candidate)) return aliases.get(candidate);
  }
  return null;
}
