// A mail catcher for the "mail" category of the conformance suite (spec/mail.md). The deployment under test sends its
// e-mail to the SMTP port, and the suite reads what arrived over HTTP. It accepts every message, offers no STARTTLS
// and checks nothing, so a deployment under test sets `Mail.Smtp.Security` to `none` for it (a development host only).
// It keeps everything in memory and has no authentication: never expose it outside a test network.
//
//   node conformance/mail-catcher/server.mjs [--smtp-port 8025] [--http-port 8097] [--host 127.0.0.1]
//
//   GET /received   200 {"items": [{"from": "<envelope sender>", "to": ["<envelope recipient>", ...], "raw": "<message>"}]}, oldest first

import { createServer as createTcpServer } from "node:net";
import { createServer as createHttpServer } from "node:http";
import { fileURLToPath } from "node:url";

export function createMailCatcher() {
  const received = [];

  const smtp = createTcpServer((socket) => {
    socket.setEncoding("utf8");
    let buffer = "";
    let message = { from: undefined, to: [] };
    let data; // the text of a message while DATA is open
    const reply = (line) => socket.write(`${line}\r\n`);
    reply("220 mail-catcher ready");
    socket.on("error", () => {});
    socket.on("data", (chunk) => {
      buffer += chunk;
      for (;;) {
        if (data !== undefined) {
          // The terminator may arrive split over several chunks: look for it in everything read since DATA.
          data += buffer;
          buffer = "";
          const empty = data.startsWith(".\r\n");
          const end = empty ? 0 : data.indexOf("\r\n.\r\n");
          if (end === -1) return;
          const text = empty ? "" : data.slice(0, end + 2);
          buffer = empty ? data.slice(3) : data.slice(end + 5);
          const raw = text.replace(/^\.\./gm, ".");
          received.push({ from: message.from, to: message.to, raw });
          data = undefined;
          message = { from: undefined, to: [] };
          reply("250 queued");
          continue;
        }
        const eol = buffer.indexOf("\r\n");
        if (eol === -1) return;
        const line = buffer.slice(0, eol);
        buffer = buffer.slice(eol + 2);
        const verb = line.slice(0, 4).toUpperCase();
        if (verb === "EHLO" || verb === "HELO") reply("250 mail-catcher");
        else if (verb === "MAIL") {
          message.from = /<([^>]*)>/.exec(line)?.[1];
          reply("250 ok");
        } else if (verb === "RCPT") {
          message.to.push(/<([^>]*)>/.exec(line)?.[1]);
          reply("250 ok");
        } else if (verb === "DATA") {
          data = "";
          reply("354 end with <CRLF>.<CRLF>");
        } else if (verb === "RSET") {
          message = { from: undefined, to: [] };
          reply("250 ok");
        } else if (verb === "QUIT") {
          reply("221 bye");
          socket.end();
          return;
        } else if (verb === "STAR") reply("502 STARTTLS is not offered");
        else reply("250 ok");
      }
    });
  });

  const http = createHttpServer((req, res) => {
    if (req.method === "GET" && new URL(req.url, "http://catcher").pathname === "/received") {
      res.writeHead(200, { "content-type": "application/json" });
      return res.end(JSON.stringify({ items: received }));
    }
    res.writeHead(req.url === "/" ? 200 : 404);
    res.end();
  });

  return { smtp, http };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const arg = (name) => {
    const i = process.argv.indexOf(name);
    return i === -1 ? undefined : process.argv[i + 1];
  };
  const host = arg("--host") ?? "127.0.0.1";
  const { smtp, http } = createMailCatcher();
  smtp.listen(Number(arg("--smtp-port") ?? 8025), host, () => console.log(`mail catcher: SMTP on ${host}:${smtp.address().port}`));
  http.listen(Number(arg("--http-port") ?? 8097), host, () => console.log(`mail catcher: HTTP on http://${host}:${http.address().port}`));
}
