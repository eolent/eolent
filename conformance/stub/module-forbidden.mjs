// A stub of a deployment with one operation that a module's own rule can refuse with 403 and a module code
// (spec/error-format.md section 2, the module-code 403 row; spec/permissions.md sections 1 and 2 for the order), used only
// to prove the runner's category "module forbidden".
//
//   node conformance/stub/module-forbidden.mjs [--port 8084] [--fault <name>]
//
// The operation is POST /api/v1/rules/actions/approve and needs Rules.Approve. A body whose approver is "self" breaks the
// module's rule. Two principals: a holder of the permission and one who holds nothing.
//
// Faults (each breaks one rule; selftest-expectations.json says which tests must fail):
//   mfStatus422, mfPlatformCode, mfRuleBeforePermission, mfAlwaysRefuse, mfNoProblemBody

import { createServer } from "node:http";
import { randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";

export const MF_TOKENS = { "token-mf-holder": { permissions: ["Rules.Approve"] }, "token-mf-plain": { permissions: [] } };
export const MF_CODE = "Rules.Approver.Own";

export function createModuleForbiddenStub({ fault } = {}) {
  return createServer((req, res) => {
    const url = new URL(req.url, "http://stub");
    const traceId = randomBytes(16).toString("hex");
    const problem = (status, code, title) => {
      res.writeHead(status, { "content-type": "application/problem+json", "cache-control": "no-store", ...(status === 401 ? { "www-authenticate": "Bearer" } : {}) });
      res.end(JSON.stringify({ type: `urn:eolent:error:${code}`, title, status, code, traceId }));
    };
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      const token = /^Bearer (.+)$/.exec(req.headers.authorization ?? "")?.[1];
      const caller = MF_TOKENS[token];
      if (!caller) return problem(401, "Eolent.Unauthenticated", "Authentication required");
      if (url.pathname !== "/api/v1/rules/actions/approve" || req.method !== "POST") return problem(404, "Eolent.NotFound", "Not found");
      let body = {};
      try {
        body = chunks.length > 0 ? JSON.parse(Buffer.concat(chunks).toString("utf8")) : {};
      } catch {
        return problem(400, "Eolent.Validation", "The request is not valid");
      }
      const holds = caller.permissions.includes("Rules.Approve");
      const breaksRule = body?.approver === "self" || fault === "mfAlwaysRefuse";
      const refuse = () => {
        if (fault === "mfNoProblemBody") {
          res.writeHead(403, { "content-type": "text/plain" });
          return res.end("refused");
        }
        if (fault === "mfStatus422") return problem(422, MF_CODE, "The approver is the caller");
        if (fault === "mfPlatformCode") return problem(403, "Eolent.Forbidden", "Forbidden");
        return problem(403, MF_CODE, "The approver is the caller");
      };
      // The platform checks come first; the module's rule is evaluated only for a caller who passed them.
      if (fault === "mfRuleBeforePermission" && breaksRule) return refuse();
      if (!holds) return problem(403, "Eolent.Forbidden", "Forbidden");
      if (breaksRule) return refuse();
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ approved: true }));
    });
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const arg = (name) => args[args.indexOf(name) + 1];
  const port = Number(args.includes("--port") ? arg("--port") : 8084);
  const server = createModuleForbiddenStub({ fault: args.includes("--fault") ? arg("--fault") : undefined });
  server.listen(port, "127.0.0.1", () => console.log(`module forbidden stub on http://127.0.0.1:${port}`));
}
