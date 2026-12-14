// A small validator of a response body against a schema of the deployment's OpenAPI description (JSON Schema of
// OpenAPI 3.1). It covers what the platform description uses: type (a name or an array of names), required,
// properties, items, enum, $ref inside the document, allOf, anyOf, oneOf, and the schemas true and false. It has no
// dependency, so the suite runs in a bare checkout. `format` is not checked here.

export function operationSchema(doc, path, status = "200") {
  const template = Object.keys(doc.paths ?? {}).find((p) => new RegExp(`^${p.replace(/[.*+?^$()|[\]\\]/g, "\\$&").replace(/\{[^}]+\}/g, "[^/]+")}$`).test(path));
  const schema = template && doc.paths[template].get?.responses?.[status]?.content?.["application/json"]?.schema;
  return schema ? { template, schema } : undefined;
}

function deref(doc, schema) {
  let s = schema;
  for (let i = 0; i < 20 && s && typeof s === "object" && typeof s.$ref === "string"; i++) {
    s = s.$ref.replace(/^#\//, "").split("/").reduce((o, k) => o?.[k.replace(/~1/g, "/").replace(/~0/g, "~")], doc);
  }
  return s;
}

const typeOf = (v) => (v === null ? "null" : Array.isArray(v) ? "array" : Number.isInteger(v) ? "integer" : typeof v);
const isType = (v, t) => (t === "number" ? typeof v === "number" : t === "integer" ? Number.isInteger(v) : typeOf(v) === t);

// Returns the problems found, each as "<pointer>: <what is wrong>".
export function validate(doc, schema, value, pointer = "") {
  const s = deref(doc, schema);
  // A reference that points at nothing is a fault of the description, not a schema that allows everything.
  if (s === undefined || s === null) return [`${pointer || "/"}: the description has a reference that does not resolve (${schema?.$ref})`];
  if (s === true) return [];
  if (s === false) return [`${pointer || "/"}: no value is allowed`];
  const problems = [];
  if (s.type !== undefined) {
    const types = Array.isArray(s.type) ? s.type : [s.type];
    if (!types.some((t) => isType(value, t))) return [`${pointer || "/"}: is ${typeOf(value)}, the description allows ${types.join(" or ")}`];
  }
  if (s.enum && !s.enum.some((e) => JSON.stringify(e) === JSON.stringify(value))) problems.push(`${pointer || "/"}: is not one of the values of the description`);
  for (const part of s.allOf ?? []) problems.push(...validate(doc, part, value, pointer));
  if (s.anyOf && !s.anyOf.some((part) => validate(doc, part, value, pointer).length === 0)) problems.push(`${pointer || "/"}: matches none of the alternatives of the description`);
  if (s.oneOf && s.oneOf.filter((part) => validate(doc, part, value, pointer).length === 0).length !== 1) problems.push(`${pointer || "/"}: does not match exactly one alternative of the description`);
  if (value !== null && typeof value === "object" && !Array.isArray(value)) {
    for (const key of s.required ?? []) if (!(key in value)) problems.push(`${pointer}/${key}: is required by the description but absent from the answer`);
    for (const [key, sub] of Object.entries(s.properties ?? {})) if (key in value) problems.push(...validate(doc, sub, value[key], `${pointer}/${key}`));
  }
  if (Array.isArray(value) && s.items !== undefined) value.forEach((item, i) => problems.push(...validate(doc, s.items, item, `${pointer}/${i}`)));
  return problems;
}
