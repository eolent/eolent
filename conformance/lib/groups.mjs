// Tokens with a groups claim, for the category "assignments from groups" (spec/permissions.md, section 2).
//
// The deployment under test issues them: EOLENT_GROUP_TOKEN_URL is an endpoint of its own test token issuer, never of
// a production deployment, that answers
//
//   POST <url>  {"subject": "...", "tenantId": "<uuid>" | null, "groups": ["..."]}
//   200         {"token": "<JWT>"}
//
// with a token of that subject, of that tenant (null: a host principal's token, with no tenant claim), carrying the
// groups claim exactly as given ("groups" left out: a token without the claim), an iat of the time it was issued and
// a lifetime of 60 seconds or less (spec/tokens.md, section 4). The subject is the token's sub, the way the
// deployment's sign-in binds it to a principal.

import assert from "node:assert/strict";

let lastIssuedAt = -Infinity;

const issuedAt = (token) => {
  try {
    return JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString("utf8")).iat;
  } catch {
    return undefined;
  }
};

// Issues a token. Only a token issued later than the one last reconciled changes assignments, and iat counts whole
// seconds, so each token this returns has an iat later than every token it returned before: when the issuer gives the
// same second again, it waits for the next one and asks again. The order is kept across all subjects, not per subject:
// stricter than the contract needs, and at most one second's wait per token, which keeps the helper simple.
export async function groupToken(cfg, { subject, tenantId, groups }) {
  for (let attempt = 0; attempt < 5; attempt++) {
    const body = { subject, tenantId: tenantId ?? null, ...(groups === undefined ? {} : { groups }) };
    const res = await fetch(cfg.groupTokenUrl, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(cfg.timeoutMs)
    });
    const text = await res.text();
    assert.equal(res.status, 200, `the group token endpoint answered ${res.status}: ${text.slice(0, 200)}`);
    const token = JSON.parse(text).token;
    assert.equal(typeof token, "string", "the group token endpoint must answer {\"token\": \"...\"}");
    const iat = issuedAt(token);
    assert.ok(Number.isInteger(iat), "a token with a groups claim must be a JWT with an iat (spec/tokens.md, section 4)");
    if (iat > lastIssuedAt) {
      lastIssuedAt = iat;
      return token;
    }
    await new Promise((r) => setTimeout(r, 1050 - (Date.now() % 1000)));
  }
  assert.fail("the group token endpoint kept issuing tokens no later than the previous one");
}
