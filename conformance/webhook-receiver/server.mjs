// A webhook receiver for the "webhooks" category of the conformance suite (spec/events.md, section 9). The deployment
// under test delivers to it, and the suite reads what arrived. It is a test fixture: it has no authentication and
// keeps everything in memory, so never expose it outside a test network.
//
//   node conformance/webhook-receiver/server.mjs [--port 8098] [--host 127.0.0.1]
//
// It listens on the loopback interface unless --host names another (for a deployment under test that runs on another
// machine or in a container). The deployment must exempt the receiver's address from its check of private addresses
// (spec/events.md, section 9, a test deployment only).
//
//   POST /hooks/<name>        stores the request (headers and raw body) and answers 204
//   GET  /received/<name>     200 {"items": [{"headers": {...}, "body": "<raw body>"}]}, oldest first

import { createServer } from "node:http";
import { fileURLToPath } from "node:url";

export function createWebhookReceiver() {
  const received = new Map(); // name -> [{ headers, body }]

  return createServer((req, res) => {
    const url = new URL(req.url, "http://receiver");
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      const hook = /^\/hooks\/([A-Za-z0-9._-]+)$/.exec(url.pathname);
      if (hook && req.method === "POST") {
        if (!received.has(hook[1])) received.set(hook[1], []);
        received.get(hook[1]).push({ headers: req.headers, body: Buffer.concat(chunks).toString("utf8") });
        res.writeHead(204);
        return res.end();
      }
      const read = /^\/received\/([A-Za-z0-9._-]+)$/.exec(url.pathname);
      if (read && req.method === "GET") {
        res.writeHead(200, { "content-type": "application/json" });
        return res.end(JSON.stringify({ items: received.get(read[1]) ?? [] }));
      }
      res.writeHead(url.pathname === "/" ? 200 : 404);
      res.end();
    });
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const arg = (name) => {
    const i = process.argv.indexOf(name);
    return i === -1 ? undefined : process.argv[i + 1];
  };
  const port = Number(arg("--port") ?? 8098);
  const host = arg("--host") ?? "127.0.0.1";
  createWebhookReceiver().listen(port, host, () => console.log(`webhook receiver listening on http://${host}:${port}`));
}
