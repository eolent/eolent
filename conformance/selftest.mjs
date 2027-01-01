// Proves the conformance runner itself: it must pass against the correct stub and fail, on exactly the
// expected tests, against each stub that breaks one rule on purpose. The expectations are in
// selftest-expectations.json.
//
//   node conformance/selftest.mjs

import { spawn } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { createStub, JSON_MAX_LENGTH } from "./stub/server.mjs";
import { createRecordAccessStub } from "./stub/record-access.mjs";
import { createSignInResetStub } from "./stub/sign-in-reset.mjs";
import { createModuleForbiddenStub } from "./stub/module-forbidden.mjs";
import { createSoftDeleteStub } from "./stub/soft-delete.mjs";
import { createImportStub } from "./stub/import.mjs";
import { createLinesStub } from "./stub/lines.mjs";
import { createLoadStub, LD_KEY } from "./stub/load.mjs";
import { createContentLanguagesStub } from "./stub/content-languages.mjs";
import { createPeopleStub } from "./stub/people.mjs";
import { createPermissionService } from "./permission-service/server.mjs";
import { createWebhookReceiver } from "./webhook-receiver/server.mjs";
import { createMailCatcher } from "./mail-catcher/server.mjs";
import { INCOMING_SECRET, INBOUND_BASIC_SECRET } from "./stub/webhooks.mjs";
import { createHistoryStub } from "./stub/history.mjs";
import { createPublicImagesStub } from "./stub/public-images.mjs";
import { createBulkStub } from "./stub/bulk.mjs";
import { createWarningsStub } from "./stub/warnings.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const expectations = JSON.parse(readFileSync(join(here, "selftest-expectations.json"), "utf8"));
const faults = Object.fromEntries(Object.entries(expectations.faults).map(([k, v]) => [k, v === "$shape" ? expectations.shapeTests : v]));
// Faults of a single deployment run against the stub with --single and the fixtures example-single.
const singleFaults = expectations.singleFaults;

const testFiles = ["tenancy", "problem-details", "permissions", "api-conventions", "localization", "audit", "bound-tenant", "imported-entities", "imported-records", "groups", "external-grants", "single-mode", "jobs", "work-queue", "kafka", "secret-settings", "described-responses", "webhooks", "incoming-webhooks", "mail", "inbound-mail", "files", "everyone-role"].map((f) => join(here, "tests", `${f}.test.mjs`));
const suites = /^(tenancy isolation|problem details|permissions|API conventions|JSON field|localization|audit|concurrency|idempotency|bound tenant|imported entities|records over several tables|assignments from groups|external grants|the source|deployment mode|single mode|jobs|work queue|kafka out|kafka in|secret settings|described responses|webhooks|incoming webhooks|mail|inbound mail|inbound mail with a shared secret|files|everyone role|module forbidden|long text|unique values|search)$/;

function runSuite(port, fixtures, permissionPort, receiverPort, catcherPort) {
  return new Promise((resolve) => {
    const env = {
      ...process.env,
      EOLENT_BASE_URL: `http://127.0.0.1:${port}`,
      EOLENT_FIXTURES: join(here, "fixtures", `${fixtures}.json`),
      EOLENT_TOKEN_TENANT_A: "token-a",
      EOLENT_TOKEN_TENANT_B: "token-b",
      EOLENT_TOKEN_TENANT_A_LIMITED: "token-a-limited",
      EOLENT_TOKEN_HOST: "token-host",
      EOLENT_TOKEN_HOST_SWITCH: "token-host-switch",
      EOLENT_TOKEN_EXTERNAL: "token-external",
      EOLENT_TOKEN_NO_TENANT_CLAIM: "token-no-claim",
      EOLENT_TOKEN_OTHER_TENANT_CLAIM: "token-other-claim",
      EOLENT_GROUP_TOKEN_URL: `http://127.0.0.1:${port}/conformance/group-tokens`,
      EOLENT_PERMISSION_SERVICE_URL: `http://127.0.0.1:${permissionPort}`,
      EOLENT_REQUIRE_ALL_PRINCIPALS: "1",
      EOLENT_AUDIT_WAIT_MS: "2500",
      EOLENT_GRANTS_WAIT_MS: "2500",
      EOLENT_JOBS_WAIT_MS: "5000",
      EOLENT_WEBHOOK_RECEIVER_URL: `http://127.0.0.1:${receiverPort}`,
      EOLENT_MAIL_CATCHER_URL: `http://127.0.0.1:${catcherPort}`,
      EOLENT_INCOMING_WEBHOOK_SECRET: INCOMING_SECRET,
      EOLENT_INBOUND_MAIL_BASIC_SECRET: INBOUND_BASIC_SECRET,
      EOLENT_SQL_COMMAND: `"${process.execPath}" "${join(here, "stub", "sql.mjs")}"`,
      EOLENT_KAFKA_COMMAND: `"${process.execPath}" "${join(here, "stub", "kafka-cli.mjs")}"`
    };
    const child = spawn(process.execPath, ["--test", "--test-reporter=tap", ...testFiles], { env });
    let out = "";
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (out += d));
    child.on("close", (code) => resolve({ code, out }));
  });
}

// Each run gets a stub and a permission service of its own, so no state carries over between runs.
async function withStub(options, fn) {
  const permissions = createPermissionService();
  await new Promise((r) => permissions.listen(0, "127.0.0.1", r));
  const permissionPort = permissions.address().port;
  const receiver = createWebhookReceiver();
  await new Promise((r) => receiver.listen(0, "127.0.0.1", r));
  const receiverPort = receiver.address().port;
  const catcher = createMailCatcher();
  await new Promise((r) => catcher.smtp.listen(0, "127.0.0.1", r));
  await new Promise((r) => catcher.http.listen(0, "127.0.0.1", r));
  const catcherPort = catcher.http.address().port;
  const server = createStub({ ...options, permissionServiceUrl: `http://127.0.0.1:${permissionPort}`, webhookAllow: [`127.0.0.1:${receiverPort}`], mailSmtp: { host: "127.0.0.1", port: catcher.smtp.address().port } });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  try {
    return await fn(server.address().port, permissionPort, receiverPort, catcherPort);
  } finally {
    await new Promise((r) => server.close(r));
    await new Promise((r) => permissions.close(r));
    await new Promise((r) => receiver.close(r));
    await new Promise((r) => catcher.smtp.close(r));
    await new Promise((r) => catcher.http.close(r));
  }
}

const failures = [];
const failedTests = (out) => [...out.matchAll(/^\s*not ok \d+ - (.+)$/gm)].map((m) => m[1].trim()).filter((n) => !suites.test(n) && !n.endsWith(".mjs"));
const counts = (out) => Object.fromEntries([...out.matchAll(/^# (tests|pass|fail|skipped) (\d+)$/gm)].map((m) => [m[1], Number(m[2])]));

// 1. The correct stub passes in two deployments: multi with an imported module, and single. The number of skipped
// tests is fixed, so a wiring mistake cannot make tests disappear. Skipped in the first run: the invitation test with a bad role id,
// since those fixtures name no `userInvitation`. In the second: the 19 tests of groups and external grants, the 3 audit tests that need tenant B or a host principal,
// and the host-only check of a multi deployment. Suites skipped whole (imported module, tenancy isolation, single
// mode in a multi deployment) add no tests to any count.
const runs = [
  { name: "multi, imported module", fixtures: "example-shop", options: {}, pass: 185, skipped: 1 },
  { name: "single", fixtures: "example-single", options: { single: true, localRoles: true }, pass: 73, skipped: 24 }
];
let goodNames = new Set();
// The stub's limit of a JSON field is a constant: every fixture file must state the same.
for (const file of readdirSync(join(here, "fixtures")).filter((f) => f.endsWith(".json"))) {
  const { resource } = JSON.parse(readFileSync(join(here, "fixtures", file), "utf8"));
  if (resource?.jsonField && resource.jsonField.maxLength !== JSON_MAX_LENGTH) failures.push(`fixtures ${file}: jsonField.maxLength differs from the stub's ${JSON_MAX_LENGTH}`);
}
for (const run of runs) {
  const r = await withStub(run.options, (port, permissionPort, receiverPort, catcherPort) => runSuite(port, run.fixtures, permissionPort, receiverPort, catcherPort));
  const c = counts(r.out);
  if (r.code !== 0 || c.pass !== run.pass || c.skipped !== run.skipped) {
    failures.push(`the correct stub (${run.name}) should pass ${run.pass} tests with ${run.skipped} skipped, got ${JSON.stringify(c)}:\n${failedTests(r.out).join("\n") || r.out.slice(-1500)}`);
  } else {
    console.log(`ok: the correct stub passes (${run.name}): ${c.pass} tests, ${c.skipped} skipped`);
  }
  for (const m of r.out.matchAll(/^\s*ok \d+ - (.+?)(?: # SKIP.*)?$/gm)) goodNames.add(m[1].trim());
}

// 2. Every title that a fault expects must exist, so renaming a test cannot silently break the self-test.
for (const title of new Set([...Object.values(faults), ...Object.values(singleFaults)].flat())) {
  if (!goodNames.has(title)) failures.push(`the self-test expects a test titled "${title}", which does not exist`);
}

// 3. Each faulty stub fails on exactly the expected tests: the faults of a multi deployment with the fixtures
// example-shop, and those of a single deployment with example-single.
const faultRuns = [
  ...Object.entries(faults).map(([fault, expected]) => ({ fault, expected, options: { fault }, fixtures: "example-shop", label: fault })),
  ...Object.entries(singleFaults).map(([fault, expected]) => ({ fault, expected, options: { fault, single: true, localRoles: true }, fixtures: "example-single", label: `${fault} (single)` }))
];
for (const { expected, options, fixtures, label: fault } of faultRuns) {
  const r = await withStub(options, (port, permissionPort, receiverPort, catcherPort) => runSuite(port, fixtures, permissionPort, receiverPort, catcherPort));
  const failed = failedTests(r.out);
  if (r.code === 0) {
    failures.push(`fault "${fault}" was not detected`);
  } else if (failed.length === 0) {
    failures.push(`fault "${fault}": the suite crashed without a failing test:\n${r.out.slice(-1500)}`);
  } else if (!expected.every((e) => failed.includes(e))) {
    failures.push(`fault "${fault}": expected failures ${JSON.stringify(expected.filter((e) => !failed.includes(e)))} did not happen`);
  } else if (failed.some((f) => !expected.includes(f))) {
    failures.push(`fault "${fault}": unexpected extra failures ${JSON.stringify(failed.filter((f) => !expected.includes(f)))}`);
  } else {
    console.log(`ok: fault "${fault}" is detected (${failed.length} test${failed.length === 1 ? "" : "s"})`);
  }
}

// 4. The category "own records" has a stub of its own (stub/record-access.mjs) and fixtures of its own. The correct stub
// passes it, and each faulty stub fails on exactly the expected tests.
function runRecordAccess(port) {
  return new Promise((resolve) => {
    const env = {
      ...process.env,
      EOLENT_BASE_URL: `http://127.0.0.1:${port}`,
      EOLENT_FIXTURES: join(here, "fixtures", "example-record-access.json"),
      EOLENT_TOKEN_TENANT_A: "token-ra-admin",
      EOLENT_TOKEN_RA_ADMIN: "token-ra-admin",
      EOLENT_TOKEN_RA_MEMBER1: "token-ra-member1",
      EOLENT_TOKEN_RA_MEMBER2: "token-ra-member2",
      EOLENT_TOKEN_RA_OUTSIDER: "token-ra-outsider",
      EOLENT_TOKEN_RA_READER: "token-ra-reader",
      EOLENT_TOKEN_RA_AUDITOR: "token-ra-auditor",
      EOLENT_AUDIT_WAIT_MS: "2500"
    };
    const child = spawn(process.execPath, ["--test", "--test-reporter=tap", join(here, "tests", "record-access.test.mjs")], { env });
    let out = "";
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (out += d));
    child.on("close", (code) => resolve({ code, out }));
  });
}
async function withRecordAccess(fault, fn) {
  const server = createRecordAccessStub({ fault, auditDelayMs: 50 });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  try {
    return await fn(server.address().port);
  } finally {
    await new Promise((r) => server.close(r));
  }
}
const raGood = await withRecordAccess(undefined, runRecordAccess);
const raCounts = counts(raGood.out);
if (raGood.code !== 0 || raCounts.fail !== 0 || raCounts.skipped !== 0) {
  failures.push(`the correct record access stub should pass, got ${JSON.stringify(raCounts)}:\n${raGood.out.slice(-1500)}`);
} else {
  console.log(`ok: the correct record access stub passes: ${raCounts.pass} tests`);
}
const raGoodNames = new Set([...raGood.out.matchAll(/^\s*ok \d+ - (.+)$/gm)].map((m) => m[1].trim()));
for (const [fault, expected] of Object.entries(expectations.recordAccessFaults)) {
  for (const title of expected) if (!raGoodNames.has(title)) failures.push(`the self-test expects a test titled "${title}", which does not exist`);
  const r = await withRecordAccess(fault, runRecordAccess);
  const failed = [...r.out.matchAll(/^\s*not ok \d+ - (.+)$/gm)].map((m) => m[1].trim()).filter((n) => n !== "own records" && !n.endsWith(".mjs"));
  if (r.code === 0) failures.push(`record access fault "${fault}" was not detected`);
  else if (!expected.every((e) => failed.includes(e)) || failed.some((f) => !expected.includes(f))) failures.push(`record access fault "${fault}": expected ${JSON.stringify(expected)}, failed ${JSON.stringify(failed)}`);
  else console.log(`ok: record access fault "${fault}" is detected (${failed.length} test${failed.length === 1 ? "" : "s"})`);
}

// 5. The category "sign-in reset" has a stub of its own (stub/sign-in-reset.mjs) and fixtures of its own, like own
// records. The correct stub passes it, with one test skipped: the case of an agent cannot be expressed over HTTP.
function runSignInReset(port) {
  return new Promise((resolve) => {
    const env = {
      ...process.env,
      EOLENT_BASE_URL: `http://127.0.0.1:${port}`,
      EOLENT_FIXTURES: join(here, "fixtures", "example-sign-in-reset.json"),
      EOLENT_TOKEN_TENANT_A: "token-sr-admin",
      EOLENT_TOKEN_SR_ADMIN: "token-sr-admin",
      EOLENT_TOKEN_SR_DELEGATE: "token-sr-delegate",
      EOLENT_GRANTS_WAIT_MS: "2500"
    };
    const child = spawn(process.execPath, ["--test", "--test-reporter=tap", join(here, "tests", "sign-in-reset.test.mjs")], { env });
    let out = "";
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (out += d));
    child.on("close", (code) => resolve({ code, out }));
  });
}
async function withSignInReset(fault, fn) {
  const server = createSignInResetStub({ fault });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  try {
    return await fn(server.address().port);
  } finally {
    await new Promise((r) => server.close(r));
  }
}
const srGood = await withSignInReset(undefined, runSignInReset);
const srCounts = counts(srGood.out);
if (srGood.code !== 0 || srCounts.fail !== 0 || srCounts.skipped !== 1) {
  failures.push(`the correct sign-in reset stub should pass with one test skipped (the agent case), got ${JSON.stringify(srCounts)}:\n${srGood.out.slice(-1500)}`);
} else {
  console.log(`ok: the correct sign-in reset stub passes: ${srCounts.pass} tests, ${srCounts.skipped} skipped`);
}
const srGoodNames = new Set([...srGood.out.matchAll(/^\s*ok \d+ - (.+?)(?: # SKIP.*)?$/gm)].map((m) => m[1].trim()));
for (const [fault, expected] of Object.entries(expectations.signInResetFaults)) {
  for (const title of expected) if (!srGoodNames.has(title)) failures.push(`the self-test expects a test titled "${title}", which does not exist`);
  const r = await withSignInReset(fault, runSignInReset);
  const failed = failedTests(r.out).filter((n) => n !== "sign-in reset" && n !== "the order of the refusals");
  if (r.code === 0) failures.push(`sign-in reset fault "${fault}" was not detected`);
  else if (!expected.every((e) => failed.includes(e)) || failed.some((f) => !expected.includes(f))) failures.push(`sign-in reset fault "${fault}": expected ${JSON.stringify(expected)}, failed ${JSON.stringify(failed)}`);
  else console.log(`ok: sign-in reset fault "${fault}" is detected (${failed.length} test${failed.length === 1 ? "" : "s"})`);
}

// 6. The category "soft delete" has a stub of its own (stub/soft-delete.mjs) and fixtures of its own. The correct stub
// passes it, and each faulty stub fails on exactly the expected tests.
function runSoftDelete(port) {
  return new Promise((resolve) => {
    const env = {
      ...process.env,
      EOLENT_BASE_URL: `http://127.0.0.1:${port}`,
      EOLENT_FIXTURES: join(here, "fixtures", "example-soft-delete.json"),
      EOLENT_TOKEN_TENANT_A: "token-sd-admin",
      EOLENT_TOKEN_TENANT_B: "token-sd-b",
      EOLENT_TOKEN_SD_RESTORER: "token-sd-restorer",
      EOLENT_TOKEN_SD_PURGER: "token-sd-purger",
      EOLENT_TOKEN_SD_PLAIN: "token-sd-plain",
      EOLENT_TOKEN_SD_AGENT: "token-sd-agent",
      EOLENT_REQUIRE_ALL_PRINCIPALS: "0",
      EOLENT_AUDIT_WAIT_MS: "2500"
    };
    const child = spawn(process.execPath, ["--test", "--test-reporter=tap", join(here, "tests", "soft-delete.test.mjs")], { env });
    let out = "";
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (out += d));
    child.on("close", (code) => resolve({ code, out }));
  });
}
async function withSoftDelete(fault, fn) {
  const server = createSoftDeleteStub({ fault });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  try {
    return await fn(server.address().port);
  } finally {
    await new Promise((r) => server.close(r));
  }
}
const sdGood = await withSoftDelete(undefined, runSoftDelete);
const sdCounts = counts(sdGood.out);
if (sdGood.code !== 0 || sdCounts.fail !== 0 || sdCounts.skipped !== 0) {
  failures.push(`the correct soft delete stub should pass, got ${JSON.stringify(sdCounts)}:\n${sdGood.out.slice(-1500)}`);
} else {
  console.log(`ok: the correct soft delete stub passes: ${sdCounts.pass} tests`);
}
const sdGoodNames = new Set([...sdGood.out.matchAll(/^\s*ok \d+ - (.+?)(?: # SKIP.*)?$/gm)].map((m) => m[1].trim()));
for (const [fault, expected] of Object.entries(expectations.softDeleteFaults)) {
  for (const title of expected) if (!sdGoodNames.has(title)) failures.push(`the self-test expects a test titled "${title}", which does not exist`);
  const r = await withSoftDelete(fault, runSoftDelete);
  const failed = failedTests(r.out).filter((n) => n !== "soft delete");
  if (r.code === 0) failures.push(`soft delete fault "${fault}" was not detected`);
  else if (!expected.every((e) => failed.includes(e)) || failed.some((f) => !expected.includes(f))) failures.push(`soft delete fault "${fault}": expected ${JSON.stringify(expected)}, failed ${JSON.stringify(failed)}`);
  else console.log(`ok: soft delete fault "${fault}" is detected (${failed.length} test${failed.length === 1 ? "" : "s"})`);
}

// 7. The categories "people lookup" and "everyone role" (its part 2) have a stub of their own (stub/people.mjs) and fixtures
// of their own. The correct stub passes both files, with three tests skipped: the agent cases and the invited user cannot
// be expressed over HTTP. Each faulty stub fails on exactly the expected tests.
function runPeople(port) {
  return new Promise((resolve) => {
    const env = {
      ...process.env,
      EOLENT_BASE_URL: `http://127.0.0.1:${port}`,
      EOLENT_FIXTURES: join(here, "fixtures", "example-people.json"),
      EOLENT_TOKEN_TENANT_A: "token-pl-admin",
      EOLENT_TOKEN_TENANT_B: "token-pl-b",
      EOLENT_TOKEN_TENANT_A_LIMITED: "token-pl-member",
      EOLENT_TOKEN_PL_DISABLED: "token-pl-disabled",
      EOLENT_REQUIRE_ALL_PRINCIPALS: "0"
    };
    const child = spawn(process.execPath, ["--test", "--test-reporter=tap", join(here, "tests", "people-lookup.test.mjs"), join(here, "tests", "everyone-role.test.mjs")], { env });
    let out = "";
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (out += d));
    child.on("close", (code) => resolve({ code, out }));
  });
}
async function withPeople(fault, fn) {
  const server = createPeopleStub({ fault });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  try {
    return await fn(server.address().port);
  } finally {
    await new Promise((r) => server.close(r));
  }
}
const plGood = await withPeople(undefined, runPeople);
const plCounts = counts(plGood.out);
if (plGood.code !== 0 || plCounts.fail !== 0 || plCounts.skipped !== 3) {
  failures.push(`the correct people stub should pass with three tests skipped (the agent cases and the invited user), got ${JSON.stringify(plCounts)}:\n${plGood.out.slice(-1500)}`);
} else {
  console.log(`ok: the correct people stub passes: ${plCounts.pass} tests, ${plCounts.skipped} skipped`);
}
const plGoodNames = new Set([...plGood.out.matchAll(/^\s*ok \d+ - (.+?)(?: # SKIP.*)?$/gm)].map((m) => m[1].trim()));
for (const [fault, expected] of Object.entries(expectations.peopleFaults)) {
  for (const title of expected) if (!plGoodNames.has(title)) failures.push(`the self-test expects a test titled "${title}", which does not exist`);
  const r = await withPeople(fault, runPeople);
  const failed = failedTests(r.out).filter((n) => !["people lookup", "everyone role", "everyone role: the permissions", "limits, order and paging"].includes(n));
  if (r.code === 0) failures.push(`people fault "${fault}" was not detected`);
  else if (!expected.every((e) => failed.includes(e)) || failed.some((f) => !expected.includes(f))) failures.push(`people fault "${fault}": expected ${JSON.stringify(expected)}, failed ${JSON.stringify(failed)}`);
  else console.log(`ok: people fault "${fault}" is detected (${failed.length} test${failed.length === 1 ? "" : "s"})`);
}

// 8. The category "import" has a stub of its own (stub/import.mjs) and fixtures of its own.
function runImport(port) {
  return new Promise((resolve) => {
    const env = {
      ...process.env,
      EOLENT_BASE_URL: `http://127.0.0.1:${port}`,
      EOLENT_FIXTURES: join(here, "fixtures", "example-import.json"),
      EOLENT_TOKEN_TENANT_A: "token-im-admin",
      EOLENT_TOKEN_TENANT_B: "token-im-b",
      EOLENT_TOKEN_IM_CREATOR: "token-im-creator",
      EOLENT_TOKEN_IM_IMPORTER: "token-im-importer",
      EOLENT_REQUIRE_ALL_PRINCIPALS: "0",
      EOLENT_AUDIT_WAIT_MS: "2500"
    };
    const child = spawn(process.execPath, ["--test", "--test-reporter=tap", join(here, "tests", "import.test.mjs")], { env });
    let out = "";
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (out += d));
    child.on("close", (code) => resolve({ code, out }));
  });
}
async function withImport(fault, fn) {
  const server = createImportStub({ fault });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  try {
    return await fn(server.address().port);
  } finally {
    await new Promise((r) => server.close(r));
  }
}
const imGood = await withImport(undefined, runImport);
const imCounts = counts(imGood.out);
if (imGood.code !== 0 || imCounts.fail !== 0 || imCounts.skipped !== 0) {
  failures.push(`the correct import stub should pass, got ${JSON.stringify(imCounts)}:\n${imGood.out.slice(-3000)}`);
} else {
  console.log(`ok: the correct import stub passes: ${imCounts.pass} tests`);
}
const imGoodNames = new Set([...imGood.out.matchAll(/^\s*ok \d+ - (.+?)(?: # SKIP.*)?$/gm)].map((m) => m[1].trim()));
for (const [fault, expected] of Object.entries(expectations.importFaults)) {
  for (const title of expected) if (!imGoodNames.has(title)) failures.push(`the self-test expects a test titled "${title}", which does not exist`);
  const r = await withImport(fault, runImport);
  const failed = failedTests(r.out).filter((n) => n !== "import");
  if (r.code === 0) failures.push(`import fault "${fault}" was not detected`);
  else if (!expected.every((e) => failed.includes(e)) || failed.some((f) => !expected.includes(f))) failures.push(`import fault "${fault}": expected ${JSON.stringify(expected)}, failed ${JSON.stringify(failed)}`);
  else console.log(`ok: import fault "${fault}" is detected (${failed.length} test${failed.length === 1 ? "" : "s"})`);
}

// 9. The category "load" has a stub of its own (stub/load.mjs) and fixtures of its own. Against the fault ldNoLoading, a
// deployment without loading, every test fails.
function runLoad(port) {
  return new Promise((resolve) => {
    const env = {
      ...process.env,
      EOLENT_BASE_URL: `http://127.0.0.1:${port}`,
      EOLENT_FIXTURES: join(here, "fixtures", "example-load.json"),
      EOLENT_TOKEN_TENANT_A: "token-a",
      EOLENT_TOKEN_TENANT_B: "token-b",
      EOLENT_LOAD_KEY: LD_KEY,
      EOLENT_REQUIRE_ALL_PRINCIPALS: "0",
      EOLENT_AUDIT_WAIT_MS: "2500"
    };
    const child = spawn(process.execPath, ["--test", "--test-reporter=tap", join(here, "tests", "load.test.mjs")], { env });
    let out = "";
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (out += d));
    child.on("close", (code) => resolve({ code, out }));
  });
}
async function withLoad(fault, fn) {
  const server = createLoadStub({ fault });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  try {
    return await fn(server.address().port);
  } finally {
    await new Promise((r) => server.close(r));
  }
}
const ldGood = await withLoad(undefined, runLoad);
const ldCounts = counts(ldGood.out);
if (ldGood.code !== 0 || ldCounts.fail !== 0 || ldCounts.skipped !== 0) {
  failures.push(`the correct load stub should pass, got ${JSON.stringify(ldCounts)}:\n${ldGood.out.slice(-3000)}`);
} else {
  console.log(`ok: the correct load stub passes: ${ldCounts.pass} tests`);
}
const ldGoodNames = new Set([...ldGood.out.matchAll(/^\s*ok \d+ - (.+?)(?: # SKIP.*)?$/gm)].map((m) => m[1].trim()));
for (const [fault, expected] of Object.entries(expectations.loadFaults)) {
  for (const title of expected) if (!ldGoodNames.has(title)) failures.push(`the self-test expects a test titled "${title}", which does not exist`);
  const r = await withLoad(fault, runLoad);
  const failed = failedTests(r.out).filter((n) => n !== "load");
  if (r.code === 0) failures.push(`load fault "${fault}" was not detected`);
  else if (!expected.every((e) => failed.includes(e)) || failed.some((f) => !expected.includes(f))) failures.push(`load fault "${fault}": expected ${JSON.stringify(expected)}, failed ${JSON.stringify(failed)}`);
  else console.log(`ok: load fault "${fault}" is detected (${failed.length} test${failed.length === 1 ? "" : "s"})`);
}

// 10. The category "lines" has a stub of its own (stub/lines.mjs) and fixtures of its own.
function runLines(port, fixtures = join(here, "fixtures", "example-lines.json")) {
  return new Promise((resolve) => {
    const env = {
      ...process.env,
      EOLENT_BASE_URL: `http://127.0.0.1:${port}`,
      EOLENT_FIXTURES: fixtures,
      EOLENT_TOKEN_TENANT_A: "token-ln-admin",
      EOLENT_TOKEN_TENANT_B: "token-ln-b",
      EOLENT_TOKEN_LN_READER: "token-ln-reader",
      EOLENT_TOKEN_LN_NONE: "token-ln-none",
      EOLENT_TOKEN_LN_OWNER: "token-ln-owner",
      EOLENT_TOKEN_LN_OTHER: "token-ln-other",
      EOLENT_TOKEN_LN_AUDITOR: "token-ln-auditor",
      EOLENT_REQUIRE_ALL_PRINCIPALS: "0",
      EOLENT_AUDIT_WAIT_MS: "2500"
    };
    const child = spawn(process.execPath, ["--test", "--test-reporter=tap", join(here, "tests", "lines.test.mjs")], { env });
    let out = "";
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (out += d));
    child.on("close", (code) => resolve({ code, out }));
  });
}
async function withLines(fault, fn) {
  const server = createLinesStub({ fault });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  try {
    return await fn(server.address().port);
  } finally {
    await new Promise((r) => server.close(r));
  }
}
const lnSuites = ["lines", "lines of own records"];
const lnGood = await withLines(undefined, runLines);
const lnCounts = counts(lnGood.out);
if (lnGood.code !== 0 || lnCounts.fail !== 0 || lnCounts.skipped !== 0) {
  failures.push(`the correct lines stub should pass, got ${JSON.stringify(lnCounts)}:\n${lnGood.out.slice(-3000)}`);
} else {
  console.log(`ok: the correct lines stub passes: ${lnCounts.pass} tests`);
}
// The same stub with the optional parts of the fixtures left out: their tests are skipped and the rest pass.
const lnLeast = JSON.parse(readFileSync(join(here, "fixtures", "example-lines.json"), "utf8"));
for (const part of ["plain", "owned", "uniqueLineProperty"]) delete lnLeast.lines[part];
const lnLeastDir = mkdtempSync(join(tmpdir(), "eolent-selftest-"));
writeFileSync(join(lnLeastDir, "lines.json"), JSON.stringify(lnLeast));
const lnSmall = await withLines(undefined, (port) => runLines(port, join(lnLeastDir, "lines.json")));
rmSync(lnLeastDir, { recursive: true });
const lnSmallCounts = counts(lnSmall.out);
if (lnSmall.code !== 0 || lnSmallCounts.fail !== 0 || lnSmallCounts.skipped !== 2) {
  failures.push(`the lines stub without the optional parts should pass with two tests skipped, got ${JSON.stringify(lnSmallCounts)}:\n${lnSmall.out.slice(-3000)}`);
} else {
  console.log(`ok: the correct lines stub passes without the optional parts: ${lnSmallCounts.pass} tests, ${lnSmallCounts.skipped} skipped`);
}
const lnGoodNames = new Set([...lnGood.out.matchAll(/^\s*ok \d+ - (.+?)(?: # SKIP.*)?$/gm)].map((m) => m[1].trim()));
for (const [fault, expected] of Object.entries(expectations.linesFaults)) {
  for (const title of expected) if (!lnGoodNames.has(title)) failures.push(`the self-test expects a test titled "${title}", which does not exist`);
  const r = await withLines(fault, runLines);
  const failed = failedTests(r.out).filter((n) => !lnSuites.includes(n));
  if (r.code === 0) failures.push(`lines fault "${fault}" was not detected`);
  else if (!expected.every((e) => failed.includes(e)) || failed.some((f) => !expected.includes(f))) failures.push(`lines fault "${fault}": expected ${JSON.stringify(expected)}, failed ${JSON.stringify(failed)}`);
  else console.log(`ok: lines fault "${fault}" is detected (${failed.length} test${failed.length === 1 ? "" : "s"})`);
}

// 11. The category "module forbidden" has a stub of its own (stub/module-forbidden.mjs) and fixtures of its own. The
// correct stub passes it, and each faulty stub fails on exactly the expected tests.
function runModuleForbidden(port) {
  return new Promise((resolve) => {
    const env = {
      ...process.env,
      EOLENT_BASE_URL: `http://127.0.0.1:${port}`,
      EOLENT_FIXTURES: join(here, "fixtures", "example-module-forbidden.json"),
      EOLENT_TOKEN_TENANT_A: "token-mf-holder",
      EOLENT_TOKEN_TENANT_A_LIMITED: "token-mf-plain"
    };
    const child = spawn(process.execPath, ["--test", "--test-reporter=tap", join(here, "tests", "module-forbidden.test.mjs")], { env });
    let out = "";
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (out += d));
    child.on("close", (code) => resolve({ code, out }));
  });
}
async function withModuleForbidden(fault, fn) {
  const server = createModuleForbiddenStub({ fault });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  try {
    return await fn(server.address().port);
  } finally {
    await new Promise((r) => server.close(r));
  }
}
const mfGood = await withModuleForbidden(undefined, runModuleForbidden);
const mfCounts = counts(mfGood.out);
if (mfGood.code !== 0 || mfCounts.fail !== 0 || mfCounts.pass !== 4) {
  failures.push(`the correct module forbidden stub should pass 4 tests, got ${JSON.stringify(mfCounts)}:\n${mfGood.out.slice(-1500)}`);
} else {
  console.log(`ok: the correct module forbidden stub passes: ${mfCounts.pass} tests`);
}
const mfGoodNames = new Set([...mfGood.out.matchAll(/^\s*ok \d+ - (.+?)(?: # SKIP.*)?$/gm)].map((m) => m[1].trim()));
for (const [fault, expected] of Object.entries(expectations.moduleForbiddenFaults)) {
  for (const title of expected) if (!mfGoodNames.has(title)) failures.push(`the self-test expects a test titled "${title}", which does not exist`);
  const r = await withModuleForbidden(fault, runModuleForbidden);
  const failed = failedTests(r.out);
  if (r.code === 0) failures.push(`module forbidden fault "${fault}" was not detected`);
  else if (!expected.every((e) => failed.includes(e)) || failed.some((f) => !expected.includes(f))) failures.push(`module forbidden fault "${fault}": expected ${JSON.stringify(expected)}, failed ${JSON.stringify(failed)}`);
  else console.log(`ok: module forbidden fault "${fault}" is detected (${failed.length} test${failed.length === 1 ? "" : "s"})`);
}

// 12. The category "history" has a stub of its own (stub/history.mjs) and fixtures of its own.
function runHistory(port, fixtures = join(here, "fixtures", "example-history.json")) {
  return new Promise((resolve) => {
    const env = {
      ...process.env,
      EOLENT_BASE_URL: `http://127.0.0.1:${port}`,
      EOLENT_FIXTURES: fixtures,
      EOLENT_TOKEN_TENANT_A: "token-hs-admin",
      EOLENT_TOKEN_TENANT_B: "token-hs-b",
      EOLENT_TOKEN_HS_READER: "token-hs-reader",
      EOLENT_TOKEN_HS_NOHISTORY: "token-hs-nohistory",
      EOLENT_TOKEN_HS_NOREAD: "token-hs-noread",
      EOLENT_TOKEN_HS_NONAMES: "token-hs-nonames",
      EOLENT_TOKEN_HS_NOREFERENCE: "token-hs-noref",
      EOLENT_TOKEN_HS_OWNER: "token-hs-owner",
      EOLENT_TOKEN_HS_OTHER: "token-hs-other",
      EOLENT_REQUIRE_ALL_PRINCIPALS: "0",
      EOLENT_AUDIT_WAIT_MS: "2500"
    };
    const child = spawn(process.execPath, ["--test", "--test-reporter=tap", join(here, "tests", "history.test.mjs")], { env });
    let out = "";
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (out += d));
    child.on("close", (code) => resolve({ code, out }));
  });
}
async function withHistory(fault, fn) {
  const server = createHistoryStub({ fault });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  try {
    return await fn(server.address().port);
  } finally {
    await new Promise((r) => server.close(r));
  }
}
const hsSuites = ["history", "history of own records"];
const hsGood = await withHistory(undefined, runHistory);
const hsCounts = counts(hsGood.out);
if (hsGood.code !== 0 || hsCounts.fail !== 0 || hsCounts.skipped !== 0) {
  failures.push(`the correct history stub should pass, got ${JSON.stringify(hsCounts)}:\n${hsGood.out.slice(-3000)}`);
} else {
  console.log(`ok: the correct history stub passes: ${hsCounts.pass} tests`);
}
// The same stub with the optional parts of the fixtures left out: their tests are skipped and the rest pass.
const hsLeast = JSON.parse(readFileSync(join(here, "fixtures", "example-history.json"), "utf8"));
for (const part of ["reference", "lines", "plain", "owned"]) delete hsLeast.history[part];
for (const principal of ["noNames", "noReference"]) delete hsLeast.history.principals[principal];
const hsLeastDir = mkdtempSync(join(tmpdir(), "eolent-selftest-"));
writeFileSync(join(hsLeastDir, "history.json"), JSON.stringify(hsLeast));
const hsSmall = await withHistory(undefined, (port) => runHistory(port, join(hsLeastDir, "history.json")));
rmSync(hsLeastDir, { recursive: true });
const hsSmallCounts = counts(hsSmall.out);
if (hsSmall.code !== 0 || hsSmallCounts.fail !== 0 || hsSmallCounts.skipped !== 4) {
  failures.push(`the history stub without the optional parts should pass with four tests skipped, got ${JSON.stringify(hsSmallCounts)}:\n${hsSmall.out.slice(-3000)}`);
} else {
  console.log(`ok: the correct history stub passes without the optional parts: ${hsSmallCounts.pass} tests, ${hsSmallCounts.skipped} skipped`);
}
const hsGoodNames = new Set([...hsGood.out.matchAll(/^\s*ok \d+ - (.+?)(?: # SKIP.*)?$/gm)].map((m) => m[1].trim()));
for (const [fault, expected] of Object.entries(expectations.historyFaults)) {
  for (const title of expected) if (!hsGoodNames.has(title)) failures.push(`the self-test expects a test titled "${title}", which does not exist`);
  const r = await withHistory(fault, runHistory);
  const failed = failedTests(r.out).filter((n) => !hsSuites.includes(n));
  if (r.code === 0) failures.push(`history fault "${fault}" was not detected`);
  else if (!expected.every((e) => failed.includes(e)) || failed.some((f) => !expected.includes(f))) failures.push(`history fault "${fault}": expected ${JSON.stringify(expected)}, failed ${JSON.stringify(failed)}`);
  else console.log(`ok: history fault "${fault}" is detected (${failed.length} test${failed.length === 1 ? "" : "s"})`);
}

// 13. The category "content languages" has a stub of its own (stub/content-languages.mjs) and fixtures of its own, as above.
function runContentLanguages(port) {
  return new Promise((resolve) => {
    const env = {
      ...process.env,
      EOLENT_BASE_URL: `http://127.0.0.1:${port}`,
      EOLENT_FIXTURES: join(here, "fixtures", "example-content-languages.json"),
      EOLENT_TOKEN_TENANT_A: "token-cl-a",
      EOLENT_TOKEN_TENANT_B: "token-cl-b",
      EOLENT_REQUIRE_ALL_PRINCIPALS: "0",
      EOLENT_AUDIT_WAIT_MS: "2500"
    };
    const child = spawn(process.execPath, ["--test", "--test-reporter=tap", join(here, "tests", "content-languages.test.mjs")], { env });
    let out = "";
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (out += d));
    child.on("close", (code) => resolve({ code, out }));
  });
}
async function withContentLanguages(fault, fn) {
  const server = createContentLanguagesStub({ fault });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  try {
    return await fn(server.address().port);
  } finally {
    server.closeAllConnections();
    await new Promise((r) => server.close(r));
  }
}
const goodContentLanguages = await withContentLanguages(undefined, runContentLanguages);
const countsContentLanguages = counts(goodContentLanguages.out);
if (goodContentLanguages.code !== 0 || countsContentLanguages.fail !== 0 || countsContentLanguages.skipped !== 0) {
  failures.push(`the correct content languages stub should pass, got ${JSON.stringify(countsContentLanguages)}:\n${goodContentLanguages.out.slice(-1500)}`);
} else {
  console.log(`ok: the correct content languages stub passes: ${countsContentLanguages.pass} tests`);
}
const namesContentLanguages = new Set([...goodContentLanguages.out.matchAll(/^\s*ok \d+ - (.+?)(?: # SKIP.*)?$/gm)].map((m) => m[1].trim()));
for (const [fault, expected] of Object.entries(expectations.contentLanguagesFaults)) {
  for (const title of expected) if (!namesContentLanguages.has(title)) failures.push(`the self-test expects a test titled "${title}", which does not exist`);
  const r = await withContentLanguages(fault, runContentLanguages);
  const failed = failedTests(r.out).filter((n) => n !== "content languages");
  if (r.code === 0) failures.push(`content languages fault "${fault}" was not detected`);
  else if (!expected.every((e) => failed.includes(e)) || failed.some((f) => !expected.includes(f))) failures.push(`content languages fault "${fault}": expected ${JSON.stringify(expected)}, failed ${JSON.stringify(failed)}`);
  else console.log(`ok: content languages fault "${fault}" is detected (${failed.length} test${failed.length === 1 ? "" : "s"})`);
}

// 14. The category "public images" has a stub of its own (stub/public-images.mjs) and fixtures of its own, as above.
function runPublicImages(port) {
  return new Promise((resolve) => {
    const env = {
      ...process.env,
      EOLENT_BASE_URL: `http://127.0.0.1:${port}`,
      EOLENT_FIXTURES: join(here, "fixtures", "example-public-images.json"),
      EOLENT_TOKEN_TENANT_A: "token-pi-admin",
      EOLENT_TOKEN_TENANT_B: "token-pi-b",
      EOLENT_TOKEN_PI_NOPUBLISH: "token-pi-nopublish",
      EOLENT_REQUIRE_ALL_PRINCIPALS: "0",
      EOLENT_AUDIT_WAIT_MS: "2500"
    };
    const child = spawn(process.execPath, ["--test", "--test-reporter=tap", join(here, "tests", "public-images.test.mjs")], { env });
    let out = "";
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (out += d));
    child.on("close", (code) => resolve({ code, out }));
  });
}
async function withPublicImages(fault, fn) {
  const server = createPublicImagesStub({ fault });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  try {
    return await fn(server.address().port);
  } finally {
    server.closeAllConnections();
    await new Promise((r) => server.close(r));
  }
}
const goodPublicImages = await withPublicImages(undefined, runPublicImages);
const countsPublicImages = counts(goodPublicImages.out);
if (goodPublicImages.code !== 0 || countsPublicImages.fail !== 0 || countsPublicImages.skipped !== 0) {
  failures.push(`the correct public images stub should pass, got ${JSON.stringify(countsPublicImages)}:\n${goodPublicImages.out.slice(-1500)}`);
} else {
  console.log(`ok: the correct public images stub passes: ${countsPublicImages.pass} tests`);
}
const namesPublicImages = new Set([...goodPublicImages.out.matchAll(/^\s*ok \d+ - (.+?)(?: # SKIP.*)?$/gm)].map((m) => m[1].trim()));
for (const [fault, expected] of Object.entries(expectations.publicImagesFaults)) {
  for (const title of expected) if (!namesPublicImages.has(title)) failures.push(`the self-test expects a test titled "${title}", which does not exist`);
  const r = await withPublicImages(fault, runPublicImages);
  const failed = failedTests(r.out).filter((n) => n !== "public images");
  if (r.code === 0) failures.push(`public images fault "${fault}" was not detected`);
  else if (!expected.every((e) => failed.includes(e)) || failed.some((f) => !expected.includes(f))) failures.push(`public images fault "${fault}": expected ${JSON.stringify(expected)}, failed ${JSON.stringify(failed)}`);
  else console.log(`ok: public images fault "${fault}" is detected (${failed.length} test${failed.length === 1 ? "" : "s"})`);
}

// 15. The category "many rows" has a stub of its own (stub/bulk.mjs) and fixtures of its own.
function runBulk(port, fixtures = join(here, "fixtures", "example-bulk.json")) {
  return new Promise((resolve) => {
    const env = {
      ...process.env,
      EOLENT_BASE_URL: `http://127.0.0.1:${port}`,
      EOLENT_FIXTURES: fixtures,
      EOLENT_TOKEN_TENANT_A: "token-bk-admin",
      EOLENT_TOKEN_TENANT_B: "token-bk-b",
      EOLENT_TOKEN_BK_NOMANY: "token-bk-nomany",
      EOLENT_TOKEN_BK_NOSINGLE: "token-bk-nosingle",
      EOLENT_TOKEN_BK_NORESTORE: "token-bk-norestore",
      EOLENT_TOKEN_BK_OWNER: "token-bk-owner",
      EOLENT_TOKEN_BK_OTHER: "token-bk-other",
      EOLENT_TOKEN_BK_AUDITOR: "token-bk-auditor",
      EOLENT_REQUIRE_ALL_PRINCIPALS: "0",
      EOLENT_AUDIT_WAIT_MS: "2500"
    };
    const child = spawn(process.execPath, ["--test", "--test-reporter=tap", join(here, "tests", "bulk.test.mjs")], { env });
    let out = "";
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (out += d));
    child.on("close", (code) => resolve({ code, out }));
  });
}
async function withBulk(fault, fn) {
  const server = createBulkStub({ fault });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  try {
    return await fn(server.address().port);
  } finally {
    await new Promise((r) => server.close(r));
  }
}
const bkSuites = ["many rows"];
const bkGood = await withBulk(undefined, runBulk);
const bkCounts = counts(bkGood.out);
if (bkGood.code !== 0 || bkCounts.fail !== 0 || bkCounts.skipped !== 0) {
  failures.push(`the correct bulk stub should pass, got ${JSON.stringify(bkCounts)}:\n${bkGood.out.slice(-3000)}`);
} else {
  console.log(`ok: the correct bulk stub passes: ${bkCounts.pass} tests`);
}
// The same stub with the optional parts of the fixtures left out: their tests are skipped and the rest pass.
const bkLeast = JSON.parse(readFileSync(join(here, "fixtures", "example-bulk.json"), "utf8"));
for (const part of ["plain", "owned"]) delete bkLeast.bulk[part];
const bkLeastDir = mkdtempSync(join(tmpdir(), "eolent-selftest-"));
writeFileSync(join(bkLeastDir, "bulk.json"), JSON.stringify(bkLeast));
const bkSmall = await withBulk(undefined, (port) => runBulk(port, join(bkLeastDir, "bulk.json")));
rmSync(bkLeastDir, { recursive: true });
const bkSmallCounts = counts(bkSmall.out);
if (bkSmall.code !== 0 || bkSmallCounts.fail !== 0 || bkSmallCounts.skipped !== 2) {
  failures.push(`the bulk stub without the optional parts should pass with two tests skipped, got ${JSON.stringify(bkSmallCounts)}:\n${bkSmall.out.slice(-3000)}`);
} else {
  console.log(`ok: the correct bulk stub passes without the optional parts: ${bkSmallCounts.pass} tests, ${bkSmallCounts.skipped} skipped`);
}
const bkGoodNames = new Set([...bkGood.out.matchAll(/^\s*ok \d+ - (.+?)(?: # SKIP.*)?$/gm)].map((m) => m[1].trim()));
for (const [fault, expected] of Object.entries(expectations.bulkFaults)) {
  for (const title of expected) if (!bkGoodNames.has(title)) failures.push(`the self-test expects a test titled "${title}", which does not exist`);
  const r = await withBulk(fault, runBulk);
  const failed = failedTests(r.out).filter((n) => !bkSuites.includes(n));
  if (r.code === 0) failures.push(`bulk fault "${fault}" was not detected`);
  else if (!expected.every((e) => failed.includes(e)) || failed.some((f) => !expected.includes(f))) failures.push(`bulk fault "${fault}": expected ${JSON.stringify(expected)}, failed ${JSON.stringify(failed)}`);
  else console.log(`ok: bulk fault "${fault}" is detected (${failed.length} test${failed.length === 1 ? "" : "s"})`);
}

// 16. The category "warnings" has a stub of its own (stub/warnings.mjs) and fixtures of its own.
function runWarnings(port, fixtures = join(here, "fixtures", "example-warnings.json")) {
  return new Promise((resolve) => {
    const env = {
      ...process.env,
      EOLENT_BASE_URL: `http://127.0.0.1:${port}`,
      EOLENT_FIXTURES: fixtures,
      EOLENT_TOKEN_TENANT_A: "token-wr-admin",
      EOLENT_TOKEN_TENANT_B: "token-wr-b",
      EOLENT_TOKEN_WR_NOCONFIRM: "token-wr-noconfirm",
      EOLENT_REQUIRE_ALL_PRINCIPALS: "0",
      EOLENT_AUDIT_WAIT_MS: "2500"
    };
    const child = spawn(process.execPath, ["--test", "--test-reporter=tap", join(here, "tests", "warnings.test.mjs")], { env });
    let out = "";
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (out += d));
    child.on("close", (code) => resolve({ code, out }));
  });
}
async function withWarnings(fault, fn) {
  const server = createWarningsStub({ fault });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  try {
    return await fn(server.address().port);
  } finally {
    await new Promise((r) => server.close(r));
  }
}
const wrSuites = ["warnings"];
const wrGood = await withWarnings(undefined, runWarnings);
const wrCounts = counts(wrGood.out);
if (wrGood.code !== 0 || wrCounts.fail !== 0 || wrCounts.skipped !== 0) {
  failures.push(`the correct warnings stub should pass, got ${JSON.stringify(wrCounts)}:\n${wrGood.out.slice(-3000)}`);
} else {
  console.log(`ok: the correct warnings stub passes: ${wrCounts.pass} tests`);
}
// The same stub with the optional parts of the fixtures left out: their tests are skipped and the rest pass.
const wrLeast = JSON.parse(readFileSync(join(here, "fixtures", "example-warnings.json"), "utf8"));
for (const part of ["import", "deleteMany"]) delete wrLeast.warnings[part];
const wrLeastDir = mkdtempSync(join(tmpdir(), "eolent-selftest-"));
writeFileSync(join(wrLeastDir, "warnings.json"), JSON.stringify(wrLeast));
const wrSmall = await withWarnings(undefined, (port) => runWarnings(port, join(wrLeastDir, "warnings.json")));
rmSync(wrLeastDir, { recursive: true });
const wrSmallCounts = counts(wrSmall.out);
if (wrSmall.code !== 0 || wrSmallCounts.fail !== 0 || wrSmallCounts.skipped !== 2) {
  failures.push(`the warnings stub without the optional parts should pass with two tests skipped, got ${JSON.stringify(wrSmallCounts)}:\n${wrSmall.out.slice(-3000)}`);
} else {
  console.log(`ok: the correct warnings stub passes without the optional parts: ${wrSmallCounts.pass} tests, ${wrSmallCounts.skipped} skipped`);
}
const wrGoodNames = new Set([...wrGood.out.matchAll(/^\s*ok \d+ - (.+?)(?: # SKIP.*)?$/gm)].map((m) => m[1].trim()));
for (const [fault, expected] of Object.entries(expectations.warningFaults)) {
  for (const title of expected) if (!wrGoodNames.has(title)) failures.push(`the self-test expects a test titled "${title}", which does not exist`);
  const r = await withWarnings(fault, runWarnings);
  const failed = failedTests(r.out).filter((n) => !wrSuites.includes(n));
  if (r.code === 0) failures.push(`warnings fault "${fault}" was not detected`);
  else if (!expected.every((e) => failed.includes(e)) || failed.some((f) => !expected.includes(f))) failures.push(`warnings fault "${fault}": expected ${JSON.stringify(expected)}, failed ${JSON.stringify(failed)}`);
  else console.log(`ok: warnings fault "${fault}" is detected (${failed.length} test${failed.length === 1 ? "" : "s"})`);
}

if (failures.length) {
  console.error(`Self-test failed:\n- ${failures.join("\n- ")}`);
  process.exit(1);
}
console.log("Self-test passed.");
