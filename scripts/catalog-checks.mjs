// Cross-reference checks of the module catalog (modules/catalog.json, ADR 0013) that JSON Schema cannot express.
// The catalog must already be valid against modules/catalog.schema.json.

const isUrl = (s) => /^https:\/\//.test(s);

/**
 * @param {object} catalog the parsed catalog
 * @param {(hubPath: string) => boolean} hubFileExists whether a path relative to the hub root exists
 * @returns {string[]} problems, empty when the catalog is consistent
 */
export function checkCatalog(catalog, hubFileExists) {
  const problems = [];
  const modules = catalog.modules ?? [];
  const names = new Set();

  for (const m of modules) {
    if (names.has(m.name)) problems.push(`module "${m.name}" is listed more than once`);
    names.add(m.name);
  }

  for (const m of modules) {
    const where = `module "${m.name}"`;

    for (const [key, path] of Object.entries(m.contract ?? {})) {
      if (!isUrl(path) && !hubFileExists(path)) problems.push(`${where}: contract.${key} "${path}" is not a file in the hub`);
    }

    const deps = new Set();
    for (const d of m.dependencies ?? []) {
      if (d.name === m.name) problems.push(`${where}: depends on itself`);
      else if (!names.has(d.name)) problems.push(`${where}: depends on "${d.name}", which is not in the catalog`);
      if (deps.has(d.name)) problems.push(`${where}: lists the dependency "${d.name}" more than once`);
      deps.add(d.name);
    }

    for (const [stack, impl] of Object.entries(m.implementations ?? {})) {
      const match = /^https:\/\/github\.com\/eolent\/([^/]+?)(?:\.git)?\/?$/i.exec(impl.repository);
      const expected = `eolent-${m.name.replaceAll(".", "-")}-${stack}`;
      if (match && match[1] !== expected) {
        problems.push(`${where}: the ${stack} repository of an Eolent add-on is named "${expected}" (ADR 0013), not "${match[1]}"`);
      }
    }
  }

  // Dependency cycles: an install resolves dependencies first, so a cycle has no order.
  const byName = new Map(modules.map((m) => [m.name, m]));
  const state = new Map(); // name -> "visiting" | "done"
  const reported = new Set();
  const visit = (name, path) => {
    if (state.get(name) === "done") return;
    if (state.get(name) === "visiting") {
      const cycle = [...path.slice(path.indexOf(name)), name].join(" -> ");
      const key = [...new Set(path.slice(path.indexOf(name)))].sort().join(",");
      if (!reported.has(key)) problems.push(`dependency cycle: ${cycle}`);
      reported.add(key);
      return;
    }
    state.set(name, "visiting");
    for (const d of byName.get(name)?.dependencies ?? []) {
      if (byName.has(d.name) && d.name !== name) visit(d.name, [...path, name]);
    }
    state.set(name, "done");
  };
  for (const m of modules) visit(m.name, []);

  return problems;
}
