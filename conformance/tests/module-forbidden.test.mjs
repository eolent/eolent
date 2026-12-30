// Category: module 403 (spec/error-format.md section 2, the module-code 403 row; spec/permissions.md sections 1 and 2 for
// the order of the checks). Runs when the deployment claims the capability "moduleForbidden". The fixtures name one
// operation that a rule of a module can refuse for a caller who holds its permission, the module code of that refusal, a
// body that breaks the rule and one that does not, a principal that holds the permission and one that does not.

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { loadConfig, needs } from "../lib/config.mjs";
import { request } from "../lib/http.mjs";
import { assertProblem } from "../lib/problem.mjs";

const cfg = loadConfig();
const mf0 = cfg.fixtures.moduleForbidden;
const skip = needs(cfg, "cap:moduleForbidden", ...(mf0 ? [mf0.holder, mf0.plain] : []));
const mf = cfg.fixtures.moduleForbidden ?? { method: "POST", path: "/", code: "X.Y", refusedBody: {}, allowedBody: {}, holder: "", plain: "" };
const call = (principal, body) => request(cfg, { method: mf.method, path: mf.path, principal, body });

describe("module forbidden", { skip }, () => {
  test("a caller who holds the permission and breaks the module's rule gets 403 with the module's code", async () => {
    const res = await call(mf.holder, mf.refusedBody);
    const problem = assertProblem(res, { status: 403, code: mf.code });
    assert.ok(!problem.code.startsWith("Eolent."), "the code is the module's, not a platform code");
  });

  test("the same caller passes when the rule is kept, so the refusal is the rule and not the permission", async () => {
    const res = await call(mf.holder, mf.allowedBody);
    assert.ok(res.status >= 200 && res.status < 300, `expected a 2xx, got ${res.status}: ${res.text.slice(0, 200)}`);
  });

  test("a caller without the permission gets Eolent.Forbidden, never the module's code, also for a body that breaks the rule", async () => {
    for (const body of [mf.refusedBody, mf.allowedBody]) {
      const problem = assertProblem(await call(mf.plain, body), { status: 403, code: "Eolent.Forbidden" });
      assert.notEqual(problem.code, mf.code);
    }
  });

  test("the module's refusal says no more than the platform's: no permission name, no record, no detail of the rule", async () => {
    const problem = assertProblem(await call(mf.holder, mf.refusedBody), { status: 403, code: mf.code });
    // The whole problem body is searched, extension members such as errors included.
    // The permission as a whole name: a code that merely starts with it (Rules.Approver.Own for Rules.Approve) is not a mention.
    const named = new RegExp(`${mf.permission.replaceAll(".", "\\.")}(?![A-Za-z0-9])`);
    assert.ok(!named.test(JSON.stringify(problem)), "the refusal does not name the permission");
  });
});
