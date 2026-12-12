// The mail module of the stub (spec/mail.md): one test-only endpoint, POST /conformance/mail (the path of the stub's own fixtures, fixtures/example.json), that queues a message the
// way a module would inside its unit of work, or abandons the unit of work, and delivers by SMTP to the suite's mail
// catcher. The stub delivers at once; a real deployment delivers after the commit.
//
// Faults (selected with --fault, like the faults of server.mjs):
//   mailDuplicateSent, mailSentOnRollback, mailHeaderInjection, mailKeyAcrossTenants, mailNoMessageId

import { connect } from "node:net";
import { createHash } from "node:crypto";

export const MAIL_FROM = "noreply@example.test";
const address = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$/;

// A minimal SMTP client: one message to the catcher, no TLS.
function smtpSend({ host, port }, from, to, raw) {
  return new Promise((resolve, reject) => {
    const socket = connect({ host, port });
    socket.setEncoding("utf8");
    const script = [`EHLO stub`, `MAIL FROM:<${from}>`, ...to.map((t) => `RCPT TO:<${t}>`), "DATA"];
    let buffer = "";
    let step = -1; // -1 greeting, then one reply per scripted line, then the body, then QUIT
    const next = () => {
      step++;
      if (step < script.length) socket.write(`${script[step]}\r\n`);
      else if (step === script.length) socket.write(`${raw.replace(/\r?\n/g, "\r\n").replace(/^\./gm, "..")}\r\n.\r\n`);
      else if (step === script.length + 1) socket.write("QUIT\r\n");
      else {
        socket.end();
        resolve();
      }
    };
    socket.on("data", (chunk) => {
      buffer += chunk;
      let eol;
      while ((eol = buffer.indexOf("\r\n")) !== -1) {
        const line = buffer.slice(0, eol);
        buffer = buffer.slice(eol + 2);
        if (/^[45]/.test(line)) {
          socket.destroy();
          return reject(new Error(`SMTP ${line}`));
        }
        if (line[3] === "-") continue;
        next();
      }
    });
    socket.on("error", reject);
    // A relay that closes before the dialogue ends must not leave the request waiting.
    socket.on("close", () => reject(new Error("SMTP connection closed")));
  });
}

export function createMail({ fault, smtp }) {
  const claimed = new Set();
  return {
    async handle({ tenant, body, json, validation }) {
      const errors = [];
      const to = body?.to;
      if (!Array.isArray(to) || to.length < 1 || to.length > 50 || !to.every((a) => typeof a === "string" && address.test(a))) errors.push({ code: "Eolent.Validation.Invalid", pointer: "/to" });
      if (typeof body?.subject !== "string" || body.subject === "" || (fault !== "mailHeaderInjection" && /[\r\n]/.test(body.subject))) errors.push({ code: "Eolent.Validation.Invalid", pointer: "/subject" });
      if (typeof body?.text !== "string" || body.text === "") errors.push({ code: "Eolent.Validation.Required", pointer: "/text" });
      if (typeof body?.key !== "string" || !/^[\x21-\x7e]{1,255}$/.test(body.key)) errors.push({ code: "Eolent.Validation.Invalid", pointer: "/key" });
      if (errors.length) return validation(errors);
      if (body.rollback === true && fault !== "mailSentOnRollback") return json(202, { queued: false });
      const claim = `${fault === "mailKeyAcrossTenants" ? "" : tenant}|${body.key}`;
      if (claimed.has(claim) && fault !== "mailDuplicateSent") return json(202, { queued: false });
      claimed.add(claim);
      const id = createHash("sha256").update(claim).digest("hex").slice(0, 32);
      const raw = [
        `From: ${MAIL_FROM}`, `To: ${body.to.join(", ")}`, `Subject: ${body.subject}`, `Date: ${new Date().toUTCString()}`,
        ...(fault === "mailNoMessageId" ? [] : [`Message-Id: <${id}@example.test>`]),
        "MIME-Version: 1.0", "Content-Type: text/plain; charset=utf-8", "", body.text
      ].join("\r\n");
      await smtpSend(smtp, MAIL_FROM, body.to, raw);
      return json(202, { queued: true });
    }
  };
}
