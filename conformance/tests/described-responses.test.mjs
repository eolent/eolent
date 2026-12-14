// Category: described responses (spec/api-conventions.md, section 4). Runs when the deployment claims the capability
// "describedResponses". A property is `required` in the description only when the server always writes the key, so an
// answer is valid against the description of its operation: no required property is absent and none has a type the
// description does not allow. The fixtures name the reads to check.

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { loadConfig, needs } from "../lib/config.mjs";
import { request } from "../lib/http.mjs";
import { operationSchema, validate } from "../lib/described.mjs";

const cfg = loadConfig();
const reads = cfg.fixtures.describedResponses?.reads ?? [];

describe("described responses", { skip: needs(cfg, "cap:describedResponses") }, () => {
  test("the description is served at /openapi/v1.json", async () => {
    const res = await request(cfg, { path: "/openapi/v1.json" });
    assert.equal(res.status, 200, `GET /openapi/v1.json: ${res.status}`);
    assert.ok(res.json?.paths, "the description has no paths");
  });

  for (const read of reads) {
    test(`the answer to GET ${read.path} follows its description`, { skip: needs(cfg, read.principal) }, async () => {
      const description = (await request(cfg, { path: "/openapi/v1.json" })).json;
      const found = operationSchema(description, read.path.split("?")[0]);
      assert.ok(found, `the description has no 200 JSON answer for GET ${read.path}`);
      const res = await request(cfg, { path: read.path, principal: read.principal });
      assert.equal(res.status, 200, `GET ${read.path}: ${res.status} ${res.text.slice(0, 200)}`);
      const problems = validate(description, found.schema, res.json);
      assert.deepEqual(problems, [], `GET ${read.path} differs from its description (${found.template}):\n${problems.join("\n")}`);
    });
  }

  test("a secret setting has no value property in its answer", { skip: needs(cfg, "cap:secretSettings") }, async () => {
    const path = `/api/v1/settings/${encodeURIComponent(cfg.fixtures.secretSettings.name)}`;
    const res = await request(cfg, { path, principal: "tenantA" });
    assert.equal(res.status, 200);
    assert.equal(typeof res.json, "object", `the answer is not a JSON object: ${res.text.slice(0, 200)}`);
    assert.ok(!("value" in res.json), "a secret setting's answer has a value key, even null");
  });
});
