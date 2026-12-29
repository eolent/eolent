# API paths

Every API operation of the kernel modules and the catalogued add-ons, in one table. **Generated** by `scripts/registry/generate.mjs` from `modules/registry-inputs.json` (the pinned versions below); do not edit it by hand. The same rows, machine-readable, are in [`modules/operations.json`](../modules/operations.json). The plan is [docs/plans/api-path-registry.md](plans/api-path-registry.md).

Kernel version: `0.2.0-alpha.19` (a kernel module's own version is older when it did not change since). Add-ons: approvals `0.2.0-alpha.19`, crm `0.2.0-alpha.19`, helpdesk `0.2.0-alpha.19`, invoicing `0.2.0-alpha.19`, parties `0.2.0-alpha.19`, party-checks `0.2.0-alpha.19`, payments `0.2.0-alpha.19`, rates `0.2.0-alpha.19`.

## audit

Kernel module; read from dotnet `0.2.0-alpha.19`, kotlin `0.2.0-alpha.19`.

| Method | Path | operationId | Permission | Tenancy |
| --- | --- | --- | --- | --- |
| GET | `/api/v1/audit-logs/{id}` | `auditAuditLogsGet` | `Audit.AuditLogs.Read` | tenantScoped |
| GET | `/api/v1/audit-logs` | `auditAuditLogsList` | `Audit.AuditLogs.Read` | tenantScoped |

## files

Kernel module; read from dotnet `0.2.0-alpha.19`, kotlin `0.2.0-alpha.19`.

No operations.

## identity

Kernel module; read from dotnet `0.2.0-alpha.19`, kotlin `0.2.0-alpha.19`.

| Method | Path | operationId | Permission | Tenancy |
| --- | --- | --- | --- | --- |
| DELETE | `/api/v1/departments/{departmentId}/members/{userId}` | `identityDepartmentsMembersRemove` | `Identity.Departments.Update` | tenantScoped |
| PUT | `/api/v1/departments/{departmentId}/members/{userId}` | `identityDepartmentsMembersAdd` | `Identity.Departments.Update` | tenantScoped |
| GET | `/api/v1/departments/{departmentId}/members` | `identityDepartmentsMembersList` | `Identity.Departments.Read` | tenantScoped |
| GET | `/api/v1/departments/{departmentId}` | `identityDepartmentsGet` | `Identity.Departments.Read` | tenantScoped |
| PATCH | `/api/v1/departments/{departmentId}` | `identityDepartmentsUpdate` | `Identity.Departments.Update` | tenantScoped |
| GET | `/api/v1/departments` | `identityDepartmentsList` | `Identity.Departments.Read` | tenantScoped |
| POST | `/api/v1/departments` | `identityDepartmentsCreate` | `Identity.Departments.Create` | tenantScoped |
| GET | `/api/v1/group-mapping` | `identityGroupMappingGet` | `Identity.GroupMapping.Read` | none |
| POST | `/api/v1/host/operators/{operatorId}/actions/disable` | `identityHostOperatorsDisable` | `Identity.HostOperators.Manage` | none |
| POST | `/api/v1/host/operators/{operatorId}/actions/enable` | `identityHostOperatorsEnable` | `Identity.HostOperators.Manage` | none |
| DELETE | `/api/v1/host/operators/{operatorId}/roles/{roleId}` | `identityHostOperatorsRolesUnassign` | `Identity.HostRoles.Manage` | none |
| PUT | `/api/v1/host/operators/{operatorId}/roles/{roleId}` | `identityHostOperatorsRolesAssign` | `Identity.HostRoles.Manage` | none |
| GET | `/api/v1/host/operators` | `identityHostOperatorsList` | `Identity.HostOperators.Manage` | none |
| POST | `/api/v1/host/operators` | `identityHostOperatorsCreate` | `Identity.HostOperators.Manage` | none |
| DELETE | `/api/v1/host/roles/{roleId}/grants/{permission}` | `identityHostRolesGrantsRemove` | `Identity.HostRoles.Manage` | none |
| POST | `/api/v1/host/roles/{roleId}/grants` | `identityHostRolesGrantsAdd` | `Identity.HostRoles.Manage` | none |
| DELETE | `/api/v1/host/roles/{roleId}` | `identityHostRolesDelete` | `Identity.HostRoles.Manage` | none |
| GET | `/api/v1/host/roles` | `identityHostRolesList` | `Identity.HostRoles.Manage` | none |
| POST | `/api/v1/host/roles` | `identityHostRolesCreate` | `Identity.HostRoles.Manage` | none |
| GET | `/api/v1/me/access` | `identityMeAccessGet` |  | tenantScoped |
| GET | `/api/v1/me/departments` | `identityMeDepartmentsList` |  | tenantScoped |
| GET | `/api/v1/permissions` | `identityPermissionsList` | `Identity.Roles.Read` | tenantScoped |
| DELETE | `/api/v1/roles/{roleId}/grants/{permission}` | `identityRolesGrantsRemove` | `Identity.Roles.Grant` | tenantScoped |
| POST | `/api/v1/roles/{roleId}/grants` | `identityRolesGrantsAdd` | `Identity.Roles.Grant` | tenantScoped |
| DELETE | `/api/v1/roles/{roleId}` | `identityRolesDelete` | `Identity.Roles.Delete` | tenantScoped |
| GET | `/api/v1/roles/{roleId}` | `identityRolesGet` | `Identity.Roles.Read` | tenantScoped |
| PATCH | `/api/v1/roles/{roleId}` | `identityRolesUpdate` | `Identity.Roles.Update` | tenantScoped |
| GET | `/api/v1/roles` | `identityRolesList` | `Identity.Roles.Read` | tenantScoped |
| POST | `/api/v1/roles` | `identityRolesCreate` | `Identity.Roles.Create` | tenantScoped |
| POST | `/api/v1/tenants/{tenantId}/administrators` | `identityTenantAdministratorsInvite` | `Identity.TenantAdministrators.Invite` | none |
| GET | `/api/v1/user-lookup` | `identityPeopleList` | `Identity.People.Read` | tenantScoped |
| POST | `/api/v1/users/{userId}/actions/disable` | `identityUsersDisable` | `Identity.Users.Disable` | tenantScoped |
| POST | `/api/v1/users/{userId}/actions/enable` | `identityUsersEnable` | `Identity.Users.Disable` | tenantScoped |
| POST | `/api/v1/users/{userId}/actions/reset-sign-in` | `identityUsersResetSignIn` | `Identity.Users.ResetSignIn` | tenantScoped |
| DELETE | `/api/v1/users/{userId}/roles/{roleId}` | `identityUsersRolesUnassign` | `Identity.Users.AssignRoles` | tenantScoped |
| PUT | `/api/v1/users/{userId}/roles/{roleId}` | `identityUsersRolesAssign` | `Identity.Users.AssignRoles` | tenantScoped |
| GET | `/api/v1/users/{userId}` | `identityUsersGet` | `Identity.Users.Read` | tenantScoped |
| PATCH | `/api/v1/users/{userId}` | `identityUsersUpdate` | `Identity.Users.Update` | tenantScoped |
| GET | `/api/v1/users` | `identityUsersList` | `Identity.Users.Read` | tenantScoped |
| POST | `/api/v1/users` | `identityUsersInvite` | `Identity.Users.Invite` | tenantScoped |

## jobs

Kernel module; read from dotnet `0.2.0-alpha.5`, kotlin `0.2.0-alpha.19`.

| Method | Path | operationId | Permission | Tenancy |
| --- | --- | --- | --- | --- |
| DELETE | `/api/v1/holidays/{holidayId}` | `jobsHolidaysDelete` | `Jobs.Calendars.Manage` | tenantScoped |
| GET | `/api/v1/holidays` | `jobsHolidaysList` | `Jobs.Runs.Read` | tenantScoped |
| POST | `/api/v1/holidays` | `jobsHolidaysCreate` | `Jobs.Calendars.Manage` | tenantScoped |
| GET | `/api/v1/host-job-runs/{hostJobRunId}` | `jobsHostJobRunsGet` | `Jobs.HostRuns.Read` | none |
| GET | `/api/v1/host-job-runs` | `jobsHostJobRunsList` | `Jobs.HostRuns.Read` | none |
| POST | `/api/v1/host-jobs/{jobName}/actions/pause` | `jobsHostJobsPause` | `Jobs.HostSchedules.Manage` | none |
| POST | `/api/v1/host-jobs/{jobName}/actions/resume` | `jobsHostJobsResume` | `Jobs.HostSchedules.Manage` | none |
| POST | `/api/v1/host-jobs/{jobName}/actions/run` | `jobsHostJobsRun` | `Jobs.HostRuns.Read` | none |
| GET | `/api/v1/host-jobs` | `jobsHostJobsList` | `Jobs.HostRuns.Read` | none |
| GET | `/api/v1/job-runs/{jobRunId}` | `jobsJobRunsGet` | `Jobs.Runs.Read` | tenantScoped |
| GET | `/api/v1/job-runs` | `jobsJobRunsList` | `Jobs.Runs.Read` | tenantScoped |
| POST | `/api/v1/jobs/{jobName}/actions/pause` | `jobsJobsPause` | `Jobs.Schedules.Manage` | tenantScoped |
| POST | `/api/v1/jobs/{jobName}/actions/resume` | `jobsJobsResume` | `Jobs.Schedules.Manage` | tenantScoped |
| POST | `/api/v1/jobs/{jobName}/actions/run` | `jobsJobsRun` | `Jobs.Runs.Read` | tenantScoped |
| GET | `/api/v1/jobs` | `jobsJobsList` | `Jobs.Runs.Read` | tenantScoped |

## localization

Kernel module; read from dotnet `0.2.0-alpha.19`, kotlin `0.2.0-alpha.19`.

| Method | Path | operationId | Permission | Tenancy |
| --- | --- | --- | --- | --- |
| GET | `/api/v1/localization/resources/{culture}` | `localizationResourcesGet` |  | none |

## mail

Kernel module; read from dotnet `0.2.0-alpha.19`, kotlin `0.2.0-alpha.19`.

No operations.

## settings

Kernel module; read from dotnet `0.2.0-alpha.19`, kotlin `0.2.0-alpha.19`.

| Method | Path | operationId | Permission | Tenancy |
| --- | --- | --- | --- | --- |
| DELETE | `/api/v1/host-settings/{settingName}` | `settingsHostSettingsClear` | `Settings.HostSettings.Manage` | none |
| GET | `/api/v1/host-settings/{settingName}` | `settingsHostSettingsGet` | `Settings.HostSettings.Read` | none |
| PUT | `/api/v1/host-settings/{settingName}` | `settingsHostSettingsSet` | `Settings.HostSettings.Manage` | none |
| GET | `/api/v1/host-settings` | `settingsHostSettingsList` | `Settings.HostSettings.Read` | none |
| DELETE | `/api/v1/settings/{settingName}` | `settingsSettingsClear` | `Settings.Settings.Manage` | tenantScoped |
| GET | `/api/v1/settings/{settingName}` | `settingsSettingsGet` | `Settings.Settings.Read` | tenantScoped |
| PUT | `/api/v1/settings/{settingName}` | `settingsSettingsSet` | `Settings.Settings.Manage` | tenantScoped |
| GET | `/api/v1/settings` | `settingsSettingsList` | `Settings.Settings.Read` | tenantScoped |

## tenants

Kernel module; read from dotnet `0.2.0-alpha.19`, kotlin `0.2.0-alpha.19`.

| Method | Path | operationId | Permission | Tenancy |
| --- | --- | --- | --- | --- |
| POST | `/api/v1/tenants/{tenantId}/actions/reactivate` | `tenantsTenantsReactivate` | `Tenants.Tenants.Suspend` | none |
| POST | `/api/v1/tenants/{tenantId}/actions/suspend` | `tenantsTenantsSuspend` | `Tenants.Tenants.Suspend` | none |
| GET | `/api/v1/tenants/{tenantId}` | `tenantsTenantsGet` | `Tenants.Tenants.Read` | none |
| PATCH | `/api/v1/tenants/{tenantId}` | `tenantsTenantsUpdate` | `Tenants.Tenants.Update` | none |
| GET | `/api/v1/tenants` | `tenantsTenantsList` | `Tenants.Tenants.Read` | none |
| POST | `/api/v1/tenants` | `tenantsTenantsCreate` | `Tenants.Tenants.Create` | none |

## webhooks

Kernel module; read from dotnet `0.2.0-alpha.19`, kotlin `0.2.0-alpha.19`.

| Method | Path | operationId | Permission | Tenancy |
| --- | --- | --- | --- | --- |
| POST | `/api/v1/host-webhook-deliveries/{hostWebhookDeliveryId}/actions/resend` | `webhooksHostDeliveriesResend` | `Webhooks.HostSubscriptions.Manage` | none |
| GET | `/api/v1/host-webhook-deliveries` | `webhooksHostDeliveriesList` | `Webhooks.HostSubscriptions.Manage` | none |
| POST | `/api/v1/host-webhook-subscriptions/{hostWebhookSubscriptionId}/actions/rotate-secret` | `webhooksHostSubscriptionsRotateSecret` | `Webhooks.HostSubscriptions.Manage` | none |
| DELETE | `/api/v1/host-webhook-subscriptions/{hostWebhookSubscriptionId}` | `webhooksHostSubscriptionsDelete` | `Webhooks.HostSubscriptions.Manage` | none |
| GET | `/api/v1/host-webhook-subscriptions` | `webhooksHostSubscriptionsList` | `Webhooks.HostSubscriptions.Manage` | none |
| POST | `/api/v1/host-webhook-subscriptions` | `webhooksHostSubscriptionsCreate` | `Webhooks.HostSubscriptions.Manage` | none |
| POST | `/api/v1/webhook-deliveries/{webhookDeliveryId}/actions/resend` | `webhooksDeliveriesResend` | `Webhooks.Subscriptions.Manage` | tenantScoped |
| GET | `/api/v1/webhook-deliveries` | `webhooksDeliveriesList` | `Webhooks.Subscriptions.Manage` | tenantScoped |
| POST | `/api/v1/webhook-subscriptions/{webhookSubscriptionId}/actions/rotate-secret` | `webhooksSubscriptionsRotateSecret` | `Webhooks.Subscriptions.Manage` | tenantScoped |
| DELETE | `/api/v1/webhook-subscriptions/{webhookSubscriptionId}` | `webhooksSubscriptionsDelete` | `Webhooks.Subscriptions.Manage` | tenantScoped |
| GET | `/api/v1/webhook-subscriptions/{webhookSubscriptionId}` | `webhooksSubscriptionsGet` | `Webhooks.Subscriptions.Manage` | tenantScoped |
| PATCH | `/api/v1/webhook-subscriptions/{webhookSubscriptionId}` | `webhooksSubscriptionsUpdate` | `Webhooks.Subscriptions.Manage` | tenantScoped |
| GET | `/api/v1/webhook-subscriptions` | `webhooksSubscriptionsList` | `Webhooks.Subscriptions.Manage` | tenantScoped |
| POST | `/api/v1/webhook-subscriptions` | `webhooksSubscriptionsCreate` | `Webhooks.Subscriptions.Manage` | tenantScoped |

## parties

Add-on; read from dotnet `0.2.0-alpha.19`, kotlin `0.2.0-alpha.19`.

| Method | Path | operationId | Permission | Tenancy |
| --- | --- | --- | --- | --- |
| DELETE | `/api/v1/companies/{companyId}/addresses/{addressId}` | `partiesCompanyAddressesDelete` | `Parties.Companies.Update` | tenantScoped |
| PATCH | `/api/v1/companies/{companyId}/addresses/{addressId}` | `partiesCompanyAddressesUpdate` | `Parties.Companies.Update` | tenantScoped |
| POST | `/api/v1/companies/{companyId}/addresses` | `partiesCompanyAddressesCreate` | `Parties.Companies.Update` | tenantScoped |
| POST | `/api/v1/companies/{companyId}/deactivate` | `partiesCompaniesDeactivate` | `Parties.Companies.Deactivate` | tenantScoped |
| POST | `/api/v1/companies/{companyId}/erase` | `partiesCompaniesErase` | `Parties.Erase` | tenantScoped |
| GET | `/api/v1/companies/{companyId}/hierarchy` | `partiesCompaniesHierarchy` | `Parties.Memberships.Read` | tenantScoped |
| POST | `/api/v1/companies/{companyId}/reactivate` | `partiesCompaniesReactivate` | `Parties.Companies.Deactivate` | tenantScoped |
| GET | `/api/v1/companies/{companyId}` | `partiesCompaniesGet` | `Parties.Companies.Read` | tenantScoped |
| PATCH | `/api/v1/companies/{companyId}` | `partiesCompaniesUpdate` | `Parties.Companies.Update` | tenantScoped |
| GET | `/api/v1/companies` | `partiesCompaniesList` | `Parties.Companies.Read` | tenantScoped |
| POST | `/api/v1/companies` | `partiesCompaniesCreate` | `Parties.Companies.Create` | tenantScoped |
| GET | `/api/v1/memberships/{membershipId}/direct-reports` | `partiesMembershipsDirectReports` | `Parties.Memberships.Read` | tenantScoped |
| POST | `/api/v1/memberships/{membershipId}/end` | `partiesMembershipsEnd` | `Parties.Memberships.End` | tenantScoped |
| GET | `/api/v1/memberships/{membershipId}/managers` | `partiesMembershipsManagers` | `Parties.Memberships.Read` | tenantScoped |
| POST | `/api/v1/memberships/{membershipId}/reopen` | `partiesMembershipsReopen` | `Parties.Memberships.Update` | tenantScoped |
| GET | `/api/v1/memberships/{membershipId}` | `partiesMembershipsGet` | `Parties.Memberships.Read` | tenantScoped |
| PATCH | `/api/v1/memberships/{membershipId}` | `partiesMembershipsUpdate` | `Parties.Memberships.Update` | tenantScoped |
| GET | `/api/v1/memberships` | `partiesMembershipsList` | `Parties.Memberships.Read` | tenantScoped |
| POST | `/api/v1/memberships` | `partiesMembershipsCreate` | `Parties.Memberships.Create` | tenantScoped |
| POST | `/api/v1/people/{personId}/deactivate` | `partiesPeopleDeactivate` | `Parties.People.Deactivate` | tenantScoped |
| POST | `/api/v1/people/{personId}/erase` | `partiesPeopleErase` | `Parties.Erase` | tenantScoped |
| POST | `/api/v1/people/{personId}/reactivate` | `partiesPeopleReactivate` | `Parties.People.Deactivate` | tenantScoped |
| GET | `/api/v1/people/{personId}` | `partiesPeopleGet` | `Parties.People.Read` | tenantScoped |
| PATCH | `/api/v1/people/{personId}` | `partiesPeopleUpdate` | `Parties.People.Update` | tenantScoped |
| GET | `/api/v1/people` | `partiesPeopleList` | `Parties.People.Read` | tenantScoped |
| POST | `/api/v1/people` | `partiesPeopleCreate` | `Parties.People.Create` | tenantScoped |
| POST | `/api/v1/relationship-names/{relationshipNameId}/deactivate` | `partiesRelationshipNamesDeactivate` | `Parties.RelationshipNames.Manage` | tenantScoped |
| POST | `/api/v1/relationship-names/{relationshipNameId}/reactivate` | `partiesRelationshipNamesReactivate` | `Parties.RelationshipNames.Manage` | tenantScoped |
| GET | `/api/v1/relationship-names/{relationshipNameId}` | `partiesRelationshipNamesGet` | `Parties.Memberships.Read` | tenantScoped |
| PATCH | `/api/v1/relationship-names/{relationshipNameId}` | `partiesRelationshipNamesUpdate` | `Parties.RelationshipNames.Manage` | tenantScoped |
| POST | `/api/v1/relationship-names/starting-set` | `partiesRelationshipNamesSeed` | `Parties.RelationshipNames.Manage` | tenantScoped |
| GET | `/api/v1/relationship-names` | `partiesRelationshipNamesList` | `Parties.Memberships.Read` | tenantScoped |
| POST | `/api/v1/relationship-names` | `partiesRelationshipNamesCreate` | `Parties.RelationshipNames.Manage` | tenantScoped |

## invoicing

Add-on; read from dotnet `0.2.0-alpha.19`, kotlin `0.2.0-alpha.19`.

| Method | Path | operationId | Permission | Tenancy |
| --- | --- | --- | --- | --- |
| POST | `/api/v1/customer-groups/{customerGroupId}/deactivate` | `invoicingCustomerGroupsDeactivate` | `Invoicing.Catalog.Manage` | tenantScoped |
| POST | `/api/v1/customer-groups/{customerGroupId}/reactivate` | `invoicingCustomerGroupsReactivate` | `Invoicing.Catalog.Manage` | tenantScoped |
| GET | `/api/v1/customer-groups/{customerGroupId}` | `invoicingCustomerGroupsGet` | `Invoicing.Catalog.Read` | tenantScoped |
| PATCH | `/api/v1/customer-groups/{customerGroupId}` | `invoicingCustomerGroupsUpdate` | `Invoicing.Catalog.Manage` | tenantScoped |
| GET | `/api/v1/customer-groups` | `invoicingCustomerGroupsList` | `Invoicing.Catalog.Read` | tenantScoped |
| POST | `/api/v1/customer-groups` | `invoicingCustomerGroupsCreate` | `Invoicing.Catalog.Manage` | tenantScoped |
| GET | `/api/v1/customers/{customerCompanyId}/invoicing-settings` | `invoicingCustomerSettingsGet` | `Invoicing.Catalog.Read` | tenantScoped |
| PUT | `/api/v1/customers/{customerCompanyId}/invoicing-settings` | `invoicingCustomerSettingsPut` | `Invoicing.Catalog.Manage` | tenantScoped |
| POST | `/api/v1/invoices/{invoiceId}/confirm` | `invoicingInvoicesConfirm` | `Invoicing.Invoices.Confirm` | tenantScoped |
| POST | `/api/v1/invoices/{invoiceId}/duplicate` | `invoicingInvoicesDuplicate` | `Invoicing.Invoices.Create` | tenantScoped |
| DELETE | `/api/v1/invoices/{invoiceId}/lines/{lineId}` | `invoicingInvoiceLinesDelete` | `Invoicing.Invoices.Update` | tenantScoped |
| PATCH | `/api/v1/invoices/{invoiceId}/lines/{lineId}` | `invoicingInvoiceLinesUpdate` | `Invoicing.Invoices.Update` | tenantScoped |
| POST | `/api/v1/invoices/{invoiceId}/lines` | `invoicingInvoiceLinesCreate` | `Invoicing.Invoices.Update` | tenantScoped |
| GET | `/api/v1/invoices/{invoiceId}/preview` | `invoicingInvoicesPreview` | `Invoicing.Invoices.Read` | tenantScoped |
| GET | `/api/v1/invoices/{invoiceId}/price` | `invoicingInvoicePrice` | `Invoicing.Invoices.Read` | tenantScoped |
| POST | `/api/v1/invoices/{invoiceId}/print-link` | `invoicingInvoicesPrintLinkCreate` | `Invoicing.Invoices.Read` | tenantScoped |
| GET | `/api/v1/invoices/{invoiceId}/print` | `invoicingInvoicesPrint` | `Invoicing.Invoices.Read` | tenantScoped |
| DELETE | `/api/v1/invoices/{invoiceId}` | `invoicingInvoicesDelete` | `Invoicing.Invoices.Delete` | tenantScoped |
| GET | `/api/v1/invoices/{invoiceId}` | `invoicingInvoicesGet` | `Invoicing.Invoices.Read` | tenantScoped |
| PATCH | `/api/v1/invoices/{invoiceId}` | `invoicingInvoicesUpdate` | `Invoicing.Invoices.Update` | tenantScoped |
| GET | `/api/v1/invoices` | `invoicingInvoicesList` | `Invoicing.Invoices.Read` | tenantScoped |
| POST | `/api/v1/invoices` | `invoicingInvoicesCreate` | `Invoicing.Invoices.Create` | tenantScoped |
| POST | `/api/v1/price-lists/{priceListId}/deactivate` | `invoicingPriceListsDeactivate` | `Invoicing.Catalog.Manage` | tenantScoped |
| GET | `/api/v1/price-lists/{priceListId}/prices` | `invoicingProductPricesList` | `Invoicing.Catalog.Read` | tenantScoped |
| POST | `/api/v1/price-lists/{priceListId}/prices` | `invoicingProductPricesCreate` | `Invoicing.Catalog.Manage` | tenantScoped |
| POST | `/api/v1/price-lists/{priceListId}/reactivate` | `invoicingPriceListsReactivate` | `Invoicing.Catalog.Manage` | tenantScoped |
| DELETE | `/api/v1/price-lists/{priceListId}` | `invoicingPriceListsDelete` | `Invoicing.Catalog.Manage` | tenantScoped |
| GET | `/api/v1/price-lists/{priceListId}` | `invoicingPriceListsGet` | `Invoicing.Catalog.Read` | tenantScoped |
| PATCH | `/api/v1/price-lists/{priceListId}` | `invoicingPriceListsUpdate` | `Invoicing.Catalog.Manage` | tenantScoped |
| GET | `/api/v1/price-lists` | `invoicingPriceListsList` | `Invoicing.Catalog.Read` | tenantScoped |
| POST | `/api/v1/price-lists` | `invoicingPriceListsCreate` | `Invoicing.Catalog.Manage` | tenantScoped |
| DELETE | `/api/v1/prices/{priceId}` | `invoicingProductPricesDelete` | `Invoicing.Catalog.Manage` | tenantScoped |
| PATCH | `/api/v1/prices/{priceId}` | `invoicingProductPricesUpdate` | `Invoicing.Catalog.Manage` | tenantScoped |
| GET | `/api/v1/print/{token}` | `invoicingPrintLinksOpen` |  | none |
| POST | `/api/v1/products/{productId}/deactivate` | `invoicingProductsDeactivate` | `Invoicing.Catalog.Manage` | tenantScoped |
| POST | `/api/v1/products/{productId}/reactivate` | `invoicingProductsReactivate` | `Invoicing.Catalog.Manage` | tenantScoped |
| GET | `/api/v1/products/{productId}` | `invoicingProductsGet` | `Invoicing.Catalog.Read` | tenantScoped |
| PATCH | `/api/v1/products/{productId}` | `invoicingProductsUpdate` | `Invoicing.Catalog.Manage` | tenantScoped |
| GET | `/api/v1/products` | `invoicingProductsList` | `Invoicing.Catalog.Read` | tenantScoped |
| POST | `/api/v1/products` | `invoicingProductsCreate` | `Invoicing.Catalog.Manage` | tenantScoped |
| POST | `/api/v1/sellers/{sellerId}/bank-accounts/{accountId}/make-default` | `invoicingSellerBankAccountsMakeDefault` | `Invoicing.Sellers.Manage` | tenantScoped |
| POST | `/api/v1/sellers/{sellerId}/bank-accounts` | `invoicingSellerBankAccountsCreate` | `Invoicing.Sellers.Manage` | tenantScoped |
| POST | `/api/v1/sellers/{sellerId}/deactivate` | `invoicingSellersDeactivate` | `Invoicing.Sellers.Manage` | tenantScoped |
| POST | `/api/v1/sellers/{sellerId}/reactivate` | `invoicingSellersReactivate` | `Invoicing.Sellers.Manage` | tenantScoped |
| POST | `/api/v1/sellers/{sellerId}/series` | `invoicingSellerSeriesCreate` | `Invoicing.Sellers.Manage` | tenantScoped |
| GET | `/api/v1/sellers/{sellerId}` | `invoicingSellersGet` | `Invoicing.Catalog.Read` | tenantScoped |
| PATCH | `/api/v1/sellers/{sellerId}` | `invoicingSellersUpdate` | `Invoicing.Sellers.Manage` | tenantScoped |
| GET | `/api/v1/sellers` | `invoicingSellersList` | `Invoicing.Catalog.Read` | tenantScoped |
| POST | `/api/v1/sellers` | `invoicingSellersCreate` | `Invoicing.Sellers.Manage` | tenantScoped |
| POST | `/api/v1/tax-rates/{taxRateId}/deactivate` | `invoicingTaxRatesDeactivate` | `Invoicing.Catalog.Manage` | tenantScoped |
| POST | `/api/v1/tax-rates/{taxRateId}/reactivate` | `invoicingTaxRatesReactivate` | `Invoicing.Catalog.Manage` | tenantScoped |
| GET | `/api/v1/tax-rates/{taxRateId}` | `invoicingTaxRatesGet` | `Invoicing.Catalog.Read` | tenantScoped |
| PATCH | `/api/v1/tax-rates/{taxRateId}` | `invoicingTaxRatesUpdate` | `Invoicing.Catalog.Manage` | tenantScoped |
| GET | `/api/v1/tax-rates` | `invoicingTaxRatesList` | `Invoicing.Catalog.Read` | tenantScoped |
| POST | `/api/v1/tax-rates` | `invoicingTaxRatesCreate` | `Invoicing.Catalog.Manage` | tenantScoped |
| POST | `/api/v1/units/{unitId}/deactivate` | `invoicingUnitsDeactivate` | `Invoicing.Catalog.Manage` | tenantScoped |
| POST | `/api/v1/units/{unitId}/reactivate` | `invoicingUnitsReactivate` | `Invoicing.Catalog.Manage` | tenantScoped |
| GET | `/api/v1/units/{unitId}` | `invoicingUnitsGet` | `Invoicing.Catalog.Read` | tenantScoped |
| PATCH | `/api/v1/units/{unitId}` | `invoicingUnitsUpdate` | `Invoicing.Catalog.Manage` | tenantScoped |
| GET | `/api/v1/units` | `invoicingUnitsList` | `Invoicing.Catalog.Read` | tenantScoped |
| POST | `/api/v1/units` | `invoicingUnitsCreate` | `Invoicing.Catalog.Manage` | tenantScoped |

## rates

Add-on; read from dotnet `0.2.0-alpha.19`, kotlin `0.2.0-alpha.19`.

| Method | Path | operationId | Permission | Tenancy |
| --- | --- | --- | --- | --- |
| GET | `/api/v1/exchange-rates/on/{date}` | `ratesExchangeRatesOnDate` | `Rates.Rates.Read` | tenantScoped |
| GET | `/api/v1/exchange-rates` | `ratesExchangeRatesList` | `Rates.Rates.Read` | tenantScoped |

## party-checks

Add-on; read from dotnet `0.2.0-alpha.19`, kotlin `0.2.0-alpha.19`.

| Method | Path | operationId | Permission | Tenancy |
| --- | --- | --- | --- | --- |
| GET | `/api/v1/companies/{companyId}/party-checks` | `partyChecksCompaniesGet` | `PartyChecks.Checks.Read` | tenantScoped |
| POST | `/api/v1/companies/{companyId}/party-checks` | `partyChecksCompaniesCheck` | `PartyChecks.Checks.Run` | tenantScoped |
| GET | `/api/v1/party-checks` | `partyChecksList` | `PartyChecks.Checks.Read` | tenantScoped |

## approvals

Add-on; read from dotnet `0.2.0-alpha.19`, kotlin `0.2.0-alpha.19`.

| Method | Path | operationId | Permission | Tenancy |
| --- | --- | --- | --- | --- |
| DELETE | `/api/v1/approvals/delegations/{delegationId}` | `approvalsDelegationsDelete` |  | tenantScoped |
| GET | `/api/v1/approvals/delegations` | `approvalsDelegationsList` |  | tenantScoped |
| POST | `/api/v1/approvals/delegations` | `approvalsDelegationsCreate` |  | tenantScoped |
| GET | `/api/v1/approvals/flows` | `approvalsFlowsList` | `Approvals.Flows.Read` | tenantScoped |
| GET | `/api/v1/approvals/inbox` | `approvalsInboxList` |  | tenantScoped |
| POST | `/api/v1/approvals/requests/{requestId}/actions/decide` | `approvalsRequestsDecide` |  | tenantScoped |
| POST | `/api/v1/approvals/requests/{requestId}/actions/withdraw` | `approvalsRequestsWithdraw` |  | tenantScoped |
| GET | `/api/v1/approvals/requests/{requestId}` | `approvalsRequestsGet` |  | tenantScoped |
| GET | `/api/v1/approvals/requests` | `approvalsRequestsList` |  | tenantScoped |
| POST | `/api/v1/approvals/requests` | `approvalsRequestsSubmit` | `Approvals.Requests.Submit` | tenantScoped |

## payments

Add-on; read from dotnet `0.2.0-alpha.19`, kotlin `0.2.0-alpha.19`.

| Method | Path | operationId | Permission | Tenancy |
| --- | --- | --- | --- | --- |
| GET | `/api/v1/payment-balances/{invoiceId}` | `paymentsBalancesGet` | `Payments.Payments.Read` | tenantScoped |
| GET | `/api/v1/payment-balances` | `paymentsBalancesList` | `Payments.Payments.Read` | tenantScoped |
| POST | `/api/v1/payments/{paymentId}/actions/reverse` | `paymentsPaymentsReverse` | `Payments.Payments.Reverse` | tenantScoped |
| POST | `/api/v1/payments/{paymentId}/refunds` | `paymentsPaymentsRefund` | `Payments.Payments.Refund` | tenantScoped |
| GET | `/api/v1/payments/{paymentId}` | `paymentsPaymentsGet` | `Payments.Payments.Read` | tenantScoped |
| GET | `/api/v1/payments` | `paymentsPaymentsList` | `Payments.Payments.Read` | tenantScoped |
| POST | `/api/v1/payments` | `paymentsPaymentsRecord` | `Payments.Payments.Record` | tenantScoped |

## crm

Add-on; read from dotnet `0.2.0-alpha.19`.

| Method | Path | operationId | Permission | Tenancy |
| --- | --- | --- | --- | --- |
| POST | `/api/v1/crm/activities/{activityId}/actions/set-done` | `crmActivitiesSetDone` | `Crm.Activities.Update` | tenantScoped |
| PUT | `/api/v1/crm/activities/{activityId}/links` | `crmActivitiesSetLinks` | `Crm.Activities.Update` | tenantScoped |
| DELETE | `/api/v1/crm/activities/{activityId}` | `crmActivitiesDelete` | `Crm.Activities.Update` | tenantScoped |
| GET | `/api/v1/crm/activities/{activityId}` | `crmActivitiesGet` | `Crm.Activities.Read` | tenantScoped |
| PATCH | `/api/v1/crm/activities/{activityId}` | `crmActivitiesUpdate` | `Crm.Activities.Update` | tenantScoped |
| GET | `/api/v1/crm/activities` | `crmActivitiesList` | `Crm.Activities.Read` | tenantScoped |
| POST | `/api/v1/crm/activities` | `crmActivitiesCreate` | `Crm.Activities.Create` | tenantScoped |
| POST | `/api/v1/crm/consent/actions/withdraw` | `crmConsentWithdraw` | `Crm.Consent.Manage` | tenantScoped |
| GET | `/api/v1/crm/consent` | `crmConsentList` | `Crm.Consent.Read` | tenantScoped |
| POST | `/api/v1/crm/consent` | `crmConsentRecord` | `Crm.Consent.Manage` | tenantScoped |
| GET | `/api/v1/crm/email-templates/{templateId}` | `crmEmailTemplatesGet` | `Crm.Email.Send` | tenantScoped |
| PATCH | `/api/v1/crm/email-templates/{templateId}` | `crmEmailTemplatesUpdate` | `Crm.Email.Templates.Manage` | tenantScoped |
| GET | `/api/v1/crm/email-templates` | `crmEmailTemplatesList` | `Crm.Email.Send` | tenantScoped |
| POST | `/api/v1/crm/email-templates` | `crmEmailTemplatesCreate` | `Crm.Email.Templates.Manage` | tenantScoped |
| GET | `/api/v1/crm/emails/{messageId}` | `crmEmailsGet` | `Crm.Email.Read` | tenantScoped |
| POST | `/api/v1/crm/emails` | `crmEmailsSend` | `Crm.Email.Send` | tenantScoped |
| POST | `/api/v1/crm/leads/{leadId}/actions/convert` | `crmLeadsConvert` | `Crm.Leads.Convert` | tenantScoped |
| POST | `/api/v1/crm/leads/{leadId}/actions/erase` | `crmLeadsErase` | `Crm.Erase` | tenantScoped |
| POST | `/api/v1/crm/leads/{leadId}/actions/merge` | `crmLeadsMerge` | `Crm.Leads.Merge` | tenantScoped |
| POST | `/api/v1/crm/leads/{leadId}/actions/set-status` | `crmLeadsSetStatus` | `Crm.Leads.Update` | tenantScoped |
| GET | `/api/v1/crm/leads/{leadId}/history` | `crmLeadsHistory` | `Crm.Leads.Read` | tenantScoped |
| GET | `/api/v1/crm/leads/{leadId}/score` | `crmLeadsScore` | `Crm.Leads.Read` | tenantScoped |
| GET | `/api/v1/crm/leads/{leadId}` | `crmLeadsGet` | `Crm.Leads.Read` | tenantScoped |
| PATCH | `/api/v1/crm/leads/{leadId}` | `crmLeadsUpdate` | `Crm.Leads.Update` | tenantScoped |
| POST | `/api/v1/crm/leads/actions/import-check` | `crmLeadsImportCheck` | `Crm.Leads.Import` | tenantScoped |
| POST | `/api/v1/crm/leads/actions/import` | `crmLeadsImport` | `Crm.Leads.Import` | tenantScoped |
| GET | `/api/v1/crm/leads` | `crmLeadsList` | `Crm.Leads.Read` | tenantScoped |
| POST | `/api/v1/crm/leads` | `crmLeadsCreate` | `Crm.Leads.Create` | tenantScoped |
| POST | `/api/v1/crm/mail/review/{messageId}/actions/ignore` | `crmMailReviewIgnore` | `Crm.Activities.Update` | tenantScoped |
| POST | `/api/v1/crm/mail/review/{messageId}/actions/link` | `crmMailReviewLink` | `Crm.Activities.Create` | tenantScoped |
| GET | `/api/v1/crm/mail/review` | `crmMailReviewList` | `Crm.Email.Read` | tenantScoped |
| GET | `/api/v1/crm/mail/threads/{threadId}` | `crmMailThreadsGet` | `Crm.Email.Read` | tenantScoped |
| DELETE | `/api/v1/crm/mailboxes/{mailboxId}` | `crmMailboxesRemove` | `Crm.Mailboxes.Manage` | tenantScoped |
| GET | `/api/v1/crm/mailboxes/{mailboxId}` | `crmMailboxesGet` | `Crm.Mailboxes.Manage` | tenantScoped |
| PATCH | `/api/v1/crm/mailboxes/{mailboxId}` | `crmMailboxesUpdate` | `Crm.Mailboxes.Manage` | tenantScoped |
| GET | `/api/v1/crm/mailboxes` | `crmMailboxesList` | `Crm.Mailboxes.Manage` | tenantScoped |
| POST | `/api/v1/crm/mailboxes` | `crmMailboxesCreate` | `Crm.Mailboxes.Manage` | tenantScoped |
| POST | `/api/v1/crm/opportunities/{opportunityId}/actions/erase` | `crmOpportunitiesErase` | `Crm.Erase` | tenantScoped |
| POST | `/api/v1/crm/opportunities/{opportunityId}/actions/set-stage` | `crmOpportunitiesSetStage` | `Crm.Opportunities.Update` | tenantScoped |
| PUT | `/api/v1/crm/opportunities/{opportunityId}/contacts` | `crmOpportunitiesSetContacts` | `Crm.Opportunities.Update` | tenantScoped |
| PUT | `/api/v1/crm/opportunities/{opportunityId}/documents` | `crmOpportunitiesSetDocuments` | `Crm.Opportunities.Update` | tenantScoped |
| GET | `/api/v1/crm/opportunities/{opportunityId}/history` | `crmOpportunitiesHistory` | `Crm.Opportunities.Read` | tenantScoped |
| GET | `/api/v1/crm/opportunities/{opportunityId}` | `crmOpportunitiesGet` | `Crm.Opportunities.Read` | tenantScoped |
| PATCH | `/api/v1/crm/opportunities/{opportunityId}` | `crmOpportunitiesUpdate` | `Crm.Opportunities.Update` | tenantScoped |
| GET | `/api/v1/crm/opportunities` | `crmOpportunitiesList` | `Crm.Opportunities.Read` | tenantScoped |
| POST | `/api/v1/crm/opportunities` | `crmOpportunitiesCreate` | `Crm.Opportunities.Create` | tenantScoped |
| PATCH | `/api/v1/crm/option-values/{optionId}` | `crmOptionsUpdate` | `Crm.Options.Manage` | tenantScoped |
| GET | `/api/v1/crm/options/{kind}` | `crmOptionsList` |  | tenantScoped |
| POST | `/api/v1/crm/options/{kind}` | `crmOptionsCreate` | `Crm.Options.Manage` | tenantScoped |
| PATCH | `/api/v1/crm/pipeline-stages/{stageId}` | `crmPipelineStagesUpdate` | `Crm.Pipelines.Manage` | tenantScoped |
| POST | `/api/v1/crm/pipelines/{pipelineId}/stages` | `crmPipelineStagesCreate` | `Crm.Pipelines.Manage` | tenantScoped |
| PATCH | `/api/v1/crm/pipelines/{pipelineId}` | `crmPipelinesUpdate` | `Crm.Pipelines.Manage` | tenantScoped |
| GET | `/api/v1/crm/pipelines` | `crmPipelinesList` | `Crm.Opportunities.Read` | tenantScoped |
| POST | `/api/v1/crm/pipelines` | `crmPipelinesCreate` | `Crm.Pipelines.Manage` | tenantScoped |
| POST | `/api/v1/crm/profiles/{partyKind}/{partyId}/actions/set-owner` | `crmProfilesSetOwner` | `Crm.Profiles.Update` | tenantScoped |
| POST | `/api/v1/crm/profiles/{partyKind}/{partyId}/actions/set-stage` | `crmProfilesSetStage` | `Crm.Profiles.Update` | tenantScoped |
| GET | `/api/v1/crm/profiles/{partyKind}/{partyId}/stage-changes` | `crmProfilesStageChanges` | `Crm.Profiles.Read` | tenantScoped |
| GET | `/api/v1/crm/profiles/{partyKind}/{partyId}` | `crmProfilesGet` | `Crm.Profiles.Read` | tenantScoped |
| GET | `/api/v1/crm/reports/activity` | `crmReportsActivity` | `Crm.Reports.Read` | tenantScoped |
| GET | `/api/v1/crm/reports/conversion-by-source` | `crmReportsConversionBySource` | `Crm.Reports.Read` | tenantScoped |
| GET | `/api/v1/crm/reports/lifecycle-funnel` | `crmReportsLifecycleFunnel` | `Crm.Reports.Read` | tenantScoped |
| GET | `/api/v1/crm/reports/pipeline` | `crmReportsPipeline` | `Crm.Reports.Read` | tenantScoped |
| GET | `/api/v1/crm/reports/sales` | `crmReportsSales` | `Crm.Reports.Read` | tenantScoped |
| GET | `/api/v1/crm/reports/stale-deals` | `crmReportsStaleDeals` | `Crm.Reports.Read` | tenantScoped |
| GET | `/api/v1/crm/rules/{ruleId}` | `crmRulesGet` | `Crm.Rules.Manage` | tenantScoped |
| PATCH | `/api/v1/crm/rules/{ruleId}` | `crmRulesUpdate` | `Crm.Rules.Manage` | tenantScoped |
| GET | `/api/v1/crm/rules` | `crmRulesList` | `Crm.Rules.Manage` | tenantScoped |
| POST | `/api/v1/crm/rules` | `crmRulesCreate` | `Crm.Rules.Manage` | tenantScoped |
| GET | `/api/v1/crm/signals/{signalId}` | `crmSignalsGet` | `Crm.Signals.Read` | tenantScoped |
| GET | `/api/v1/crm/signals` | `crmSignalsList` | `Crm.Signals.Read` | tenantScoped |
| POST | `/api/v1/crm/signals` | `crmSignalsRecord` | `Crm.Signals.Record` | tenantScoped |
| DELETE | `/api/v1/crm/suppressions/{suppressionId}` | `crmSuppressionsRemove` | `Crm.Consent.Manage` | tenantScoped |
| GET | `/api/v1/crm/suppressions` | `crmSuppressionsList` | `Crm.Consent.Read` | tenantScoped |
| POST | `/api/v1/crm/suppressions` | `crmSuppressionsAdd` | `Crm.Email.Send` | tenantScoped |
| DELETE | `/api/v1/crm/tags/{recordKind}/{recordId}` | `crmTagsRemove` | `Crm.Profiles.Update` | tenantScoped |
| GET | `/api/v1/crm/tags/{recordKind}/{recordId}` | `crmTagsGet` | `Crm.Profiles.Read` | tenantScoped |
| POST | `/api/v1/crm/tags/{recordKind}/{recordId}` | `crmTagsAdd` | `Crm.Profiles.Update` | tenantScoped |
| GET | `/api/v1/crm/tags` | `crmTagsList` | `Crm.Profiles.Read` | tenantScoped |
| GET | `/api/v1/crm/timeline` | `crmTimelineList` | `Crm.Activities.Read` | tenantScoped |

## helpdesk

Add-on; read from dotnet `0.2.0-alpha.19`.

| Method | Path | operationId | Permission | Tenancy |
| --- | --- | --- | --- | --- |
| GET | `/api/v1/helpdesk/article-categories/{categoryId}` | `helpdeskArticleCategoriesGet` |  | tenantScoped |
| PATCH | `/api/v1/helpdesk/article-categories/{categoryId}` | `helpdeskArticleCategoriesUpdate` | `Helpdesk.Articles.Manage` | tenantScoped |
| GET | `/api/v1/helpdesk/article-categories` | `helpdeskArticleCategoriesList` |  | tenantScoped |
| POST | `/api/v1/helpdesk/article-categories` | `helpdeskArticleCategoriesCreate` | `Helpdesk.Articles.Manage` | tenantScoped |
| POST | `/api/v1/helpdesk/articles/{articleId}/actions/opened` | `helpdeskArticlesOpened` |  | tenantScoped |
| POST | `/api/v1/helpdesk/articles/{articleId}/actions/publish` | `helpdeskArticlesPublish` | `Helpdesk.Articles.Manage` | tenantScoped |
| POST | `/api/v1/helpdesk/articles/{articleId}/actions/rate` | `helpdeskArticlesRate` |  | tenantScoped |
| POST | `/api/v1/helpdesk/articles/{articleId}/actions/unpublish` | `helpdeskArticlesUnpublish` | `Helpdesk.Articles.Manage` | tenantScoped |
| GET | `/api/v1/helpdesk/articles/{articleId}/versions/{versionId}` | `helpdeskArticlesVersionGet` | `Helpdesk.Articles.Manage` | tenantScoped |
| GET | `/api/v1/helpdesk/articles/{articleId}/versions` | `helpdeskArticlesVersions` | `Helpdesk.Articles.Manage` | tenantScoped |
| GET | `/api/v1/helpdesk/articles/{articleId}` | `helpdeskArticlesGet` |  | tenantScoped |
| PATCH | `/api/v1/helpdesk/articles/{articleId}` | `helpdeskArticlesUpdate` | `Helpdesk.Articles.Manage` | tenantScoped |
| GET | `/api/v1/helpdesk/articles/by-slug/{language}/{slug}` | `helpdeskArticlesGetBySlug` |  | tenantScoped |
| GET | `/api/v1/helpdesk/articles/suggestions` | `helpdeskArticlesSuggest` |  | tenantScoped |
| GET | `/api/v1/helpdesk/articles` | `helpdeskArticlesList` |  | tenantScoped |
| POST | `/api/v1/helpdesk/articles` | `helpdeskArticlesCreate` | `Helpdesk.Articles.Manage` | tenantScoped |
| DELETE | `/api/v1/helpdesk/blocked-senders/{senderId}` | `helpdeskBlockedSendersDelete` | `Helpdesk.Tickets.Update` | tenantScoped |
| GET | `/api/v1/helpdesk/blocked-senders` | `helpdeskBlockedSendersList` | `Helpdesk.Tickets.Read` | tenantScoped |
| POST | `/api/v1/helpdesk/blocked-senders` | `helpdeskBlockedSendersCreate` | `Helpdesk.Tickets.Update` | tenantScoped |
| DELETE | `/api/v1/helpdesk/mailboxes/{mailboxId}` | `helpdeskMailboxesRemove` | `Helpdesk.Mailboxes.Manage` | tenantScoped |
| GET | `/api/v1/helpdesk/mailboxes/{mailboxId}` | `helpdeskMailboxesGet` | `Helpdesk.Mailboxes.Manage` | tenantScoped |
| PATCH | `/api/v1/helpdesk/mailboxes/{mailboxId}` | `helpdeskMailboxesUpdate` | `Helpdesk.Mailboxes.Manage` | tenantScoped |
| GET | `/api/v1/helpdesk/mailboxes` | `helpdeskMailboxesList` | `Helpdesk.Mailboxes.Manage` | tenantScoped |
| POST | `/api/v1/helpdesk/mailboxes` | `helpdeskMailboxesCreate` | `Helpdesk.Mailboxes.Manage` | tenantScoped |
| PATCH | `/api/v1/helpdesk/option-values/{optionId}` | `helpdeskOptionsUpdate` | `Helpdesk.Options.Manage` | tenantScoped |
| GET | `/api/v1/helpdesk/options/{kind}` | `helpdeskOptionsList` |  | tenantScoped |
| POST | `/api/v1/helpdesk/options/{kind}` | `helpdeskOptionsCreate` | `Helpdesk.Options.Manage` | tenantScoped |
| POST | `/api/v1/helpdesk/portal/tickets/{ticketId}/actions/solve` | `helpdeskPortalTicketsSolve` | `Helpdesk.Requester` | tenantScoped |
| GET | `/api/v1/helpdesk/portal/tickets/{ticketId}/messages` | `helpdeskPortalTicketsMessages` | `Helpdesk.Requester` | tenantScoped |
| POST | `/api/v1/helpdesk/portal/tickets/{ticketId}/messages` | `helpdeskPortalTicketsAnswer` | `Helpdesk.Requester` | tenantScoped |
| GET | `/api/v1/helpdesk/portal/tickets/{ticketId}` | `helpdeskPortalTicketsGet` | `Helpdesk.Requester` | tenantScoped |
| GET | `/api/v1/helpdesk/portal/tickets` | `helpdeskPortalTicketsList` | `Helpdesk.Requester` | tenantScoped |
| POST | `/api/v1/helpdesk/portal/tickets` | `helpdeskPortalTicketsOpen` | `Helpdesk.Requester` | tenantScoped |
| GET | `/api/v1/helpdesk/reports/backlog` | `helpdeskReportsBacklog` | `Helpdesk.Reports.Read` | tenantScoped |
| GET | `/api/v1/helpdesk/reports/due` | `helpdeskReportsDue` | `Helpdesk.Reports.Read` | tenantScoped |
| GET | `/api/v1/helpdesk/reports/satisfaction` | `helpdeskReportsSatisfaction` | `Helpdesk.Reports.Read` | tenantScoped |
| GET | `/api/v1/helpdesk/reports/time` | `helpdeskReportsTime` | `Helpdesk.Reports.Read` | tenantScoped |
| GET | `/api/v1/helpdesk/reports/times` | `helpdeskReportsTimes` | `Helpdesk.Reports.Read` | tenantScoped |
| GET | `/api/v1/helpdesk/reports/volume` | `helpdeskReportsVolume` | `Helpdesk.Reports.Read` | tenantScoped |
| GET | `/api/v1/helpdesk/saved-replies/{replyId}` | `helpdeskSavedRepliesGet` | `Helpdesk.Tickets.Read` | tenantScoped |
| PATCH | `/api/v1/helpdesk/saved-replies/{replyId}` | `helpdeskSavedRepliesUpdate` | `Helpdesk.Replies.Manage` | tenantScoped |
| GET | `/api/v1/helpdesk/saved-replies` | `helpdeskSavedRepliesList` | `Helpdesk.Tickets.Read` | tenantScoped |
| POST | `/api/v1/helpdesk/saved-replies` | `helpdeskSavedRepliesCreate` | `Helpdesk.Replies.Manage` | tenantScoped |
| DELETE | `/api/v1/helpdesk/support-addresses/{addressId}` | `helpdeskSupportAddressesDelete` | `Helpdesk.Teams.Manage` | tenantScoped |
| GET | `/api/v1/helpdesk/support-addresses` | `helpdeskSupportAddressesList` | `Helpdesk.Teams.Manage` | tenantScoped |
| POST | `/api/v1/helpdesk/support-addresses` | `helpdeskSupportAddressesCreate` | `Helpdesk.Teams.Manage` | tenantScoped |
| POST | `/api/v1/helpdesk/teams/{teamId}/actions/set-my-away` | `helpdeskTeamsSetMyAway` | `Helpdesk.Tickets.Update` | tenantScoped |
| POST | `/api/v1/helpdesk/teams/{teamId}/members/{userId}/actions/set-away` | `helpdeskTeamsSetAway` | `Helpdesk.Teams.Manage` | tenantScoped |
| DELETE | `/api/v1/helpdesk/teams/{teamId}/members/{userId}` | `helpdeskTeamsRemoveMember` | `Helpdesk.Teams.Manage` | tenantScoped |
| POST | `/api/v1/helpdesk/teams/{teamId}/members` | `helpdeskTeamsAddMember` | `Helpdesk.Teams.Manage` | tenantScoped |
| GET | `/api/v1/helpdesk/teams/{teamId}` | `helpdeskTeamsGet` | `Helpdesk.Teams` | tenantScoped |
| PATCH | `/api/v1/helpdesk/teams/{teamId}` | `helpdeskTeamsUpdate` | `Helpdesk.Teams.Manage` | tenantScoped |
| GET | `/api/v1/helpdesk/teams` | `helpdeskTeamsList` | `Helpdesk.Teams` | tenantScoped |
| POST | `/api/v1/helpdesk/teams` | `helpdeskTeamsCreate` | `Helpdesk.Teams.Manage` | tenantScoped |
| POST | `/api/v1/helpdesk/tickets/{ticketId}/actions/erase` | `helpdeskTicketsErase` | `Helpdesk.Erase` | tenantScoped |
| POST | `/api/v1/helpdesk/tickets/{ticketId}/actions/mark-spam` | `helpdeskTicketsMarkSpam` | `Helpdesk.Tickets.Update` | tenantScoped |
| POST | `/api/v1/helpdesk/tickets/{ticketId}/actions/merge` | `helpdeskTicketsMerge` | `Helpdesk.Tickets.Merge` | tenantScoped |
| POST | `/api/v1/helpdesk/tickets/{ticketId}/actions/set-status` | `helpdeskTicketsSetStatus` | `Helpdesk.Tickets.Update` | tenantScoped |
| GET | `/api/v1/helpdesk/tickets/{ticketId}/article-suggestions` | `helpdeskTicketsArticleSuggestions` | `Helpdesk.Tickets.Read` | tenantScoped |
| GET | `/api/v1/helpdesk/tickets/{ticketId}/history` | `helpdeskTicketsHistory` | `Helpdesk.Tickets.Read` | tenantScoped |
| DELETE | `/api/v1/helpdesk/tickets/{ticketId}/links/{linkId}` | `helpdeskTicketsLinksDelete` | `Helpdesk.Tickets.Update` | tenantScoped |
| GET | `/api/v1/helpdesk/tickets/{ticketId}/links` | `helpdeskTicketsLinks` | `Helpdesk.Tickets.Read` | tenantScoped |
| POST | `/api/v1/helpdesk/tickets/{ticketId}/links` | `helpdeskTicketsLinksCreate` | `Helpdesk.Tickets.Update` | tenantScoped |
| GET | `/api/v1/helpdesk/tickets/{ticketId}/messages` | `helpdeskTicketsMessages` | `Helpdesk.Tickets.Read` | tenantScoped |
| POST | `/api/v1/helpdesk/tickets/{ticketId}/messages` | `helpdeskTicketsReply` | `Helpdesk.Tickets.Reply` | tenantScoped |
| POST | `/api/v1/helpdesk/tickets/{ticketId}/notes` | `helpdeskTicketsNote` | `Helpdesk.Tickets.Update` | tenantScoped |
| GET | `/api/v1/helpdesk/tickets/{ticketId}/rating` | `helpdeskTicketsRatingGet` | `Helpdesk.Tickets.Read` | tenantScoped |
| PUT | `/api/v1/helpdesk/tickets/{ticketId}/rating` | `helpdeskTicketsRatingPut` | `Helpdesk.Requester` | tenantScoped |
| DELETE | `/api/v1/helpdesk/tickets/{ticketId}/tags/{label}` | `helpdeskTicketsTagsRemove` | `Helpdesk.Tickets.Update` | tenantScoped |
| GET | `/api/v1/helpdesk/tickets/{ticketId}/tags` | `helpdeskTicketsTags` | `Helpdesk.Tickets.Read` | tenantScoped |
| POST | `/api/v1/helpdesk/tickets/{ticketId}/tags` | `helpdeskTicketsTagsAdd` | `Helpdesk.Tickets.Update` | tenantScoped |
| GET | `/api/v1/helpdesk/tickets/{ticketId}/time-entries` | `helpdeskTicketsTimeList` | `Helpdesk.Tickets.Read` | tenantScoped |
| POST | `/api/v1/helpdesk/tickets/{ticketId}/time-entries` | `helpdeskTicketsTimeCreate` | `Helpdesk.Tickets.Update` | tenantScoped |
| GET | `/api/v1/helpdesk/tickets/{ticketId}` | `helpdeskTicketsGet` | `Helpdesk.Tickets.Read` | tenantScoped |
| PATCH | `/api/v1/helpdesk/tickets/{ticketId}` | `helpdeskTicketsUpdate` | `Helpdesk.Tickets.Update` | tenantScoped |
| GET | `/api/v1/helpdesk/tickets` | `helpdeskTicketsList` | `Helpdesk.Tickets.Read` | tenantScoped |
| POST | `/api/v1/helpdesk/tickets` | `helpdeskTicketsCreate` | `Helpdesk.Tickets.Create` | tenantScoped |
| DELETE | `/api/v1/helpdesk/time-entries/{entryId}` | `helpdeskTimeDelete` | `Helpdesk.Tickets.Update` | tenantScoped |
| GET | `/api/v1/helpdesk/time-entries/{entryId}` | `helpdeskTimeGet` | `Helpdesk.Tickets.Read` | tenantScoped |
| PATCH | `/api/v1/helpdesk/time-entries/{entryId}` | `helpdeskTimeUpdate` | `Helpdesk.Tickets.Update` | tenantScoped |
| GET | `/api/v1/helpdesk/time-entries` | `helpdeskTimeList` | `Helpdesk.Tickets.Read` | tenantScoped |
| GET | `/api/v1/helpdesk/triggers/{triggerId}` | `helpdeskTriggersGet` | `Helpdesk.Rules.Manage` | tenantScoped |
| PATCH | `/api/v1/helpdesk/triggers/{triggerId}` | `helpdeskTriggersUpdate` | `Helpdesk.Rules.Manage` | tenantScoped |
| GET | `/api/v1/helpdesk/triggers` | `helpdeskTriggersList` | `Helpdesk.Rules.Manage` | tenantScoped |
| POST | `/api/v1/helpdesk/triggers` | `helpdeskTriggersCreate` | `Helpdesk.Rules.Manage` | tenantScoped |
| GET | `/api/v1/helpdesk/views/{viewId}/tickets` | `helpdeskViewsTickets` | `Helpdesk.Tickets.Read` | tenantScoped |
| GET | `/api/v1/helpdesk/views/{viewId}` | `helpdeskViewsGet` | `Helpdesk.Tickets.Read` | tenantScoped |
| PATCH | `/api/v1/helpdesk/views/{viewId}` | `helpdeskViewsUpdate` | `Helpdesk.Views.Manage` | tenantScoped |
| GET | `/api/v1/helpdesk/views` | `helpdeskViewsList` | `Helpdesk.Tickets.Read` | tenantScoped |
| POST | `/api/v1/helpdesk/views` | `helpdeskViewsCreate` | `Helpdesk.Views.Manage` | tenantScoped |

