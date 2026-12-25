# Languages

> Status: v0.1, 2026-12-25. The statement of which languages Eolent speaks and what is known about their quality. Plan: [strategy LANGUAGES-PLAN.md](https://github.com/eolent/strategy/blob/main/LANGUAGES-PLAN.md). The list itself is [spec/supported-cultures.json](../spec/supported-cultures.json); the words to use are in the [translation glossary](translation-glossary.md).

**Status of a language** (list column `status`): *source* is the language the texts are written in; *translated* means the platform messages exist in it in every backend and the conformance suite requires them; *planned* means approved and not yet translated, so it is served from the fallback of [spec/localization.md](../spec/localization.md) section 5.

**Review.** Every translation other than English is a machine draft by Claude until a native speaker has read it. *Reviewed* names who read it and when; *unreviewed* means nobody has. There is no runtime flag: this table is a statement to readers, and release notes repeat it. A correction by a native speaker is an ordinary pull request that also changes the row. The printed invoice has its own column: a language of the invoice print is not offered until its row says *reviewed* there. This is the plan for step L6 (the print code will hold the list of released languages and a test will compare it with this table); until L6 is merged the column is a statement, not an enforced rule.

Russian and Belarusian are not offered (the sanctions and export plan).

| Code | Language | Status | Screens and messages | Invoice print |
|---|---|---|---|---|
| `en` | English | source | the source | the source |
| `cs` | Czech | translated | unreviewed (in use since the first release; no review recorded) | unreviewed (in use) |
| `de` | German | translated | unreviewed (machine draft, 2026-12-25: the shell, the platform messages, Identity, Tenants, Audit, Jobs, Settings, Webhooks; the add-ons follow) | not yet translated |
| `es` | Spanish | translated | unreviewed (machine draft, 2026-12-25: the shell, the platform messages, Identity, Tenants, Audit, Jobs, Settings, Webhooks; the add-ons follow) | not yet translated |
| `fr` | French | translated | unreviewed (machine draft, 2026-12-25: the shell, the platform messages, Identity, Tenants, Audit, Jobs, Settings, Webhooks; the add-ons follow) | not yet translated |
| `it` | Italian | translated | unreviewed (machine draft, 2026-12-25: the shell, the platform messages, Identity, Tenants, Audit, Jobs, Settings, Webhooks; the add-ons follow) | not yet translated |
| `pt-BR` | Portuguese (Brazil) | translated | unreviewed (machine draft, 2026-12-25: the shell, the platform messages, Identity, Tenants, Audit, Jobs, Settings, Webhooks; the add-ons follow) | not yet translated |
| `pl` | Polish | translated | unreviewed (machine draft, 2026-12-25: the shell, the platform messages, Identity, Tenants, Audit, Jobs, Settings, Webhooks; the add-ons follow) | not yet translated |
| `nl` | Dutch | translated | unreviewed (machine draft, 2026-12-25: the shell, the platform messages, Identity, Tenants, Audit, Jobs, Settings, Webhooks; the add-ons follow) | not yet translated |
| `sk` | Slovak | translated | unreviewed (machine draft, 2026-12-25: the shell, the platform messages, Identity, Tenants, Audit, Jobs, Settings, Webhooks; the add-ons follow) | not yet translated |
| `ja` | Japanese | translated | unreviewed (machine draft, 2026-12-25: the shell, the platform messages, Identity, Tenants, Audit, Jobs, Settings, Webhooks; the add-ons follow) | not yet translated |
| `zh-Hans` | Chinese (Simplified) | translated | unreviewed (machine draft, 2026-12-25: the shell, the platform messages, Identity, Tenants, Audit, Jobs, Settings, Webhooks; the add-ons follow) | not yet translated |
