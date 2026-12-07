// A small permission service for the "external grants" category of the conformance suite (spec/permissions.md,
// section 2, grants from an external source). The deployment under test is configured to ask it, and the suite
// changes its answers through the control operations, so that it can check that a permission taken away at the
// source stops passing within 60 seconds and that a source that cannot answer gives 503. It is a test fixture: it
// has no authentication and keeps everything in memory, so never expose it outside a test network.
//
//   node conformance/permission-service/server.mjs [--port 8099] [--host 127.0.0.1] [--allow subject:resource:verb]...
//
// It listens on the loopback interface unless --host names another (for a deployment under test that runs on another
// machine or in a container): anybody who reaches it can change what is granted.
//
// The question, asked by the deployment:
//   GET /check?subject=<sub>&resource=<resource>&verb=<verb>[&tenant=<id>][&issuer=<iss>]
//     200 {"allowed": true|false}; 503 while the service is told to fail. The JSON Pointer of the answer is /allowed.
//     The tenant and the issuer are accepted and not used: a subject is allowed or not in every tenant.
//
// The control operations, used by the suite (EOLENT_PERMISSION_SERVICE_URL):
//   POST /control/allow    {"subject", "resource", "verb"}   allow it
//   POST /control/deny     {"subject", "resource", "verb"}   take it away
//   POST /control/failing  {"failing": true|false}            answer every question with 503, or stop doing so
// Each answers 204. --allow gives permanent answers at start, for the principals of the other categories when
// the whole suite runs against a deployment that takes its grants from this service.

import { createServer } from "node:http";
import { fileURLToPath } from "node:url";

const key = (subject, resource, verb) => `${subject}\u0000${resource}\u0000${verb}`;

export function createPermissionService({ allow = [] } = {}) {
  const allowed = new Set(allow.map((a) => key(a.subject, a.resource, a.verb)));
  let failing = false;

  return createServer((req, res) => {
    const url = new URL(req.url, "http://permission-service");
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      const send = (status, body) => {
        res.writeHead(status, body === undefined ? {} : { "content-type": "application/json" });
        res.end(body === undefined ? undefined : JSON.stringify(body));
      };
      if (req.method === "GET" && url.pathname === "/check") {
        if (failing) return send(503, { error: "failing on purpose" });
        const [subject, resource, verb] = ["subject", "resource", "verb"].map((n) => url.searchParams.get(n));
        if (!subject || !resource || !verb) return send(400, { error: "subject, resource and verb are required" });
        return send(200, { allowed: allowed.has(key(subject, resource, verb)) });
      }
      if (req.method !== "POST" || !url.pathname.startsWith("/control/")) return send(404, { error: "not found" });
      let body;
      try {
        body = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
      } catch {
        return send(400, { error: "not JSON" });
      }
      switch (url.pathname) {
        case "/control/allow":
        case "/control/deny": {
          const { subject, resource, verb } = body;
          if (![subject, resource, verb].every((v) => typeof v === "string" && v)) return send(400, { error: "subject, resource and verb are required" });
          if (url.pathname === "/control/allow") allowed.add(key(subject, resource, verb));
          else allowed.delete(key(subject, resource, verb));
          return send(204);
        }
        case "/control/failing":
          if (typeof body.failing !== "boolean") return send(400, { error: "failing must be a boolean" });
          failing = body.failing;
          return send(204);
        default:
          return send(404, { error: "not found" });
      }
    });
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const at = args.indexOf("--port");
  const port = at === -1 ? 8099 : Number(args[at + 1]);
  const hostAt = args.indexOf("--host");
  const host = hostAt === -1 ? "127.0.0.1" : args[hostAt + 1];
  const allow = [];
  args.forEach((a, i) => {
    if (a !== "--allow") return;
    const [subject, resource, verb] = (args[i + 1] ?? "").split(":");
    if (!subject || !resource || !verb) throw new Error(`--allow needs subject:resource:verb, got "${args[i + 1]}"`);
    allow.push({ subject, resource, verb });
  });
  createPermissionService({ allow }).listen(port, host, () => console.log(`permission service listening on http://${host}:${port}`));
}
