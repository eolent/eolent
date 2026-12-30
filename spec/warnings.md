# Warnings contract

> **Status:** draft `0.1`. Everything here can change until the first release.

This contract defines a **warning**: a refusal that a person may confirm, such as "another person has this name already". It builds on the [error format profile](error-format.md), the [API conventions](api-conventions.md), the [permission contract](permissions.md), the [audit contract](audit.md), the [import contract](import.md), the [many rows contract](many-rows.md) and the [lines contract](lines.md). The decision is [ADR 0049](../docs/adr/0049-warnings-that-a-person-may-confirm.md).

The key words MUST, SHOULD and MAY are used as in [RFC 2119](https://www.rfc-editor.org/rfc/rfc2119).

## 1. Declaring it

Only a rule that the module **declares as a warning** can be confirmed. The declaration is the rule's entry in `errors` of the [manifest](module.schema.json):

```json
{ "code": "Parties.Person.NameExists", "status": 400, "warning": true, "permission": "Parties.Persons.ConfirmDuplicate" }
```

- `warning: true` goes with `status` `400`: the code is the code of an item of a validation answer.
- `permission`, only with `warning`, is a permission of scope `tenant` that the module declares. It names who may confirm. Without it, whoever may run the operation may confirm.
- Validation of the form of a value, uniqueness ([error format](error-format.md) sections 4a, 4b), record access and permissions are never warnings.

An implementation that does not support this contract MUST refuse to load a manifest that sets `warning`.

## 2. The answer

A warning is a refusal: `400 Eolent.Validation`, and **nothing is written**. Its item in `errors` carries one more property, `confirm`, a key:

```json
{
  "type": "urn:eolent:error:Eolent.Validation",
  "title": "The request is not valid",
  "status": 400,
  "code": "Eolent.Validation",
  "traceId": "4bf92f3577b34da6a3ce929d0e0e4736",
  "errors": [
    { "code": "Parties.Person.NameExists", "pointer": "/name", "detail": "Another person has this name.", "confirm": "pN3k9yQv1c0b7e2a" }
  ]
}
```

- **An item with `confirm` is a warning. An item without it is an error.** A client that does not know `confirm` sees an ordinary validation error.
- All warnings and all errors of the rules are reported in one answer; an error does not hide a warning that can still be judged. A value that is wrong in its form, such as a missing or unreadable one, MAY stop the request before the rules run.
- While an answer has one item without `confirm`, no confirmation can make the request succeed. A screen offers to confirm only when every item has a key.
- A caller without the rule's `permission` gets the item **without** `confirm`, and a key that such a caller sends does not count.
- Where the list is capped ([error format](error-format.md) section 4), errors come before warnings.

## 3. Confirming

The client sends **the same request again** with the header `Eolent-Confirm`, a comma-separated list of keys. It is a header and not a body property, so that a delete and an action without a body work the same way.

The server runs every rule again, **inside the transaction** of the change. A warning passes only when its key, computed now, is among those sent. The answer to a request with warnings that are not confirmed lists only those (and the errors). Keys that match nothing are ignored.

**The key names what was seen.** It is made from the code of the rule and the facts that the rule looked at, and it is the same whenever they are the same. It MUST differ when the rule, the record (where it exists already) or any of the facts differ. So a warning whose facts changed, for example another record with the same name or another value typed, is asked again, and so is a new warning. A rule that reports several [lines](lines.md) MUST give each line facts that tell it apart. A key is 1 to 200 visible ASCII characters without comma and space. It is not a secret and not a signature: it grants nothing, and permissions are checked on every request.

The other checks of the request are as before. A stale `If-Match` is `412`, and warnings are asked again for the new record.

With `Idempotency-Key` ([API conventions](api-conventions.md) section 7), the header `Eolent-Confirm` is part of the request: confirming uses a new key.

## 4. Audit

When a change was saved against a warning, the [audit entry](audit.md) of the record that the request is about lists it: `confirmed`, an array of objects with the `code`, each code once. Only warnings that the request actually passed are listed, not every key that was sent. So the log says that the record was saved against a warning, and by whom.

## 5. Without a screen

- **An integration** gets the same answer and sends the same header. It SHOULD NOT confirm by itself.
- **An agent**: a tool for an operation that can warn returns the warnings to its user, and takes the keys as an input. Its description MUST say never to confirm without asking the user.
- **A call between modules** in one process takes the keys as an argument.

## 6. Requests with many rows, lines, jobs

- In an [import](import.md), a [load](load.md), a request on [several records](many-rows.md), a job and an incoming message, **a warning is an error of the row or of the request**: there is no confirmation in bulk, `Eolent-Confirm` is ignored, and no item has a key. A person does that record alone.
- [Lines](lines.md) saved with their record warn like any rule of the request; the item's `pointer` names the line. The [preview](lines.md) does not report warnings.

## 7. Conformance

The category "Warnings" of the [conformance suite](conformance/README.md) runs when the fixtures say `warnings` in `deployment.capabilities`.
