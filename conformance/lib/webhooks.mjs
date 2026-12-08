// Standard Webhooks signatures (https://www.standardwebhooks.com/), as spec/events.md sections 9 and 10 use them:
// HMAC-SHA256 over "<webhook-id>.<webhook-timestamp>.<body>" with the bytes of a "whsec_<base64>" secret, sent as
// "v1,<base64>" in webhook-signature (several, separated by spaces, during a rotation).

import { createHmac, timingSafeEqual } from "node:crypto";

const keyOf = (secret) => Buffer.from(secret.replace(/^whsec_/, ""), "base64");

export function sign(secret, id, timestamp, body) {
  return `v1,${createHmac("sha256", keyOf(secret)).update(`${id}.${timestamp}.${body}`).digest("base64")}`;
}

// True when one of the signatures in the header verifies with the secret.
export function verify(secret, headers, body) {
  const id = headers["webhook-id"];
  const ts = headers["webhook-timestamp"];
  const header = headers["webhook-signature"];
  if (!id || !ts || !header) return false;
  const expected = Buffer.from(sign(secret, id, ts, body));
  return header.split(" ").some((s) => {
    const got = Buffer.from(s);
    return got.length === expected.length && timingSafeEqual(got, expected);
  });
}

// The headers of a signed request, as a sender builds them.
export function signedHeaders(secret, id, body, timestamp = Math.floor(Date.now() / 1000)) {
  return { "webhook-id": id, "webhook-timestamp": String(timestamp), "webhook-signature": sign(secret, id, timestamp, body) };
}
