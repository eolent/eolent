import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { buildList, buildModule, checkInputs, checkList, checkSpecCopy, manifestPath, normalizePath, renderMarkdown, swapManifest } from "./lib.mjs";
import { createLimiter, fetchText, generate } from "./generate.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const json = (p) => JSON.parse(readFileSync(join(root, p), "utf8"));

const op = (method, path, operationId, permission = "X.Read", tenancy) => ({ method, path, operationId, permission, ...(tenancy ? { tenancy } : {}) });
const manifest = (name, operations, extra = {}) => ({ name, version: "1.0.0", operations, permissions: [], events: [], errors: [], ...extra });
const mod = (name, kind, operations, extra) => buildModule({ name, kind, manifests: { dotnet: manifest(name, operations, extra), kotlin: manifest(name, operations, extra) } });
const list = (...modules) => buildList(modules, { kernel: { version: "1" }, addOns: {} });
const reserved = { reserved: [{ name: "users", module: "identity" }, { name: "user-lookup", module: "identity" }], existing: [] };

test("parameters are normalised", () => {
  assert.equal(normalizePath("/api/v1/people/{personId}"), normalizePath("/api/v1/People/{id:guid}/"));
});

test("the alpha.16 clash: the kernel's lookup and Parties' people list in one path", () => {
  // The kernel's people lookup (renamed to /api/v1/user-lookup afterwards) and Parties' people resource.
  const identity = mod("identity", "kernel", [op("GET", "/api/v1/people", "identityPeopleLookup", "Identity.Users.Read")]);
  const parties = mod("parties", "add-on", [op("GET", "/api/v1/people", "partiesPeopleList", "Parties.People.Read")]);
  const problems = checkList(list(identity, parties), { reserved: [{ name: "people", module: "identity" }], existing: [] });
  assert.ok(problems.some((p) => /duplicate route GET \/api\/v1\/people: identity .* and parties/.test(p)), problems.join("\n"));
  const fixed = mod("identity", "kernel", [op("GET", "/api/v1/user-lookup", "identityPeopleLookup", "Identity.Users.Read")]);
  assert.deepEqual(checkList(list(fixed, parties), reserved), []);
});

test("the same route with a differently named parameter is a duplicate", () => {
  const a = mod("a", "add-on", [op("GET", "/api/v1/things/{thingId}", "aGet")]);
  const b = mod("b", "add-on", [op("GET", "/api/v1/things/{id}", "bGet")]);
  assert.ok(checkList(list(a, b), reserved).some((p) => p.includes("duplicate route")));
});

test("another method on the same path is fine", () => {
  const a = mod("a", "add-on", [op("GET", "/api/v1/things", "aList")]);
  const b = mod("b", "add-on", [op("POST", "/api/v1/things", "bCreate")]);
  assert.deepEqual(checkList(list(a, b), reserved), []);
});

test("a static segment shadowing another module's parameter", () => {
  const a = mod("a", "add-on", [op("GET", "/api/v1/things/{thingId}", "aGet")]);
  const b = mod("b", "add-on", [op("GET", "/api/v1/things/lookup", "bLookup")]);
  assert.ok(checkList(list(a, b), reserved).some((p) => p.includes("shadows a parameter")));
});

test("global names: operationId, permission, event, error code", () => {
  const a = mod("a", "add-on", [op("GET", "/api/v1/a", "same")], { permissions: [{ name: "P.X" }], events: [{ name: "e.x", direction: "publishes" }], errors: [{ code: "E.X" }] });
  const b = mod("b", "add-on", [op("GET", "/api/v1/b", "same")], { permissions: [{ name: "P.X" }], events: [{ name: "e.x", direction: "publishes" }], errors: [{ code: "E.X" }] });
  const text = checkList(list(a, b), reserved).join("\n");
  for (const what of ['operationId "same"', 'permission "P.X"', 'event "e.x"', 'error code "E.X"']) assert.ok(text.includes(what), what);
});

test("an event one module publishes and another subscribes to is not a clash", () => {
  const a = mod("a", "add-on", [], { events: [{ name: "e.x", direction: "publishes" }] });
  const b = mod("b", "add-on", [], { events: [{ name: "e.x", direction: "subscribes" }] });
  assert.deepEqual(checkList(list(a, b), reserved), []);
});

test(".NET and Kotlin must declare the same operations", () => {
  const m = buildModule({ name: "a", kind: "add-on", manifests: { dotnet: manifest("a", [op("GET", "/api/v1/a", "aList"), op("GET", "/api/v1/a2", "aList2")]), kotlin: manifest("a", [op("GET", "/api/v1/a", "aList")]) } });
  const problems = checkList(list(m), reserved);
  assert.equal(problems.length, 1);
  assert.match(problems[0], /declared by dotnet but not by kotlin/);
});

test("a missing tenancy is the schema default", () => {
  const m = buildModule({ name: "a", kind: "add-on", manifests: { dotnet: manifest("a", [op("GET", "/api/v1/a", "aList", "X", "tenantScoped")]), kotlin: manifest("a", [op("GET", "/api/v1/a", "aList", "X")]) } });
  assert.deepEqual(checkList(list(m), reserved), []);
});

test("reserved names: an add-on must not use one, unless it already did", () => {
  const a = mod("a", "add-on", [op("GET", "/api/v1/users/export", "aExport")]);
  assert.ok(checkList(list(a), reserved).some((p) => p.includes('"users" is a name the kernel reserves for identity')));
  assert.deepEqual(checkList(list(a), { ...reserved, existing: [{ module: "a", name: "users" }] }), []);
  const k = mod("identity", "kernel", [op("GET", "/api/v1/users", "idUsers"), op("GET", "/api/v1/newthing", "idNew")]);
  assert.ok(checkList(list(k), reserved).some((p) => p.includes("does not reserve")));
});

test("a swapped manifest replaces the module and skips parity for it", () => {
  const base = list(mod("a", "add-on", [op("GET", "/api/v1/a", "aList")]), mod("b", "add-on", [op("GET", "/api/v1/b", "bList")]));
  const clash = manifest("a", [op("GET", "/api/v1/a", "aList"), op("GET", "/api/v1/b", "aClash")]);
  assert.ok(checkList(swapManifest(base, clash, "dotnet"), reserved).some((p) => p.includes("duplicate route")));
  assert.deepEqual(checkList(swapManifest(base, manifest("a", [op("GET", "/api/v1/a", "aList"), op("GET", "/api/v1/a3", "aNew")]), "dotnet"), reserved), []);
});

test("generating from fetched manifests", async () => {
  const inputs = { kernel: { version: "9.9.9", modules: ["identity"] }, addOns: { parties: { version: "9.9.8" } } };
  const catalog = { modules: [{ name: "parties", implementations: { dotnet: { repository: "https://github.com/eolent/eolent-parties-dotnet" }, react: { repository: "https://github.com/eolent/eolent-parties-react" } } }] };
  const seen = [];
  const out = await generate(inputs, catalog, async (url) => {
    seen.push(url);
    return JSON.stringify(manifest(url.includes("parties") ? "parties" : "identity", [op("GET", "/api/v1/x", "x")], { version: url.includes("v9.9.8") ? "9.9.8" : "9.9.9" }));
  });
  assert.deepEqual(seen.sort(), [
    "https://raw.githubusercontent.com/eolent/eolent-dotnet/v9.9.9/src/Eolent.Identity/Eolent.Identity.Api/module.json",
    "https://raw.githubusercontent.com/eolent/eolent-kotlin/v9.9.9/modules/identity/eolent-identity-api/src/main/resources/META-INF/eolent/modules/identity/module.json",
    "https://raw.githubusercontent.com/eolent/eolent-parties-dotnet/v9.9.8/src/Eolent.Parties/Eolent.Parties.Api/module.json",
  ].sort());
  assert.equal(out.modules.length, 2);
});

test("manifest paths follow the repositories' layouts", () => {
  assert.equal(manifestPath("dotnet", "party-checks", "add-on"), "src/Eolent.PartyChecks/Eolent.PartyChecks.Api/module.json");
  assert.equal(manifestPath("kotlin", "party-checks", "add-on"), "party-checks/eolent-party-checks-api/src/main/resources/META-INF/eolent/modules/party-checks/module.json");
});

test("the committed list is clean, pinned to the catalog, and its table matches", () => {
  const operations = json("modules/operations.json");
  assert.deepEqual(checkList(operations, json("modules/reserved-names.json")), []);
  assert.deepEqual(checkInputs(json("modules/registry-inputs.json"), json("modules/catalog.json")), []);
  assert.equal(readFileSync(join(root, "docs/api-paths.md"), "utf8"), renderMarkdown(operations) + "\n");
});

test("inputs and catalog disagree", () => {
  const catalog = { modules: [{ name: "a" }] };
  assert.equal(checkInputs({ addOns: {} }, catalog).length, 1);
  assert.equal(checkInputs({ addOns: { a: {}, z: {} } }, catalog).length, 1);
});

test("a swap keeps the other stack's committed routes in the check", () => {
  const both = buildModule({ name: "a", kind: "add-on", manifests: { dotnet: manifest("a", [op("GET", "/api/v1/a", "aList")]), kotlin: manifest("a", [op("GET", "/api/v1/a", "aList"), op("GET", "/api/v1/kt-only", "aKt")]) } });
  const base = list(both, mod("b", "add-on", [op("GET", "/api/v1/b", "bList")]));
  const swapped = swapManifest(base, manifest("a", [op("GET", "/api/v1/a", "aList")]), "dotnet");
  assert.ok(swapped.modules[0].operations.some((o) => o.path === "/api/v1/kt-only"));
  const clash = swapManifest(base, manifest("b", [op("GET", "/api/v1/b", "bList"), op("GET", "/api/v1/kt-only", "bClash")]), "dotnet");
  assert.ok(checkList(clash, reserved).some((p) => p.includes("duplicate route")));
});

test("the same operationId twice in one module", () => {
  const m = mod("a", "add-on", [op("GET", "/api/v1/a", "dup"), op("GET", "/api/v1/b", "dup")]);
  assert.ok(checkList(list(m), reserved).some((p) => p.includes("more than once in a")));
});

test("generate refuses a catalogued add-on without a pin, and a manifest that is not at the pinned version", async () => {
  const catalog = { modules: [{ name: "a", implementations: { dotnet: { repository: "https://github.com/eolent/eolent-a-dotnet" } } }] };
  await assert.rejects(generate({ kernel: { version: "1", modules: [] }, addOns: {} }, catalog, async () => "{}"), /no pinned version/);
  await assert.rejects(generate({ kernel: { version: "1", modules: [] }, addOns: { a: { version: "2.0.0" } } }, catalog, async () => JSON.stringify(manifest("a", []))), /says version 1.0.0/);
});

test("a swap drops a name the swapped stack no longer declares and keeps the other stack's", () => {
  const m = buildModule({ name: "a", kind: "add-on", manifests: { dotnet: manifest("a", [], { permissions: [{ name: "P.Old" }, { name: "P.Both" }] }), kotlin: manifest("a", [], { permissions: [{ name: "P.Both" }, { name: "P.Kt" }] }) } });
  const swapped = swapManifest(list(m), manifest("a", [], { permissions: [{ name: "P.Both" }] }), "dotnet");
  assert.deepEqual(swapped.modules[0].permissions.map((p) => p.name), ["P.Both", "P.Kt"]);
  const clash = list(swapped.modules[0], mod("b", "add-on", [], { permissions: [{ name: "P.Old" }] }));
  assert.deepEqual(checkList(clash, reserved), []);
});

test("one manifest declaring an operation twice is rejected", () => {
  assert.throws(() => buildModule({ name: "a", kind: "add-on", manifests: { dotnet: manifest("a", [op("GET", "/api/v1/a/{x}", "aGet"), op("GET", "/api/v1/a/{y}", "aGet")]) } }), /twice/);
});

test("the spec's copy of the reserved names equals the data", () => {
  const spec = readFileSync(join(root, "spec/api-conventions.md"), "utf8");
  const data = json("modules/reserved-names.json");
  assert.deepEqual(checkSpecCopy(spec, data), []);
  const drift = { ...data, reserved: [...data.reserved, { name: "extra", module: "identity" }] };
  assert.equal(checkSpecCopy(spec, drift).length, 1);
  assert.equal(checkSpecCopy("no tables", data).length, 2);
});

test("check-repo finds the manifests of each stack's layout and nothing else", async () => {
  const { mkdtempSync, mkdirSync, writeFileSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { findManifests } = await import("./check-repo.mjs");
  const d = mkdtempSync(join(tmpdir(), "reg-"));
  const put = (p) => {
    mkdirSync(join(d, dirname(p)), { recursive: true });
    writeFileSync(join(d, p), "{}");
  };
  put("src/Eolent.Parties/Eolent.Parties.Api/module.json");
  put("tests/Eolent.Parties.Tests/module.json");
  put("src/Eolent.Parties/Eolent.Parties.Api/bin/module.json");
  put("parties/eolent-parties-api/src/main/resources/META-INF/eolent/modules/parties/module.json");
  put("parties/eolent-parties-api/src/test/resources/dotnet/module.json");
  put("modules/jobs/eolent-jobs-api/src/main/resources/META-INF/eolent/modules/jobs/module.json");
  put("parties/eolent-parties-sample/src/main/resources/META-INF/eolent/modules/parties/module.json");
  put("hub/src/Eolent.X/Eolent.X.Api/module.json");
  const rel = (list) => list.map((f) => f.slice(d.length + 1).split("\\").join("/"));
  assert.deepEqual(rel(findManifests(d, "dotnet")), ["src/Eolent.Parties/Eolent.Parties.Api/module.json"]);
  assert.deepEqual(rel(findManifests(d, "kotlin")), [
    "modules/jobs/eolent-jobs-api/src/main/resources/META-INF/eolent/modules/jobs/module.json",
    "parties/eolent-parties-api/src/main/resources/META-INF/eolent/modules/parties/module.json",
  ]);
});

// fetchText: the answers of raw.githubusercontent.com that a retry fixes, and the ones it does not.
const answer = (status, body = "", headers = {}) => ({ ok: status >= 200 && status < 300, status, text: async () => body, headers: new Headers(headers) });
const script = (...steps) => {
  const calls = [];
  const sleeps = [];
  const fetchFn = async () => {
    calls.push(1);
    const step = steps[Math.min(calls.length, steps.length) - 1];
    if (step instanceof Error) throw step;
    return step;
  };
  return { fetchFn, sleep: async (ms) => void sleeps.push(ms), calls, sleeps };
};

test("fetchText retries a 503, a 429 and a network error, and returns the text of the first good answer", async () => {
  const s = script(answer(503), new TypeError("fetch failed"), answer(429), answer(200, "ok"));
  assert.equal(await fetchText("https://example.test/a", s), "ok");
  assert.equal(s.calls.length, 4);
  assert.equal(s.sleeps.length, 3);
  assert.ok(s.sleeps[1] > s.sleeps[0] && s.sleeps[2] > s.sleeps[1], "the wait does not grow");
});

test("fetchText fails at once on a 404 and gives up after the attempts on a 503", async () => {
  const notFound = script(answer(404));
  await assert.rejects(fetchText("https://example.test/b", notFound), /HTTP 404/);
  assert.equal(notFound.calls.length, 1);

  const down = script(answer(503));
  await assert.rejects(fetchText("https://example.test/c", { ...down, attempts: 3 }), /HTTP 503 \(after 3 attempts\)/);
  assert.equal(down.calls.length, 3);
});

test("fetchText waits for the Retry-After of the server when it is longer than its own wait", async () => {
  const s = script(answer(429, "", { "retry-after": "7" }), answer(200, "ok"));
  assert.equal(await fetchText("https://example.test/d", s), "ok");
  assert.deepEqual(s.sleeps, [7000]);
});

test("the limiter never runs more tasks than its limit, however the tasks arrive", async () => {
  const limit = createLimiter(3);
  let inFlight = 0;
  let peak = 0;
  const task = async () => {
    inFlight++;
    peak = Math.max(peak, inFlight);
    await new Promise((r) => setImmediate(r));
    await Promise.resolve();
    inFlight--;
  };
  // Tasks that start more tasks after an await, as `generate` does for the next stack of a module.
  const chained = async () => {
    await limit(task);
    await Promise.resolve();
    await limit(task);
  };
  await Promise.all([...Array.from({ length: 20 }, () => limit(task)), ...Array.from({ length: 20 }, chained)]);
  assert.ok(peak <= 3, `${peak} tasks ran at once`);
  assert.equal(inFlight, 0);
});

test("fetchText reads Retry-After given as an HTTP date, and ignores one it cannot read", async () => {
  const at = new Date(Date.now() + 9000).toUTCString();
  const dated = script(answer(503, "", { "retry-after": at }), answer(200, "ok"));
  assert.equal(await fetchText("https://example.test/e", dated), "ok");
  assert.ok(dated.sleeps[0] >= 7000 && dated.sleeps[0] <= 9000, `waited ${dated.sleeps[0]} ms`);

  const unreadable = script(answer(503, "", { "retry-after": "soon" }), answer(200, "ok"));
  assert.equal(await fetchText("https://example.test/f", unreadable), "ok");
  assert.ok(unreadable.sleeps[0] < 2000);
});

test("fetchText gives each attempt a timeout signal", async () => {
  let signal;
  const fetchFn = async (_url, init) => {
    signal = init.signal;
    return answer(200, "ok");
  };
  await fetchText("https://example.test/g", { fetchFn });
  assert.ok(signal instanceof AbortSignal);
});
