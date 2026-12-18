// The webhooks module of the stub (spec/events.md, sections 9 and 10): subscriptions and signed deliveries of the
// stub's events, and one incoming-webhook endpoint, /hooks/conformance/<segment>, whose registration "alpha" is bound
// to tenant A. A valid incoming notification {"type": ..., "data": {"marker": "..."}} creates a widget named after
// the marker in the registration's tenant.
//
// Faults (selected with --fault, like the faults of server.mjs):
//   webhooksCrossTenant, webhooksHostGetsTenantEvents, webhooksBadSignature, webhooksNewIdOnResend,
//   webhooksPrivateAllowed, webhooksSecretReadable, incomingNoVerify, incomingExpiredAccepted, incomingNoIdempotency,
//   incomingTenantFromBody, inboundMailShapeUnchecked, inboundMailAttachmentRefused, inboundBasicNoVerify, inboundBasicWrongUser

import { randomUUID, randomBytes, timingSafeEqual } from "node:crypto";
import { isIP } from "node:net";
import { sign, verify } from "../lib/webhooks.mjs";

export const WEBHOOKS_TENANT_PERMISSIONS = ["Webhooks.Subscriptions.Manage"];
export const WEBHOOKS_HOST_PERMISSIONS = ["Webhooks.HostSubscriptions.Manage"];
// The incoming endpoint's secret: a test value that only the stub and the self-test use.
export const INCOMING_SECRET = `whsec_${Buffer.from("conformance-stub-incoming-secret-0001").toString("base64")}`;
const TOLERANCE_S = 300;
const BODY_LIMIT = 256 * 1024;

export function webhooksRoute(path) {
  const m = /^\/api\/v1\/(host-)?webhook-(subscriptions|deliveries)(?:\/([^/]+)(?:\/actions\/(rotate-secret|resend))?)?$/.exec(path);
  if (!m) return undefined;
  // Each action belongs to one resource: rotate-secret to a subscription, resend to a delivery. Any other pairing is an
  // unknown path, so the request ends as not found.
  const actionOf = { subscriptions: "rotate-secret", deliveries: "resend" };
  if (m[4] !== undefined && m[4] !== actionOf[m[2]]) return undefined;
  return { host: m[1] !== undefined, kind: m[2], id: m[3], action: m[4] };
}
export function webhooksAllowed(route) {
  if (route.action) return ["POST"];
  if (route.kind === "deliveries") return ["GET"];
  return route.id === undefined ? ["GET", "POST"] : ["GET", "DELETE"];
}
export function webhooksPermission(route) {
  return route.host ? "Webhooks.HostSubscriptions.Manage" : "Webhooks.Subscriptions.Manage";
}
export function incomingRoute(path) {
  return /^\/hooks\/conformance\/([a-z0-9-]+)$/.exec(path)?.[1];
}

export const INBOUND_BASIC_SECRET = "conformance-stub-inbound-mail-basic-secret-0001";

// The neutral inbound message (spec/mail.md, section 7): an error text, or undefined when it is valid.
function inboundMailError(d) {
  const address = (a) => typeof a?.address === "string" && /^[^\s@]+@[^\s@]+$/.test(a.address);
  if (!d || typeof d !== "object") return "no message";
  if (typeof d.messageId !== "string" || !d.messageId) return "messageId";
  if (!address(d.from)) return "from";
  if (!Array.isArray(d.to) || d.to.length < 1 || !d.to.every(address)) return "to";
  if (typeof d.subject !== "string") return "subject";
  if (typeof d.receivedAt !== "string" || Number.isNaN(Date.parse(d.receivedAt))) return "receivedAt";
  if (!Array.isArray(d.attachments)) return "attachments";
  for (const a of d.attachments) if (typeof a?.name !== "string" || typeof a.contentType !== "string" || !Number.isInteger(a.size) || a.size < 0) return "attachment";
  return undefined;
}
const basicOk = (header, secret, { acceptAnyUser = false } = {}) => {
  const m = /^Basic (.+)$/.exec(header ?? "");
  if (!m) return false;
  const decoded = Buffer.from(m[1], "base64").toString("utf8");
  const password = decoded.slice(decoded.indexOf(":") + 1);
  const want = Buffer.from(`conformance:${secret}`);
  const got = Buffer.from(acceptAnyUser ? `conformance:${password}` : decoded);
  // Pad both values to the longer length, so that the comparison always does the same work.
  const size = Math.max(got.length, want.length);
  const pad = (b) => Buffer.concat([b, Buffer.alloc(size - b.length)]);
  return timingSafeEqual(pad(got), pad(want)) && got.length === want.length;
};

// Private, loopback, link-local and unspecified addresses (IPv4, IPv6 and IPv4-mapped IPv6).
function isPrivate(host) {
  const h = host.replace(/^\[|\]$/g, "").toLowerCase();
  if (h === "localhost") return true;
  const v4 = isIP(h) === 4 ? h : /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(h)?.[1];
  if (v4) {
    const [a, b] = v4.split(".").map(Number);
    return a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127);
  }
  if (isIP(h) === 6) return h === "::" || h === "::1" || /^f[cd]/.test(h) || /^fe[89ab]/.test(h);
  return false;
}

export function createWebhooks({ fault, allowAddresses = [], createWidget }) {
  const subs = []; // { id, owner (tenant id or null), url, eventTypes, secret, secretSetAt, active }
  const deliveries = []; // { id, subscriptionId, owner, event, webhookId, status, attempts }
  const claimed = new Map(); // incoming: "<segment>|<tenant>|<event id>" -> response
  const registrations = { alpha: "6b1f0f7e-3b0e-4b8c-8f6f-1a2d6f7c9e10", mail: "6b1f0f7e-3b0e-4b8c-8f6f-1a2d6f7c9e10", "mail-basic": "6b1f0f7e-3b0e-4b8c-8f6f-1a2d6f7c9e10" };

  const exempt = (url) => allowAddresses.includes(url.host);
  const subOut = (s, withSecret = false) => ({
    id: s.id, url: s.url, eventTypes: s.eventTypes, active: s.active, secretSetAt: s.secretSetAt, ...(withSecret || fault === "webhooksSecretReadable" ? { secret: s.secret } : {})
  });
  const deliveryOut = (d) => ({ id: d.id, subscriptionId: d.subscriptionId, eventId: d.event.id, type: d.event.type, status: d.status, attempts: d.attempts });
  const matches = (s, type) => s.eventTypes.some((t) => t === type || (t.endsWith(".*") && type.startsWith(t.slice(0, -1))));

  async function send(d, { newId = false } = {}) {
    const s = subs.find((x) => x.id === d.subscriptionId);
    if (!s) return;
    const body = JSON.stringify(d.event);
    const id = newId ? randomUUID() : d.webhookId;
    const ts = Math.floor(Date.now() / 1000);
    const key = fault === "webhooksBadSignature" ? `whsec_${randomBytes(24).toString("base64")}` : s.secret;
    d.attempts++;
    try {
      const url = new URL(s.url);
      if (isPrivate(url.hostname) && !exempt(url) && fault !== "webhooksPrivateAllowed") throw new Error("private address");
      const res = await fetch(s.url, {
        method: "POST", redirect: "manual", signal: AbortSignal.timeout(5000),
        headers: { "content-type": "application/cloudevents+json", "webhook-id": id, "webhook-timestamp": String(ts), "webhook-signature": sign(key, id, ts, body) }, body
      });
      d.status = res.status >= 200 && res.status < 300 ? "succeeded" : "failed";
    } catch {
      d.status = "failed";
    }
  }

  return {
    // Called with every event the stub publishes.
    publish(event) {
      for (const s of subs) {
        if (!s.active || !matches(s, event.type)) continue;
        const tenantSub = s.owner !== null;
        const delivers = tenantSub
          ? event.tenantid === s.owner || fault === "webhooksCrossTenant"
          : event.tenantid === undefined || fault === "webhooksHostGetsTenantEvents";
        if (!delivers) continue;
        const d = { id: randomUUID(), subscriptionId: s.id, owner: s.owner, event, webhookId: event.id, status: "pending", attempts: 0 };
        deliveries.push(d);
        setTimeout(() => send(d), 0);
      }
    },

    // The operations; owner is the tenant id, or null on the host operations.
    handle({ route, req, owner, body, json, problem, validation }) {
      const mine = (x) => x.owner === owner;
      if (route.kind === "deliveries") {
        if (route.action === "resend") {
          const d = deliveries.find((x) => x.id === route.id && mine(x));
          if (!d) return problem(404, "Eolent.NotFound", "Not found");
          setTimeout(() => send(d, { newId: fault === "webhooksNewIdOnResend" }), 0);
          return json(202, deliveryOut(d));
        }
        const subscriptionId = new URL(req.url, "http://stub").searchParams.get("filter[subscriptionId]");
        return json(200, { items: deliveries.filter((d) => mine(d) && (!subscriptionId || d.subscriptionId === subscriptionId)).map(deliveryOut), nextCursor: null });
      }
      if (route.id === undefined) {
        if (req.method === "GET") return json(200, { items: subs.filter(mine).map((s) => subOut(s)), nextCursor: null });
        let url;
        try {
          url = new URL(body?.url);
        } catch {
          return validation([{ code: "Eolent.Validation.Invalid", pointer: "/url", detail: "An absolute URL." }]);
        }
        if ((isPrivate(url.hostname) && !exempt(url) && fault !== "webhooksPrivateAllowed") || !/^https?:$/.test(url.protocol)) {
          return validation([{ code: "Eolent.Validation.Invalid", pointer: "/url", detail: "The address is not allowed." }]);
        }
        if (!Array.isArray(body?.eventTypes) || body.eventTypes.length === 0) return validation([{ code: "Eolent.Validation.Required", pointer: "/eventTypes", detail: "Required." }]);
        const s = { id: randomUUID(), owner, url: url.href, eventTypes: body.eventTypes, secret: `whsec_${randomBytes(24).toString("base64")}`, secretSetAt: new Date().toISOString(), active: true };
        subs.push(s);
        return json(201, subOut(s, true));
      }
      const s = subs.find((x) => x.id === route.id && mine(x));
      if (!s) return problem(404, "Eolent.NotFound", "Not found");
      if (route.action === "rotate-secret") {
        s.secret = `whsec_${randomBytes(24).toString("base64")}`;
        s.secretSetAt = new Date().toISOString();
        return json(200, subOut(s, true));
      }
      if (req.method === "DELETE") {
        subs.splice(subs.indexOf(s), 1);
        return json(204, undefined);
      }
      return json(200, subOut(s));
    },

    // The incoming endpoint: body limit, tenant from the registration, verification, the sender's event id, handler.
    incoming({ segment, req, raw, json, problem }) {
      if (raw.length > BODY_LIMIT) return problem(413, "Eolent.PayloadTooLarge", "Payload too large");
      const tenant = registrations[segment];
      const unauthorized = () => problem(401, "Eolent.Unauthenticated", "Authentication required");
      if (!tenant) return unauthorized();
      const text = raw.toString("utf8");
      const basic = segment === "mail-basic";
      if (basic) {
        if (fault !== "inboundBasicNoVerify" && !basicOk(req.headers.authorization, INBOUND_BASIC_SECRET, { acceptAnyUser: fault === "inboundBasicWrongUser" })) return unauthorized();
      } else {
        if (fault !== "incomingNoVerify" && !verify(INCOMING_SECRET, req.headers, text)) return unauthorized();
        const age = Math.abs(Date.now() / 1000 - Number(req.headers["webhook-timestamp"]));
        if (fault !== "incomingExpiredAccepted" && fault !== "incomingNoVerify" && !(age <= TOLERANCE_S)) return unauthorized();
      }
      let event;
      try {
        event = JSON.parse(text);
      } catch {
        return problem(400, "Eolent.Validation", "The request is not valid");
      }
      const target = fault === "incomingTenantFromBody" && event?.data?.tenantId ? event.data.tenantId : tenant;
      const mail = segment === "mail" || basic;
      if (mail && fault !== "inboundMailShapeUnchecked") {
        const bad = event?.type === "mail.received" ? inboundMailError(event.data) : "type";
        if (bad) return problem(400, "Eolent.Validation", "The request is not valid");
        if (fault === "inboundMailAttachmentRefused" && event.data.attachments.some((a) => a.contentBase64 === undefined)) return problem(400, "Eolent.Validation", "The request is not valid");
      }
      const eventId = mail ? event?.data?.messageId : req.headers["webhook-id"];
      const key = `${segment}|${target}|${eventId}`;
      if (claimed.has(key) && fault !== "incomingNoIdempotency") return json(200, claimed.get(key));
      const result = { received: true };
      claimed.set(key, result);
      if (mail) createWidget(target, event.data?.subject ?? "");
      else if (typeof event?.data?.marker === "string") createWidget(target, event.data.marker);
      return json(200, result);
    }
  };
}
