// Reads the run configuration from the environment and the fixtures file.
//
//   EOLENT_BASE_URL   base URL of the deployment under test, for example http://localhost:8080 (required)
//   EOLENT_FIXTURES   path to a fixtures file (conformance/fixtures.schema.json), default conformance/fixtures/example.json
//   EOLENT_REQUIRE_ALL_PRINCIPALS   set to 1 to fail, instead of skipping tests, when an optional principal or its token is missing (optional)
//   EOLENT_AUDIT_WAIT_MS   how long the audit tests wait for an entry to appear, default 60000 (optional)
//   EOLENT_REQUEST_TIMEOUT_MS   timeout of each request in milliseconds, default 10000 (optional)
//   EOLENT_GRANTS_WAIT_MS   how long the groups and external grants tests wait for a change of what a principal holds,
//                     default 65000: the 60 seconds that the permission contract allows, and a margin (optional)
//   EOLENT_JOBS_WAIT_MS   how long the jobs tests wait for a run to end, default 60000 (optional)
//   EOLENT_WEBHOOK_RECEIVER_URL   the suite's webhook receiver as the deployment reaches it (category "webhooks")
//   EOLENT_MAIL_CATCHER_URL   the suite's mail catcher's HTTP address as the suite reaches it (category "mail")
//   EOLENT_GROUP_TOKEN_URL   the deployment's endpoint that issues tokens with a groups claim (category "groups")
//   EOLENT_PERMISSION_SERVICE_URL   the permission service of conformance/permission-service that the deployment asks
//                     (category "external grants", the tests that change the source)
//   tokens            read from the environment variables that the fixtures name in tokenEnv
//   the command named in importedModule.directUpdate.commandEnv and importedRecords.commandEnv, which runs one SQL statement
//   against the database (optional)

import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));

// The optional principals of each tenancy mode. A single deployment has no tenant B and no host principals
// (spec/tenancy.md, section 2a), and instead two principals that only it can have.
const optionalByMode = {
  multi: new Set(["host", "hostSwitch", "tenantALimited"]),
  single: new Set(["noTenantClaim", "otherTenantClaim", "tenantALimited"])
};
const onlyIn = { tenantB: "multi", host: "multi", hostSwitch: "multi", noTenantClaim: "single", otherTenantClaim: "single" };

export function loadConfig(env = process.env) {
  const baseUrl = env.EOLENT_BASE_URL;
  if (!baseUrl) throw new Error("EOLENT_BASE_URL is not set");
  const path = resolve(env.EOLENT_FIXTURES ?? resolve(here, "../fixtures/example.json"));
  const fixtures = JSON.parse(readFileSync(path, "utf8"));
  if (env.EOLENT_REQUIRE_HOST === "1" && env.EOLENT_REQUIRE_ALL_PRINCIPALS !== "1") console.warn("EOLENT_REQUIRE_HOST is renamed EOLENT_REQUIRE_ALL_PRINCIPALS; treating it as set.");
  const strict = env.EOLENT_REQUIRE_ALL_PRINCIPALS === "1" || env.EOLENT_REQUIRE_HOST === "1";
  const tenancy = fixtures.deployment?.tenancy ?? "multi";
  if (tenancy !== "single" && tenancy !== "multi") throw new Error(`deployment.tenancy must be "single" or "multi", not ${JSON.stringify(tenancy)}`);
  const optionalPrincipals = optionalByMode[tenancy];
  for (const key of Object.keys(fixtures.principals ?? {})) {
    if (onlyIn[key] && onlyIn[key] !== tenancy) throw new Error(`principal "${key}" belongs to a ${onlyIn[key]} deployment, and this one is ${tenancy}`);
  }
  if (tenancy === "multi" && (!fixtures.principals?.tenantB || !fixtures.tenants?.b)) throw new Error("a multi deployment needs tenant b and the tenantB principal");
  if (tenancy === "single") {
    if (fixtures.tenants?.b) throw new Error("a single deployment has one tenant: the fixtures cannot have tenants.b");
    if (fixtures.groups?.host) throw new Error("a single deployment has no host principals, so the fixtures cannot have groups.host");
  }
  const tokens = {};
  for (const [key, p] of Object.entries(fixtures.principals ?? {})) {
    const token = env[p.tokenEnv];
    if (token) tokens[key] = token;
    else if (!optionalPrincipals.has(key) || strict) throw new Error(`principal "${key}": environment variable ${p.tokenEnv} is not set`);
    // An optional principal without a token is left out, and the tests that need it are skipped.
  }
  if (strict) {
    for (const key of optionalPrincipals) {
      if (!fixtures.principals?.[key]) throw new Error(`EOLENT_REQUIRE_ALL_PRINCIPALS is set but the fixtures have no "${key}" principal`);
    }
  }
  const timeoutMs = Number(env.EOLENT_REQUEST_TIMEOUT_MS ?? 10000);
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) throw new Error("EOLENT_REQUEST_TIMEOUT_MS must be a positive number");
  const auditWaitMs = Number(env.EOLENT_AUDIT_WAIT_MS ?? 60000);
  if (!Number.isFinite(auditWaitMs) || auditWaitMs <= 0) throw new Error("EOLENT_AUDIT_WAIT_MS must be a positive number");
  const grantsWaitMs = Number(env.EOLENT_GRANTS_WAIT_MS ?? 65000);
  if (!Number.isFinite(grantsWaitMs) || grantsWaitMs <= 0) throw new Error("EOLENT_GRANTS_WAIT_MS must be a positive number");
  const jobsWaitMs = Number(env.EOLENT_JOBS_WAIT_MS ?? 60000);
  if (!Number.isFinite(jobsWaitMs) || jobsWaitMs <= 0) throw new Error("EOLENT_JOBS_WAIT_MS must be a positive number");
  const deployment = { capabilities: [], hostOnlyPaths: [], ...(fixtures.deployment ?? {}), tenancy };
  const claims = (name) => deployment.capabilities.includes(name);
  // The two optional categories need settings beyond the tokens. A deployment that claims one must describe it in the
  // fixtures; a missing setting skips the tests that need it, or fails the run under EOLENT_REQUIRE_ALL_PRINCIPALS.
  const groupTokenUrl = env.EOLENT_GROUP_TOKEN_URL?.replace(/\/+$/, "");
  const permissionServiceUrl = env.EOLENT_PERMISSION_SERVICE_URL?.replace(/\/+$/, "");
  const source = fixtures.externalGrants?.source;
  const externalToken = source ? env[source.tokenEnv] : undefined;
  if (claims("groups")) {
    if (!fixtures.groups) throw new Error('the deployment claims "groups" but the fixtures have no "groups" section');
    if (!groupTokenUrl && strict) throw new Error('the deployment claims "groups" but EOLENT_GROUP_TOKEN_URL is not set');
  }
  const webhookReceiverUrl = env.EOLENT_WEBHOOK_RECEIVER_URL?.replace(/\/+$/, "");
  if (claims("webhooks")) {
    if (!fixtures.webhooks) throw new Error('the deployment claims "webhooks" but the fixtures have no "webhooks" section');
    if (!webhookReceiverUrl) throw new Error('the deployment claims "webhooks" but EOLENT_WEBHOOK_RECEIVER_URL is not set');
  }
  const mailCatcherUrl = env.EOLENT_MAIL_CATCHER_URL?.replace(/\/+$/, "");
  if (claims("mail")) {
    if (!fixtures.mail) throw new Error('the deployment claims "mail" but the fixtures have no "mail" section');
    if (!mailCatcherUrl) throw new Error('the deployment claims "mail" but EOLENT_MAIL_CATCHER_URL is not set');
  }
  if (claims("mailRich") && !claims("mail")) throw new Error('the deployment claims "mailRich" but not "mail": it uses the same test-only operation');
  if (claims("files") && !fixtures.files) throw new Error('the deployment claims "files" but the fixtures have no "files" section');
  if (claims("recordAccess")) {
    if (!fixtures.recordAccess) throw new Error('the deployment claims "recordAccess" but the fixtures have no "recordAccess" section');
    // The principals of this category are named recordAccess.principals; their tokens are kept as ra.<name>.
    for (const [key, p] of Object.entries(fixtures.recordAccess.principals ?? {})) {
      const token = env[p.tokenEnv];
      if (!token) throw new Error(`recordAccess principal "${key}": environment variable ${p.tokenEnv} is not set`);
      tokens[`ra.${key}`] = token;
    }
  }
  if (claims("moduleForbidden")) {
    const mf = fixtures.moduleForbidden;
    if (!mf) throw new Error('the deployment claims "moduleForbidden" but the fixtures have no "moduleForbidden" section');
    if (mf.holder === mf.plain) throw new Error('moduleForbidden: "holder" and "plain" name the same principal');
    for (const key of [mf.holder, mf.plain]) if (!fixtures.principals?.[key]) throw new Error(`moduleForbidden names the principal "${key}", which "principals" does not have`);
  }
  if (claims("signInReset")) {
    if (!fixtures.signInReset) throw new Error('the deployment claims "signInReset" but the fixtures have no "signInReset" section');
    // The principals of this category are named signInReset.principals; their tokens are kept as sr.<name>.
    for (const [key, p] of Object.entries(fixtures.signInReset.principals ?? {})) {
      const token = env[p.tokenEnv];
      if (!token) throw new Error(`signInReset principal "${key}": environment variable ${p.tokenEnv} is not set`);
      tokens[`sr.${key}`] = token;
    }
  }
  if (claims("import")) {
    if (!fixtures.import) throw new Error('the deployment claims "import" but the fixtures have no "import" section');
    // The principals of this category are named import.principals; their tokens are kept as im.<name>.
    for (const [key, p] of Object.entries(fixtures.import.principals ?? {})) {
      const token = env[p.tokenEnv];
      if (!token) throw new Error(`import principal "${key}": environment variable ${p.tokenEnv} is not set`);
      tokens[`im.${key}`] = token;
    }
  }
  const loadKey = fixtures.load ? env[fixtures.load.keyEnv] : undefined;
  if (claims("load")) {
    if (!fixtures.load) throw new Error('the deployment claims "load" but the fixtures have no "load" section');
    if (!loadKey) throw new Error(`load: environment variable ${fixtures.load.keyEnv} is not set`);
  }
  if (claims("contentLanguages") && !fixtures.contentLanguages) throw new Error('the deployment claims "contentLanguages" but the fixtures have no "contentLanguages" section');
  if (claims("lines")) {
    if (!fixtures.lines) throw new Error('the deployment claims "lines" but the fixtures have no "lines" section');
    // The principals of this category are named lines.principals and lines.owned.principals; their tokens are kept as ln.<name>.
    const twice = Object.keys(fixtures.lines.owned?.principals ?? {}).find((key) => key in fixtures.lines.principals);
    if (twice) throw new Error(`lines: the principal "${twice}" is named in lines.principals and in lines.owned.principals; give one another name`);
    for (const [key, p] of Object.entries({ ...fixtures.lines.principals, ...fixtures.lines.owned?.principals })) {
      const token = env[p.tokenEnv];
      if (!token) throw new Error(`lines principal "${key}": environment variable ${p.tokenEnv} is not set`);
      tokens[`ln.${key}`] = token;
    }
  }
  if (claims("bulk")) {
    if (!fixtures.bulk) throw new Error('the deployment claims "bulk" but the fixtures have no "bulk" section');
    // The principals of this category are named bulk.principals and bulk.owned.principals; their tokens are kept as bk.<name>.
    for (const [key, p] of Object.entries({ ...fixtures.bulk.principals, ...fixtures.bulk.owned?.principals })) {
      const token = env[p.tokenEnv];
      if (!token) throw new Error(`bulk principal "${key}": environment variable ${p.tokenEnv} is not set`);
      tokens[`bk.${key}`] = token;
    }
  }
  if (claims("warnings")) {
    if (!fixtures.warnings) throw new Error('the deployment claims "warnings" but the fixtures have no "warnings" section');
    // The principals of this category are named warnings.principals; their tokens are kept as wr.<name>.
    for (const [key, p] of Object.entries(fixtures.warnings.principals ?? {})) {
      const token = env[p.tokenEnv];
      if (!token) throw new Error(`warnings principal "${key}": environment variable ${p.tokenEnv} is not set`);
      tokens[`wr.${key}`] = token;
    }
  }
  if (claims("history")) {
    if (!fixtures.history) throw new Error('the deployment claims "history" but the fixtures have no "history" section');
    // The principals of this category are named history.principals and history.owned.principals; their tokens are kept as hs.<name>.
    for (const [key, p] of Object.entries({ ...fixtures.history.principals, ...fixtures.history.owned?.principals })) {
      const token = env[p.tokenEnv];
      if (!token) throw new Error(`history principal "${key}": environment variable ${p.tokenEnv} is not set`);
      tokens[`hs.${key}`] = token;
    }
  }
  if (claims("publicImages")) {
    if (!fixtures.publicImages) throw new Error('the deployment claims "publicImages" but the fixtures have no "publicImages" section');
    // The principals of this category are named publicImages.principals; their tokens are kept as pi.<name>.
    for (const [key, p] of Object.entries(fixtures.publicImages.principals ?? {})) {
      const token = env[p.tokenEnv];
      if (!token) throw new Error(`publicImages principal "${key}": environment variable ${p.tokenEnv} is not set`);
      tokens[`pi.${key}`] = token;
    }
  }
  if (claims("softDelete")) {
    if (!fixtures.softDelete) throw new Error('the deployment claims "softDelete" but the fixtures have no "softDelete" section');
    // The principals of this category are named softDelete.principals; their tokens are kept as sd.<name>.
    for (const [key, p] of Object.entries(fixtures.softDelete.principals ?? {})) {
      const token = env[p.tokenEnv];
      if (!token) throw new Error(`softDelete principal "${key}": environment variable ${p.tokenEnv} is not set`);
      tokens[`sd.${key}`] = token;
    }
    // The optional agent of the category: its token is kept as sd.agent.
    if (fixtures.softDelete.agent) {
      const token = env[fixtures.softDelete.agent.tokenEnv];
      if (!token) throw new Error(`softDelete agent: environment variable ${fixtures.softDelete.agent.tokenEnv} is not set`);
      tokens["sd.agent"] = token;
    }
  }
  if (claims("everyoneRole")) {
    if (!fixtures.everyoneRole?.userId) throw new Error('the deployment claims "everyoneRole" but the fixtures have no "everyoneRole.userId"');
    if (claims("externalGrants")) throw new Error('the deployment claims "everyoneRole" and "externalGrants": a deployment that takes its grants from an external source has no roles to create or assign, so it cannot run this category');
  }
  if (claims("peopleLookup")) {
    // The one optional principal of this category: a user of tenant A who is disabled and whose token still verifies. Its
    // token is kept as pl.disabledMember. Without it the tests of a disabled caller are skipped, or, with
    // EOLENT_REQUIRE_ALL_PRINCIPALS, the run fails: a skipped test must not look like a pass.
    for (const [key, p] of Object.entries(fixtures.peopleLookup?.principals ?? {})) {
      const token = env[p.tokenEnv];
      if (!token) {
        if (strict) throw new Error(`peopleLookup principal "${key}": environment variable ${p.tokenEnv} is not set`);
        continue; // the tests that need it are skipped
      }
      tokens[`pl.${key}`] = token;
    }
    if (strict && !fixtures.peopleLookup?.principals?.disabledMember) throw new Error('EOLENT_REQUIRE_ALL_PRINCIPALS is set but the fixtures have no "peopleLookup.principals.disabledMember"');
  }
  const incomingWebhookSecret = fixtures.incomingWebhooks ? env[fixtures.incomingWebhooks.secretEnv] : undefined;
  if (claims("incomingWebhooks")) {
    if (!fixtures.incomingWebhooks) throw new Error('the deployment claims "incomingWebhooks" but the fixtures have no "incomingWebhooks" section');
    if (!incomingWebhookSecret) throw new Error(`incomingWebhooks: environment variable ${fixtures.incomingWebhooks.secretEnv} is not set`);
  }
  if (claims("inboundMail")) {
    if (!claims("incomingWebhooks")) throw new Error('the deployment claims "inboundMail" but not "incomingWebhooks": it uses the same secret');
    if (!fixtures.inboundMail) throw new Error('the deployment claims "inboundMail" but the fixtures have no "inboundMail" section');
  }
  const inboundMailBasicSecret = fixtures.inboundMail?.basicSecretEnv ? env[fixtures.inboundMail.basicSecretEnv] : undefined;
  if (claims("inboundMailBasic")) {
    if (!claims("inboundMail")) throw new Error('the deployment claims "inboundMailBasic" but not "inboundMail"');
    if (!fixtures.inboundMail.basicPath || !inboundMailBasicSecret) throw new Error("inboundMailBasic: the fixtures need inboundMail.basicPath and basicSecretEnv, and that environment variable must be set");
  }
  if (claims("secretSettings") && !fixtures.secretSettings) throw new Error('the deployment claims "secretSettings" but the fixtures have no "secretSettings" section');
  if (claims("describedResponses") && !fixtures.describedResponses) throw new Error('the deployment claims "describedResponses" but the fixtures have no "describedResponses" section');
  if (claims("jobs") && !fixtures.jobs) throw new Error('the deployment claims "jobs" but the fixtures have no "jobs" section');
  if (claims("workQueue") && !claims("jobs")) throw new Error('the deployment claims "workQueue", which needs "jobs", but does not claim "jobs"');
  if ((claims("kafkaOut") || claims("kafkaIn")) && !fixtures.kafka) throw new Error('the deployment claims Kafka but the fixtures have no "kafka" section');
  const kafkaCommand = fixtures.kafka ? env[fixtures.kafka.commandEnv] : undefined;
  if (fixtures.kafka && !kafkaCommand && (claims("kafkaOut") || claims("kafkaIn"))) throw new Error(`kafka: environment variable ${fixtures.kafka.commandEnv} is not set`);
  if (claims("workQueue") && !fixtures.workQueue) throw new Error('the deployment claims "workQueue" but the fixtures have no "workQueue" section');
  if (claims("externalGrants")) {
    if (!fixtures.externalGrants) throw new Error('the deployment claims "externalGrants" but the fixtures have no "externalGrants" section');
    if (source && strict && !permissionServiceUrl) throw new Error("the fixtures name an external grant source but EOLENT_PERMISSION_SERVICE_URL is not set");
    if (source && strict && !externalToken) throw new Error(`externalGrants.source: environment variable ${source.tokenEnv} is not set`);
  }
  // The command that writes to the database directly (importedModule.directUpdate). Without it the test that needs it
  // is skipped, or, with EOLENT_REQUIRE_ALL_PRINCIPALS, the run fails: a skipped test must not look like a pass.
  const direct = fixtures.importedModule?.directUpdate;
  const sqlCommand = direct ? env[direct.commandEnv] : undefined;
  if (direct && !sqlCommand && strict) throw new Error(`importedModule.directUpdate: environment variable ${direct.commandEnv} is not set`);
  // Records over several tables (importedRecords) are changed by the other application through the same kind of command.
  if (claims("importedRecords") && !fixtures.importedRecords) throw new Error('the deployment claims "importedRecords" but the fixtures have no "importedRecords" section');
  const recordsSqlCommand = fixtures.importedRecords ? env[fixtures.importedRecords.commandEnv] : undefined;
  if (claims("importedRecords") && !recordsSqlCommand && strict) throw new Error(`importedRecords: environment variable ${fixtures.importedRecords.commandEnv} is not set`);
  return { recordsSqlCommand, baseUrl: baseUrl.replace(/\/+$/, ""), fixtures, tokens, timeoutMs, auditWaitMs, grantsWaitMs, jobsWaitMs, webhookReceiverUrl, mailCatcherUrl, incomingWebhookSecret, inboundMailBasicSecret, deployment, sqlCommand, kafkaCommand, groupTokenUrl, permissionServiceUrl, externalToken, loadKey };
}

// Why a test is skipped, or false when it can run.
export function needs(cfg, ...names) {
  const missing = names.filter((n) => (n.startsWith("cap:") ? !cfg.deployment.capabilities.includes(n.slice(4)) : !cfg.tokens[n]));
  return missing.length ? `not available in this run: ${missing.join(", ")}` : false;
}

// Why a test that needs a second tenant or a host principal is skipped in a single deployment, or false.
export function multiOnly(cfg) {
  return cfg.deployment.tenancy === "single" && "a single deployment has one tenant and no host principals; the single-mode category covers it";
}

// The path the host tests call: tenant-scoped and needs no permission (spec/conformance/README.md says why).
export const accessPath = "/api/v1/me/access";
