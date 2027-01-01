import test from "node:test";
import assert from "node:assert/strict";
import { checkManifest, EVERYONE_PERMISSIONS } from "./manifest-checks.mjs";

const base = () => ({
  name: "billing-core",
  permissions: [
    { name: "BillingCore.Invoices", scope: "host" },
    { name: "BillingCore.Invoices.Read", parent: "BillingCore.Invoices", scope: "host" }
  ],
  features: [{ name: "BillingCore.Pdf", valueType: "boolean" }],
  entities: [{ name: "Invoice" }],
  operations: [
    { operationId: "billingCoreInvoicesList", method: "GET", path: "/api/v1/invoices", permission: "BillingCore.Invoices.Read", entity: "Invoice" },
    { operationId: "billingCoreInvoicesDelete", method: "DELETE", path: "/api/v1/invoices/{invoiceId}", permission: "BillingCore.Invoices", feature: "BillingCore.Pdf", entity: "Invoice" }
  ],
  agentTools: [
    { operation: "billingCoreInvoicesList", risk: "low" },
    { operation: "billingCoreInvoicesDelete", risk: "high", requiresApproval: true }
  ],
  errors: [{ code: "BillingCore.Invoices.Locked", status: 409 }]
});

const problems = (mutate) => {
  const m = base();
  mutate(m);
  return checkManifest(m);
};

test("a consistent manifest has no problems", () => assert.deepEqual(checkManifest(base()), []));

test("rejects names without the module prefix", () => {
  assert.match(problems((m) => (m.permissions[0].name = "Other.Invoices"))[0], /must start with "BillingCore\."/);
  assert.match(problems((m) => (m.operations[0].operationId = "otherInvoicesList"))[0], /must start with "billingCore"/);
});

test("rejects the reserved Eolent namespace", () => {
  assert.match(problems((m) => (m.errors[0].code = "Eolent.Custom"))[0], /reserved namespace/);
  assert.match(problems((m) => (m.name = "eolent")).join("\n"), /reserved namespace/);
});

test("rejects undeclared references", () => {
  assert.match(problems((m) => (m.operations[0].permission = "BillingCore.Nope"))[0], /undeclared permission/);
  assert.match(problems((m) => (m.operations[0].entity = "Nope"))[0], /undeclared entity/);
  assert.match(problems((m) => (m.agentTools[0].operation = "nope"))[0], /undeclared operation/);
  assert.match(problems((m) => (m.permissions[1].parent = "BillingCore.Nope"))[0], /undeclared parent/);
});

test("rejects a non-boolean feature on an operation", () => {
  assert.match(problems((m) => (m.features[0].valueType = "integer"))[0], /not boolean/);
});

test("agent risk rules", () => {
  assert.match(problems((m) => (m.agentTools[1].risk = "low"))[0], /cannot have risk "low"/);
  assert.match(problems((m) => (m.agentTools[1].risk = "medium"))[0], /must have risk "high"/);
});

test("rejects duplicates", () => {
  assert.match(problems((m) => m.operations.push({ ...m.operations[0] }))[0], /duplicate operationId/);
});

test("operation tenancy must match its entity", () => {
  assert.match(problems((m) => (m.operations[0].tenancy = "none"))[0], /but its entity/);
  assert.match(problems((m) => (m.entities[0].tenancy = "none"))[0], /but its entity/);
});

test("a boundTenant entity has tenantScoped operations", () => {
  assert.deepEqual(problems((m) => (m.entities[0].tenancy = "boundTenant")), []);
  assert.match(problems((m) => {
    m.entities[0].tenancy = "boundTenant";
    m.operations[0].tenancy = "none";
  })[0], /but its entity .* has "boundTenant"/);
});

test("cyclic permission parents are reported without hanging", () => {
  assert.match(problems((m) => (m.permissions[0].parent = "BillingCore.Invoices.Read")).join("\n"), /cyclic parent chain/);
});

test("module names with repeated hyphens do not throw", () => {
  assert.doesNotThrow(() => checkManifest({ ...base(), name: "billing--core-" }));
});

test("operationId prefix needs a segment boundary", () => {
  assert.match(problems((m) => (m.operations[0].operationId = "billingCorex"))[0], /followed by a capital letter/);
});

test("a multi-level permission chain and a hyphenated module pass", () => {
  const m = base();
  m.permissions.push({ name: "BillingCore.Invoices.Read.Export", parent: "BillingCore.Invoices.Read", scope: "host" });
  assert.deepEqual(checkManifest(m), []);
});

test("a tenant-scoped parent may group host-scoped children", () => {
  // Exact match and scope-filtered group grants make this safe, so the validation allows it.
  const m = base();
  m.permissions[0].scope = "tenant";
  assert.deepEqual(checkManifest(m), []);
});

test("job names, duplicates and run permissions (ADR 0019)", () => {
  const withJobs = (mutate) =>
    problems((m) => {
      m.permissions.push({ name: "BillingCore.Jobs", scope: "tenant" }, { name: "BillingCore.HostJobs", scope: "host" });
      m.jobs = [
        { name: "BillingCore.Reminders.Send", tenancy: "perTenant", runPermission: "BillingCore.Jobs" },
        { name: "BillingCore.Archive.Prune", tenancy: "host", runPermission: "BillingCore.HostJobs" },
        { name: "BillingCore.Ledger.Close", tenancy: "boundTenant" }
      ];
      mutate(m);
    });
  assert.deepEqual(withJobs(() => {}), []);
  assert.match(withJobs((m) => (m.jobs[0].name = "Other.Reminders.Send"))[0], /job "Other.Reminders.Send" must start with "BillingCore\."/);
  assert.match(withJobs((m) => m.jobs.push({ ...m.jobs[0] }))[0], /duplicate job/);
  assert.match(withJobs((m) => (m.jobs[0].runPermission = "BillingCore.Nope"))[0], /undeclared permission/);
  assert.match(withJobs((m) => (m.jobs[0].runPermission = "BillingCore.HostJobs"))[0], /must be "tenant"/);
  assert.match(withJobs((m) => (m.jobs[1].runPermission = "BillingCore.Jobs"))[0], /must be "host"/);
  assert.match(withJobs((m) => (m.jobs[2].runPermission = "BillingCore.HostJobs"))[0], /must be "tenant"/);
  assert.deepEqual(withJobs((m) => (m.jobs[0].schedule = { cron: "0 6 * * *", calendar: "workingDays:US" })), []);
  assert.deepEqual(withJobs((m) => (m.jobs[0].schedule = { cron: "0 6 * * *", calendar: "plantShifts:north" })), []);
  assert.match(withJobs((m) => (m.jobs[0].schedule = { cron: "0 6 * * *", calendar: "workingDays:DE" }))[0], /reserved for the built-in calendars/);
  assert.match(withJobs((m) => (m.jobs[0].schedule = { cron: "0 6 * * *", calendar: "workingDaysX" }))[0], /reserved for the built-in calendars/);
});

test("an entity with recordAccess needs tenant data and declared tenant permissions", () => {
  const owned = (m) => {
    m.permissions.push({ name: "BillingCore.Invoices.ReadAll" }, { name: "BillingCore.Invoices.WriteAll" });
    m.entities[0].recordAccess = { rule: "department", readAll: "BillingCore.Invoices.ReadAll", writeAll: "BillingCore.Invoices.WriteAll" };
  };
  assert.deepEqual(problems(owned), []);
  assert.match(problems((m) => { owned(m); m.entities[0].tenancy = "none"; }).join("\n"), /not tenantScoped/);
  assert.match(problems((m) => { owned(m); m.entities[0].recordAccess.readAll = "BillingCore.Nope"; }).join("\n"), /undeclared permission "BillingCore.Nope"/);
  assert.match(problems((m) => { owned(m); m.entities[0].recordAccess.writeAll = m.entities[0].recordAccess.readAll; }).join("\n"), /for both readAll and writeAll/);
  assert.match(problems((m) => { owned(m); m.permissions[2].scope = "host"; }).join("\n"), /must be a tenant permission/);
});

test("a host permission cannot be held by everyone", () => {
  const out = problems((m) => { m.permissions[1].heldByEveryone = true; });
  assert.ok(out.some((x) => x.includes("held by everyone") && x.includes("host")));
});

test("a permission on the list can be held by everyone, one off the list cannot", () => {
  assert.deepEqual([...EVERYONE_PERMISSIONS], ["Identity.People.Read"]);
  assert.deepEqual(checkManifest({ name: "identity", permissions: [{ name: "Identity.People.Read", heldByEveryone: true }] }), []);
  const out = problems((m) => { m.permissions.push({ name: "BillingCore.Invoices.Export", heldByEveryone: true }); });
  assert.ok(out.some((x) => x.includes("not on the list")));
});

test("a permission held by everyone cannot create a boundTenant entity", () => {
  const out = problems((m) => {
    m.permissions.push({ name: "BillingCore.Rates.Create", heldByEveryone: true });
    m.entities.push({ name: "Rate", tenancy: "boundTenant" });
    m.operations.push({ operationId: "billingCoreRatesCreate", method: "POST", path: "/api/v1/rates", permission: "BillingCore.Rates.Create", entity: "Rate" });
    m.operations.push({ operationId: "billingCoreRatesReplace", method: "PUT", path: "/api/v1/rates/{rateId}", permission: "BillingCore.Rates.Create", entity: "Rate" });
  });
  assert.ok(out.some((x) => x.includes("billingCoreRatesCreate") && x.includes("writes boundTenant entity")));
  assert.ok(out.some((x) => x.includes("billingCoreRatesReplace") && x.includes("writes boundTenant entity")));
});

test("lines are part of a parent of the same module and have only their list", () => {
  const lines = (m) => {
    m.entities.push({ name: "InvoiceLine", linesOf: "BillingCore.Invoice" });
    m.operations.push({ operationId: "billingCoreInvoiceLinesList", method: "GET", path: "/api/v1/invoice-lines", permission: "BillingCore.Invoices.Read", entity: "InvoiceLine" });
  };
  const said = (mutate) => problems((m) => { lines(m); mutate(m); }).join("\n");
  assert.deepEqual(problems(lines), []);
  assert.match(said((m) => (m.entities[1].linesOf = "BillingCore.Nope")), /must name an entity of this module/);
  assert.match(said((m) => (m.entities[1].linesOf = "Sales.Invoice")), /must name an entity of this module/);
  assert.match(said((m) => (m.entities[1].linesOf = "BillingCore.InvoiceLine")), /cannot be its own lines/);
  assert.match(said((m) => m.entities.push({ name: "Note", linesOf: "BillingCore.InvoiceLine" })), /lines have no lines/);
  assert.match(said((m) => m.entities.push({ name: "Fee", linesOf: "BillingCore.Invoice" })), /two lines entities/);
  assert.match(said((m) => (m.entities[1].tenancy = "none")), /tenancy of its parent/);
  assert.match(said((m) => (m.entities[1].softDelete = true)), /cannot declare softDelete/);
  assert.match(said((m) => (m.entities[1].import = true)), /cannot declare import/);
  assert.match(said((m) => (m.entities[1].recordAccess = { rule: "person", readAll: "BillingCore.Invoices", writeAll: "BillingCore.Invoices.Read" })), /cannot declare recordAccess/);
  assert.match(said((m) => m.operations.push({ operationId: "billingCoreInvoiceLinesCreate", method: "POST", path: "/api/v1/invoice-lines", permission: "BillingCore.Invoices", entity: "InvoiceLine" })), /written through their parent/);
  assert.match(said((m) => (m.operations[2].path = "/api/v1/invoice-lines/{lineId}")), /has only its list/);
  assert.match(said((m) => (m.operations[2].permission = "BillingCore.Invoices")), /needs a permission that reads "Invoice"/);
  assert.match(said((m) => (m.events = [{ name: "billing-core.invoiceline.created", direction: "publishes", entity: "InvoiceLine" }])), /the events are the parent's/);
});

test("an entity with history is audited tenant data with its ReadHistory permission and operation", () => {
  const history = (m) => {
    m.permissions.push({ name: "BillingCore.Invoices.ReadHistory" });
    m.entities[0].history = true;
    m.operations.push({ operationId: "billingCoreInvoicesHistory", method: "GET", path: "/api/v1/invoices/{invoiceId}/history", permission: "BillingCore.Invoices.ReadHistory", entity: "Invoice" });
  };
  const said = (mutate) => problems((m) => { history(m); mutate(m); }).join("\n");
  assert.deepEqual(problems(history), []);
  assert.match(said((m) => (m.entities[0].auditing = false)), /is not audited/);
  assert.match(said((m) => (m.entities[0].tenancy = "none")), /is not tenant data/);
  assert.match(said((m) => (m.permissions[2].scope = "host")), /declares no tenant permission/);
  assert.match(said((m) => m.operations.pop()), /no operation GET/);
  assert.match(said((m) => (m.operations[2].permission = "BillingCore.Invoices.Read")), /needs the entity's ReadHistory permission/);
  // The permission of another kind of record is not enough.
  assert.match(said((m) => (m.operations = m.operations.filter((o) => o.entity !== "Invoice"))), /entity "Invoice" has history but no operation/);
  assert.match(said((m) => (m.permissions[2].name = "BillingCore.Payments.ReadHistory")), /entity "Invoice" has history but the module declares no tenant permission/);
  assert.match(said((m) => { m.permissions.push({ name: "BillingCore.Payments.ReadHistory" }); m.operations[2].permission = "BillingCore.Payments.ReadHistory"; }), /needs the entity's ReadHistory permission/);
  assert.match(said((m) => m.entities.push({ name: "InvoiceLine", linesOf: "BillingCore.Invoice", history: true })), /cannot declare history/);
});

test("an entity with bulk has the permissions for many and its actions use them", () => {
  const op = (operationId, method, path, permission) => ({ operationId, method, path, permission, entity: "Invoice" });
  const bulk = (m) => {
    m.permissions.push({ name: "BillingCore.Invoices.DeleteMany" }, { name: "BillingCore.Invoices.ChangeMany" });
    m.entities[0].bulk = true;
    m.operations.push(
      op("billingCoreInvoicesUpdate", "PATCH", "/api/v1/invoices/{invoiceId}", "BillingCore.Invoices"),
      op("billingCoreInvoicesDeleteMany", "POST", "/api/v1/invoices/actions/delete-many", "BillingCore.Invoices.DeleteMany"),
      op("billingCoreInvoicesChangeMany", "POST", "/api/v1/invoices/actions/change-many", "BillingCore.Invoices.ChangeMany")
    );
  };
  const said = (mutate) => problems((m) => { bulk(m); mutate(m); }).join("\n");
  assert.deepEqual(problems(bulk), []);
  assert.match(said((m) => (m.permissions[2].scope = "host")), /no tenant permission "BillingCore.<Plural>.DeleteMany"/);
  assert.match(said((m) => m.permissions.pop()), /no tenant permission "BillingCore.<Plural>.ChangeMany"/);
  assert.match(said((m) => (m.operations[3].permission = "BillingCore.Invoices")), /needs the entity's DeleteMany permission/);
  assert.match(said((m) => m.operations.push(op("billingCoreInvoicesRestoreMany", "POST", "/api/v1/invoices/actions/restore-many", "BillingCore.Invoices.DeleteMany"))), /only an entity with soft delete restores/);
  assert.match(said((m) => (m.permissions[2].name = "BillingCore.Payments.DeleteMany")), /no tenant permission "BillingCore.<Plural>.DeleteMany"/);
  // A nested operation is neither a delete of the entity nor a second plural of it.
  const file = op("billingCoreInvoicesDeleteFile", "DELETE", "/api/v1/invoices/{invoiceId}/files/{fileId}", "BillingCore.Invoices");
  assert.doesNotMatch(said((m) => { m.operations.push(file); m.permissions.splice(2, 1); m.operations = m.operations.filter((o) => o === file || (o.method !== "DELETE" && !o.path.endsWith("/delete-many"))); }), /DeleteMany/);
  assert.match(said((m) => { m.operations.push(file); m.operations.find((o) => o.path.endsWith("/delete-many")).permission = "BillingCore.Files.DeleteMany"; }), /needs the entity's DeleteMany permission/);
  const restore = (m) => { m.entities[0].softDelete = true; m.operations.push(op("billingCoreInvoicesRestoreMany", "POST", "/api/v1/invoices/actions/restore-many", "BillingCore.Invoices.DeleteMany")); };
  assert.match(said(restore), /no tenant permission "BillingCore.<Plural>.Restore"/);
  assert.doesNotMatch(said((m) => { restore(m); m.permissions.push({ name: "BillingCore.Invoices.Restore" }); }), /Restore/);
  assert.match(said((m) => m.agentTools.push({ operation: "billingCoreInvoicesDeleteMany", risk: "medium", requiresApproval: true })), /must have risk "high"/);
  assert.match(said((m) => m.agentTools.push({ operation: "billingCoreInvoicesDeleteMany", risk: "high", requiresApproval: false })), /require approval/);
  assert.match(said((m) => m.entities.push({ name: "InvoiceLine", linesOf: "BillingCore.Invoice", bulk: true })), /cannot declare bulk/);
});

test("the permission of a warning is a tenant permission of the module", () => {
  const warning = (m) => {
    m.permissions.push({ name: "BillingCore.Numbers.Confirm" });
    m.errors.push({ code: "BillingCore.Invoices.SameNumber", status: 400, warning: true, permission: "BillingCore.Numbers.Confirm" });
  };
  const said = (mutate) => problems((m) => { warning(m); mutate(m); }).join("\n");
  assert.deepEqual(problems(warning), []);
  assert.match(said((m) => m.permissions.pop()), /does not declare with scope tenant/);
  assert.match(said((m) => (m.permissions.at(-1).scope = "host")), /does not declare with scope tenant/);
});
