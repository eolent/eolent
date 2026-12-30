// The imported module of the stub: part of the sample shop (fixtures/sample-shop), mapped as imported entities
// bound to tenant A (ADR 0017, ADR 0018). Rows have an integer key that stays inside the "database", a UUID that
// the API uses, and a version that every write changes, including a direct SQL write through /__stub/sql.
//
// Faults (selected with --fault, like the faults of server.mjs):
//   boundLeakList, boundLeakGet, boundCreateAllowed, boundAccessListsCreate, boundReferenceAccepted, exposeTableKey, keyCursor,
//   integerForeignKey, versionIgnoresDirectWrites

import { randomUUID } from "node:crypto";

export const SHOP_PERMISSIONS = ["Shop.Categories.Read", "Shop.Products.Create", "Shop.Products.Read", "Shop.Products.Update", "Shop.ProductNotes.Create"];

const uuidRe = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Which path a request names, or undefined when it is not the shop's.
export function shopRoute(path) {
  const m = /^\/api\/v1\/(categories|products|product-notes)(?:\/([^/]+))?$/.exec(path);
  if (!m || (m[1] === "product-notes" && m[2] !== undefined)) return undefined;
  return { collection: m[1], id: m[2] };
}

export function shopAllowed(route) {
  if (route.collection === "product-notes") return ["POST"];
  if (route.collection === "categories") return ["GET"];
  return route.id === undefined ? ["GET", "POST"] : ["GET", "PATCH"];
}

export function shopPermission(route, method) {
  if (route.collection === "categories") return "Shop.Categories.Read";
  if (route.collection === "product-notes") return "Shop.ProductNotes.Create";
  return method === "POST" ? "Shop.Products.Create" : method === "PATCH" ? "Shop.Products.Update" : "Shop.Products.Read";
}

export function createShop({ fault, boundTenant }) {
  const categories = [
    { key: 1, id: randomUUID(), name: "Tea", version: 1 },
    { key: 2, id: randomUUID(), name: "Coffee", version: 1 },
    { key: 3, id: randomUUID(), name: "Green tea", version: 1 }
  ];
  const products = [
    { key: 1, id: randomUUID(), sku: "TEA-001", name: "Sencha", price: 6.5, categoryKey: 3, version: 1 },
    { key: 2, id: randomUUID(), sku: "TEA-002", name: "Assam", price: 4.2, categoryKey: 1, version: 1 },
    { key: 3, id: randomUUID(), sku: "COF-001", name: "Espresso beans", price: 12, categoryKey: 2, version: 1 }
  ];
  const notes = [];

  // A bound-tenant entity has rows only in its bound tenant.
  const sees = (tenant, leak) => tenant === boundTenant || (leak !== undefined && fault === leak);

  const productOut = (p) => {
    const category = categories.find((c) => c.key === p.categoryKey);
    return {
      id: p.id,
      ...(fault === "exposeTableKey" ? { productId: p.key } : {}),
      sku: p.sku,
      name: p.name,
      price: p.price,
      categoryId: fault === "integerForeignKey" ? category.key : category.id,
      version: String(p.version)
    };
  };
  const categoryOut = (c) => ({ id: c.id, name: c.name, version: String(c.version) });

  return {
    // The create of a bound-tenant entity: its permission passes no check outside the bound tenant.
    createRefused(route, method, tenant) {
      return route.collection === "products" && method === "POST" && tenant !== boundTenant && fault !== "boundCreateAllowed";
    },

    // The access endpoint leaves out a permission that passes no check in the tenant.
    accessible(permissions, tenant) {
      return tenant === boundTenant || fault === "boundAccessListsCreate" ? permissions : permissions.filter((p) => p !== "Shop.Products.Create");
    },

    // A direct write by "the shop", as a fixtures directUpdate statement sends it.
    sql(statement) {
      const m = /^UPDATE shop\.products SET name = '([^']*)' WHERE eolent_id = '([0-9a-f-]{36})'$/i.exec(statement.trim().replace(/;$/, ""));
      if (!m) return false;
      const p = products.find((x) => x.id === m[2].toLowerCase());
      if (!p) return false;
      p.name = m[1];
      if (fault !== "versionIgnoresDirectWrites") p.version++;
      return true;
    },

    handle({ route, req, url, tenant, body, json, problem, validation }) {
      if (route.collection === "product-notes") {
        if (!body || typeof body !== "object") return validation([{ code: "Eolent.Validation.Malformed", detail: "The body is not valid JSON." }]);
        const known = uuidRe.test(body.productId ?? "") && products.some((p) => p.id === body.productId.toLowerCase()) && (sees(tenant) || fault === "boundReferenceAccepted");
        if (!known) return validation([{ code: "Eolent.Validation.UnknownValue", pointer: "/productId", detail: "No such product." }]);
        const n = { id: randomUUID(), tenantId: tenant, productId: body.productId, text: String(body.text ?? "") };
        notes.push(n);
        return json(201, { id: n.id, productId: n.productId, text: n.text });
      }

      const rows = route.collection === "products" ? products : categories;
      const out = route.collection === "products" ? productOut : categoryOut;

      if (route.id !== undefined) {
        const row = rows.find((r) => r.id === route.id) ?? undefined;
        if (!row || !sees(tenant, "boundLeakGet")) return problem(404, "Eolent.NotFound", "Not found");
        const etag = { etag: `"${row.version}"` };
        if (req.method === "GET") return json(200, out(row), etag);
        const match = req.headers["if-match"];
        if (match === undefined) return problem(428, "Eolent.PreconditionRequired", "Precondition required");
        if (match !== `"${row.version}"`) return problem(412, "Eolent.PreconditionFailed", "Precondition failed");
        if (!body || typeof body !== "object") return validation([{ code: "Eolent.Validation.Malformed", detail: "Not valid JSON." }]);
        if (typeof body.name === "string") row.name = body.name;
        row.version++;
        return json(200, out(row), { etag: `"${row.version}"` });
      }

      if (req.method === "GET") {
        const limitRaw = url.searchParams.get("limit");
        const limit = limitRaw === null ? 50 : Number(limitRaw);
        if (!(Number.isInteger(limit) && limit >= 1 && limit <= 200)) {
          return validation([{ code: "Eolent.Validation.OutOfRange", parameter: "limit", detail: "Must be 1 to 200." }]);
        }
        // Keyset paging by the table's key; the cursor carries the last row's UUID, never the key.
        const visible = sees(tenant, "boundLeakList") ? [...rows].sort((a, b) => a.key - b.key) : [];
        const cursor = url.searchParams.get("cursor");
        let after = 0;
        if (cursor !== null) {
          if (fault === "keyCursor") after = Number(cursor);
          else after = rows.find((r) => r.id === Buffer.from(cursor, "base64url").toString())?.key ?? Infinity;
        }
        const page = visible.filter((r) => r.key > after).slice(0, limit);
        const last = page.at(-1);
        const more = last && visible.some((r) => r.key > last.key);
        const next = more ? (fault === "keyCursor" ? String(last.key) : Buffer.from(last.id).toString("base64url")) : null;
        return json(200, { items: page.map(out), nextCursor: next });
      }

      // POST /products
      if (!body || typeof body !== "object") return validation([{ code: "Eolent.Validation.Malformed", detail: "The body is not valid JSON." }]);
      const errors = [];
      for (const p of ["sku", "name"]) if (typeof body[p] !== "string" || body[p] === "") errors.push({ code: "Eolent.Validation.Required", pointer: `/${p}`, detail: "Required." });
      const category = categories.find((c) => c.id === body.categoryId && sees(tenant, "boundCreateAllowed"));
      if (!category) errors.push({ code: "Eolent.Validation.UnknownValue", pointer: "/categoryId", detail: "No such category." });
      if (errors.length) return validation(errors);
      const p = { key: Math.max(...products.map((x) => x.key)) + 1, id: randomUUID(), sku: body.sku, name: body.name, price: Number(body.price ?? 0), categoryKey: category.key, version: 1 };
      products.push(p);
      return json(201, productOut(p), { etag: `"${p.version}"` });
    }
  };
}
