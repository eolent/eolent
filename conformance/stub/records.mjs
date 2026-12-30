// The records over several tables of the stub (ADR 0018, decision 13): the parties of the sample shop. Customer and
// supplier are imported entities over the party row, their own part and a person or company part chosen by the kind;
// `parties` is the read-only entity over the party row alone. Bound to tenant A, like the rest of the imported module.
//
// Faults (selected with --fault, like the faults of server.mjs):
//   recordRootVersionOnly, recordPartialWrite, recordShowsWithoutPart, recordReadOnlyWritable, recordIdWritten,
//   recordKindChangeAccepted, recordUnknownKindAccepted, recordMissingPartIgnored, recordAuditPerTable,
//   recordNotMarked, recordRefusalCrashes, recordRefusalLeaks

import { randomUUID } from "node:crypto";

export const RECORD_PERMISSIONS = ["Shop.Parties.Read", ...["PartyCustomers", "PartySuppliers"].flatMap((e) => ["Create", "Read", "Update"].map((v) => `Shop.${e}.${v}`))];

const KINDS = { Person: "P", Company: "C" };
// The properties of each table, and the table of the part that a kind chooses.
const CHOSEN = { P: "persons", C: "companies" };
const PROPERTIES = { customers: ["creditLimit"], suppliers: ["paymentDays"], persons: ["birthDate"], companies: ["registrationNo"] };
const ENTITIES = {
  parties: { name: "Party", permission: "Shop.Parties" },
  "party-customers": { name: "PartyCustomer", permission: "Shop.PartyCustomers", part: "customers" },
  "party-suppliers": { name: "PartySupplier", permission: "Shop.PartySuppliers", part: "suppliers" }
};

export function recordRoute(path) {
  const m = /^\/api\/v1\/(parties|party-customers|party-suppliers)(?:\/([^/]+))?$/.exec(path);
  return m ? { collection: m[1], id: m[2] } : undefined;
}

// The read-only entity has no write operation at all, and no imported entity has delete.
export function recordAllowed(route, fault) {
  if (route.collection === "parties" && fault !== "recordReadOnlyWritable") return ["GET"];
  return route.id === undefined ? ["GET", "POST"] : ["GET", "PATCH"];
}

export function recordPermission(route, method, fault) {
  const { permission } = ENTITIES[route.collection];
  if (route.collection === "parties" && fault === "recordReadOnlyWritable") return `${permission}.Read`;
  return `${permission}.${method === "POST" ? "Create" : method === "PATCH" ? "Update" : "Read"}`;
}

// The paths of these entities in the stub's API description.
export function recordPaths(fault) {
  const paths = {};
  for (const collection of Object.keys(ENTITIES)) {
    const read = () => ({ ...(fault === "recordNotMarked" ? {} : { "x-eolent-imported": true }), responses: { 200: {} } });
    const writable = collection !== "parties";
    paths[`/api/v1/${collection}`] = { get: read(), ...(writable ? { post: { responses: { 201: {} } } } : {}) };
    paths[`/api/v1/${collection}/{id}`] = { get: read(), ...(writable ? { patch: { responses: { 200: {} } } } : {}) };
  }
  return paths;
}

export function createRecords({ fault, boundTenant, record }) {
  // Each table is a map from the party's key to its row; every row has a version that each write of it changes.
  const db = { parties: new Map(), customers: new Map(), suppliers: new Map(), persons: new Map(), companies: new Map() };
  let lastKey = 0;
  let writes = 0;
  const insert = (table, key, values) => db[table].set(key, { ...values, v: ++writes });
  const change = (table, key, values) => Object.assign(db[table].get(key), values, { v: ++writes });
  const addParty = (name, kind) => {
    const key = ++lastKey;
    insert("parties", key, { id: randomUUID(), name, kind });
    return key;
  };

  // The seed data of the sample shop.
  for (const [name, kind, parts] of [
    ["Jana Novak", "P", { persons: {}, customers: { creditLimit: 100 } }],
    ["Acme Trading", "C", { companies: { registrationNo: "REG-0001" }, customers: { creditLimit: 100 }, suppliers: { paymentDays: 30 } }],
    ["Leaf Imports", "C", { companies: { registrationNo: "REG-0002" }, suppliers: { paymentDays: 30 } }],
    ["Walk-in guest", "P", {}]
  ]) {
    const key = addParty(name, kind);
    for (const [table, values] of Object.entries(parts)) insert(table, key, values);
  }

  const keyOf = (id) => [...db.parties].find(([, p]) => p.id === id.toLowerCase())?.[0];
  const has = (collection, key) => {
    const { part } = ENTITIES[collection];
    return db.parties.has(key) && (!part || db[part].has(key) || fault === "recordShowsWithoutPart");
  };

  function view(collection, key) {
    const { part } = ENTITIES[collection];
    const party = db.parties.get(key);
    const kind = Object.keys(KINDS).find((k) => KINDS[k] === party.kind) ?? party.kind;
    const out = { id: party.id, name: party.name, kind };
    if (!part) return { body: out, version: String(party.v) };
    const chosen = CHOSEN[party.kind];
    for (const table of [part, chosen]) {
      const row = table && db[table].get(key);
      for (const p of PROPERTIES[table] ?? []) if (row?.[p] !== undefined) out[p] = row[p];
    }
    // The version of every table of the record, and "-" where a part has no row.
    const versions = [party.v, db[part].get(key)?.v ?? "-", db[chosen]?.get(key)?.v ?? "-"];
    const version = fault === "recordRootVersionOnly" ? String(party.v) : versions.join(".");
    return { body: { ...out, version }, version };
  }

  return {
    createRefused(route, method, tenant) {
      return method === "POST" && tenant !== boundTenant;
    },

    // A direct write by "the shop".
    sql(statement) {
      const s = statement.trim().replace(/;$/, "");
      const where = "\\(SELECT party_id FROM shop\\.parties WHERE eolent_id = '([0-9a-f-]{36})'\\)";
      let m;
      if ((m = /^UPDATE shop\.parties SET name = '([^']*)' WHERE eolent_id = '([0-9a-f-]{36})'$/i.exec(s))) {
        const key = keyOf(m[2]);
        if (key === undefined) return false;
        change("parties", key, { name: m[1] });
      } else if ((m = new RegExp(`^UPDATE shop\\.party_customers SET credit_limit = ([0-9.]+) WHERE party_id = ${where}$`, "i").exec(s))) {
        const key = keyOf(m[2]);
        if (!db.customers.has(key)) return false;
        change("customers", key, { creditLimit: Number(m[1]) });
      } else if ((m = new RegExp(`^UPDATE shop\\.party_companies SET registration_no = '([^']*)' WHERE party_id = ${where}$`, "i").exec(s))) {
        const key = keyOf(m[2]);
        if (!db.companies.has(key)) return false;
        change("companies", key, { registrationNo: m[1] });
      } else if ((m = new RegExp(`^DELETE FROM shop\\.party_companies WHERE party_id = ${where}$`, "i").exec(s))) {
        const key = keyOf(m[1]);
        if (!db.companies.delete(key)) return false;
      } else if ((m = /^INSERT INTO shop\.party_suppliers \(party_id, payment_days\) SELECT party_id, ([0-9]+) FROM shop\.parties WHERE eolent_id = '([0-9a-f-]{36})'$/i.exec(s))) {
        const key = keyOf(m[2]);
        if (key === undefined || db.suppliers.has(key)) return false;
        insert("suppliers", key, { paymentDays: Number(m[1]) });
      } else return false;
      return true;
    },

    handle({ route, req, url, tenant, actor, traceId, body, json, problem, validation }) {
      const { collection } = route;
      const { name: entity, part } = ENTITIES[collection];
      const visible = (key) => tenant === boundTenant && has(collection, key);
      const audit = (kind, key) => {
        for (const type of fault === "recordAuditPerTable" ? [entity, "Party"] : [entity]) {
          record({ tenantId: tenant, actor, kind, outcome: "succeeded", resource: { type: `Shop.${type}`, id: db.parties.get(key).id }, traceId });
        }
      };
      const answer = (status, key) => {
        const { body: out, version } = view(collection, key);
        return json(status, out, { etag: `"${version}"` });
      };
      const invalid = (property, code = "Eolent.Validation.Invalid") => validation([{ code, pointer: `/${property}`, detail: "Not accepted." }]);

      if (route.id !== undefined) {
        const key = keyOf(route.id);
        if (!visible(key)) return problem(404, "Eolent.NotFound", "Not found");
        if (req.method === "GET") return answer(200, key);
        const match = req.headers["if-match"];
        if (match === undefined) return problem(428, "Eolent.PreconditionRequired", "Precondition required");
        if (match !== `"${view(collection, key).version}"`) return problem(412, "Eolent.PreconditionFailed", "Precondition failed");
        if (!body || typeof body !== "object") return invalid("", "Eolent.Validation.Malformed");
        const party = db.parties.get(key);
        if (body.kind !== undefined && KINDS[body.kind] !== party.kind && fault !== "recordKindChangeAccepted") return invalid("kind");
        if (typeof body.name === "string") change("parties", key, { name: body.name });
        if (body.kind !== undefined && fault === "recordKindChangeAccepted") change("parties", key, { kind: KINDS[body.kind] ?? party.kind });
        for (const table of [part, CHOSEN[party.kind]]) {
          const values = Object.fromEntries((PROPERTIES[table] ?? []).filter((p) => body[p] !== undefined).map((p) => [p, body[p]]));
          if (Object.keys(values).length === 0) continue;
          if (db[table].has(key)) change(table, key, values);
          else if (fault !== "recordMissingPartIgnored") insert(table, key, values);
        }
        if (fault === "recordIdWritten" && body.id) party.id = String(body.id);
        audit("update", key);
        return answer(200, key);
      }

      if (req.method === "GET") {
        const limit = Number(url.searchParams.get("limit") ?? 50);
        const cursor = url.searchParams.get("cursor");
        const after = cursor ? keyOf(Buffer.from(cursor, "base64url").toString()) : 0;
        if (after === undefined) return invalid("cursor");
        const keys = [...db.parties.keys()].filter((k) => visible(k) && k > after);
        const page = keys.slice(0, limit);
        const next = keys.length > page.length ? Buffer.from(db.parties.get(page.at(-1)).id).toString("base64url") : null;
        return json(200, { items: page.map((k) => view(collection, k).body), nextCursor: next });
      }

      if (!body || typeof body !== "object") return invalid("", "Eolent.Validation.Malformed");
      // Only the faulty stub reaches this for the read-only entity.
      if (!part) return answer(201, addParty(String(body.name), "C"));
      const kind = KINDS[body.kind] ?? (fault === "recordUnknownKindAccepted" ? String(body.kind) : undefined);
      if (kind === undefined) return invalid("kind");
      const chosen = CHOSEN[kind];
      const required = ["name", ...PROPERTIES[part], ...(chosen === "companies" ? PROPERTIES.companies : [])];
      const missing = required.filter((p) => body[p] === undefined || body[p] === "");
      if (missing.length) return validation(missing.map((p) => ({ code: "Eolent.Validation.Required", pointer: `/${p}`, detail: "Required." })));

      // The shop's check constraint on the company part: the database refuses the last insert.
      const refused = chosen === "companies" && String(body.registrationNo).startsWith("VOID-");
      const refusal = () => fault === "recordRefusalCrashes"
        ? problem(500, "Eolent.Internal", "Something went wrong")
        : problem(409, "Eolent.RefusedByDatabase", fault === "recordRefusalLeaks" ? `shop.party_companies refused ${body.registrationNo}` : "The existing database refused the record; nothing was written");
      if (refused && fault !== "recordPartialWrite") return refusal();
      const key = addParty(String(body.name), kind);
      if (refused) return refusal();
      if (fault === "recordIdWritten" && body.id) db.parties.get(key).id = String(body.id);
      for (const table of [part, chosen]) {
        if (table) insert(table, key, Object.fromEntries(PROPERTIES[table].filter((p) => body[p] !== undefined).map((p) => [p, body[p]])));
      }
      audit("create", key);
      return answer(201, key);
    }
  };
}
