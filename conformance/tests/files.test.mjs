// Category: files (spec/files.md). Runs when the deployment claims the capability "files". The fixtures name a
// collection whose records have files; every test creates records of its own.

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { loadConfig, needs, multiOnly } from "../lib/config.mjs";
import { request, waitFor } from "../lib/http.mjs";
import { assertProblem } from "../lib/problem.mjs";

const cfg = loadConfig();
const files = cfg.fixtures.files;

async function newRecord(principal = "tenantA") {
  const res = await request(cfg, { method: "POST", path: files.collectionPath, principal, body: files.createBody });
  assert.equal(res.status, 201, `creating a record: ${res.status} ${res.text.slice(0, 200)}`);
  return `${files.collectionPath}/${res.json.id}`;
}

// Sends one file as a person's browser would; type is the media type that the client claims for the part.
function upload(recordPath, name, content, { principal = "tenantA", type = "application/octet-stream", headers } = {}) {
  const form = new FormData();
  form.append("file", new Blob([content], { type }), name);
  // The boundary is in the content type that Response makes for the form; request() adds its own for any other body.
  const encoded = new Response(form);
  return encoded.arrayBuffer().then((buffer) => request(cfg, { method: "POST", path: `${recordPath}/files`, principal, rawBody: Buffer.from(buffer), headers: { ...headers, "content-type": encoded.headers.get("content-type") } }));
}

async function add(recordPath, name, content, options) {
  const res = await upload(recordPath, name, content, options);
  assert.equal(res.status, 201, `adding ${name}: ${res.status} ${res.text.slice(0, 200)}`);
  return res.json;
}

// The content as bytes: request() reads every answer as text.
async function download(recordPath, fileId, principal = "tenantA") {
  const res = await fetch(`${cfg.baseUrl}${recordPath}/files/${fileId}/content`, { headers: { authorization: `Bearer ${cfg.tokens[principal]}` }, redirect: "manual", signal: AbortSignal.timeout(cfg.timeoutMs) });
  return { status: res.status, headers: res.headers, bytes: Buffer.from(await res.arrayBuffer()) };
}

async function list(recordPath) {
  const res = await request(cfg, { path: `${recordPath}/files`, principal: "tenantA" });
  assert.equal(res.status, 200, `listing the files: ${res.status}`);
  return res.json.items;
}

const content = (recordPath, fileId, principal = "tenantA") => request(cfg, { path: `${recordPath}/files/${fileId}/content`, principal });
const remove = (recordPath, fileId, principal = "tenantA") => request(cfg, { method: "DELETE", path: `${recordPath}/files/${fileId}`, principal });
const notFound = (res) => assertProblem(res, { status: 404, code: "Eolent.NotFound" });

function assertRefusedFile(res, code) {
  assertProblem(res, { status: 400, code: "Eolent.Validation" });
  const item = res.json.errors.find((e) => e.code === code);
  assert.ok(item, `no item ${code} in ${JSON.stringify(res.json.errors)}`);
  assert.equal(item.pointer, "/file");
}

// The name in a Content-Disposition header: filename* when it is there (RFC 6266), otherwise filename.
function dispositionName(value) {
  const extended = /filename\*=UTF-8''([^;]+)/i.exec(value)?.[1];
  return extended ? decodeURIComponent(extended) : (/filename="((?:[^"\\]|\\.)*)"/i.exec(value)?.[1] ?? /filename=([^;]+)/i.exec(value)?.[1]);
}

describe("files", { skip: needs(cfg, "cap:files") }, () => {
  test("an added file is in the list and its content comes back byte for byte", async () => {
    const record = await newRecord();
    const bytes = randomBytes(3000);
    const res = await upload(record, "data.zip", bytes);
    assert.equal(res.status, 201, `adding: ${res.status} ${res.text.slice(0, 200)}`);
    assert.ok(new URL(res.headers.get("location"), cfg.baseUrl).pathname.endsWith(`${record}/files/${res.json.id}/content`), "Location is not the address of the content");
    const item = (await list(record)).find((f) => f.id === res.json.id);
    assert.ok(item, "the file is not in the list");
    assert.equal(item.name, "data.zip");
    assert.equal(item.size, bytes.length);
    const got = await download(record, res.json.id);
    assert.equal(got.status, 200);
    assert.ok(got.bytes.equals(bytes), "the content that came back is not what was sent");
  });

  test("the media type of a file comes from its extension, not from the request", async () => {
    const record = await newRecord();
    const file = await add(record, "note.txt", "<script>alert(1)</script>", { type: "text/html" });
    assert.match(file.contentType, /^text\/plain\b/);
    assert.match((await download(record, file.id)).headers.get("content-type") ?? "", /^text\/plain\b/);
  });

  test("a caller without the record's permissions cannot list, add, download or remove", { skip: needs(cfg, "tenantALimited") }, async () => {
    const record = await newRecord();
    const file = await add(record, "note.txt", "hello");
    const refused = (res) => assertProblem(res, { status: 403, code: "Eolent.Forbidden" });
    refused(await request(cfg, { path: `${record}/files`, principal: "tenantALimited" }));
    refused(await upload(record, "other.txt", "hello", { principal: "tenantALimited" }));
    refused(await content(record, file.id, "tenantALimited"));
    refused(await remove(record, file.id, "tenantALimited"));
    assert.deepEqual((await list(record)).map((f) => f.id), [file.id], "a refused call changed the files");
  });

  test("the files of another tenant's record are not found", { skip: multiOnly(cfg) || needs(cfg, "tenantB") }, async () => {
    const record = await newRecord();
    const file = await add(record, "note.txt", "hello");
    notFound(await request(cfg, { path: `${record}/files`, principal: "tenantB" }));
    notFound(await upload(record, "other.txt", "hello", { principal: "tenantB" }));
    notFound(await content(record, file.id, "tenantB"));
    notFound(await remove(record, file.id, "tenantB"));
    assert.deepEqual((await list(record)).map((f) => f.id), [file.id], "tenant B changed the files");
  });

  test("a file asked for under another record is not found", async () => {
    const [record, other] = [await newRecord(), await newRecord()];
    const file = await add(record, "note.txt", "hello");
    notFound(await content(other, file.id));
    notFound(await remove(other, file.id));
    assert.equal((await list(record)).length, 1, "the file was removed through another record");
  });

  test("a file over the limit is refused with 413", async () => {
    const record = await newRecord();
    assert.equal((await upload(record, "largest.txt", Buffer.alloc(files.maxBytes, 97))).status, 201, "a file of exactly the limit was refused");
    const larger = await upload(record, "larger.txt", Buffer.alloc(files.maxBytes + 1, 97));
    assert.notEqual(larger.status, 201, "a file over files.maxBytes of the fixtures was accepted: is the deployment's Files.Upload.MaxBytes set to that number?");
    assertProblem(larger, { status: 413, code: "Eolent.PayloadTooLarge" });
    assert.equal((await list(record)).length, 1, "the refused file was stored");
  });

  test("a type that is not allowed is refused", async () => {
    const record = await newRecord();
    assertRefusedFile(await upload(record, "page.html", "<p>hello</p>", { type: "text/plain" }), "Files.Upload.TypeNotAllowed");
    assert.deepEqual(await list(record), [], "the refused file was stored");
  });

  test("an empty file is refused", async () => {
    assertRefusedFile(await upload(await newRecord(), "empty.txt", ""), "Files.Upload.Empty");
  });

  test("a PDF or a picture whose content is something else is refused", async () => {
    const record = await newRecord();
    const starts = { pdf: "%PDF-1.7\n", png: "\x89PNG\r\n\x1a\n", jpg: "\xff\xd8\xff\xe0", jpeg: "\xff\xd8\xff\xe0", gif: "GIF89a", webp: "RIFF\x10\x00\x00\x00WEBPVP8 " };
    for (const [extension, start] of Object.entries(starts)) {
      assertRefusedFile(await upload(record, `page.${extension}`, "<p>hello, this is a page</p>"), "Files.Upload.ContentMismatch");
      await add(record, `real.${extension}`, Buffer.concat([Buffer.from(start, "latin1"), randomBytes(64)]));
    }
  });

  test("a name loses its path and keeps its letters", async () => {
    const record = await newRecord();
    const file = await add(record, "../../etc/Příloha č. 1.txt", "hello");
    assert.equal(file.name, "Příloha č. 1.txt");
    assert.equal((await add(record, "C:\\temp\\note.txt", "hello")).name, "note.txt");
    assert.equal(dispositionName((await download(record, file.id)).headers.get("content-disposition") ?? ""), "Příloha č. 1.txt");
  });

  test("content is served as a download that nothing renders or caches", async () => {
    const record = await newRecord();
    const file = await add(record, "real.pdf", "%PDF-1.7\n%conformance\n");
    const { status, headers } = await download(record, file.id);
    assert.equal(status, 200);
    assert.match(headers.get("content-disposition") ?? "", /^attachment\b/i);
    assert.equal(headers.get("x-content-type-options"), "nosniff");
    assert.match(headers.get("content-security-policy") ?? "", /default-src 'none'.*sandbox|sandbox.*default-src 'none'/);
    assert.match(headers.get("cache-control") ?? "", /no-store/);
  });

  test("adding and removing a file leave the version of the record", { skip: needs(cfg, "cap:concurrency") }, async () => {
    const record = await newRecord();
    const version = async () => (await request(cfg, { path: record, principal: "tenantA" })).json.version;
    const before = await version();
    const file = await add(record, "note.txt", "hello");
    assert.equal(await version(), before, "adding a file changed the version");
    assert.equal((await remove(record, file.id)).status, 204);
    assert.equal(await version(), before, "removing a file changed the version");
  });

  test("a removed file is not found", async () => {
    const record = await newRecord();
    const file = await add(record, "note.txt", "hello");
    assert.equal((await remove(record, file.id)).status, 204);
    notFound(await content(record, file.id));
    notFound(await remove(record, file.id));
    assert.deepEqual(await list(record), []);
  });

  test("the files of a deleted record are not found", { skip: files?.recordsCanBeDeleted ? false : "the records of these fixtures cannot be deleted" }, async () => {
    const record = await newRecord();
    const file = await add(record, "note.txt", "hello");
    const { version } = (await request(cfg, { path: record, principal: "tenantA" })).json;
    const res = await request(cfg, { method: "DELETE", path: record, principal: "tenantA", headers: version === undefined ? {} : { "if-match": `"${version}"` } });
    assert.equal(res.status, 204, `deleting the record: ${res.status} ${res.text.slice(0, 200)}`);
    notFound(await request(cfg, { path: `${record}/files`, principal: "tenantA" }));
    notFound(await content(record, file.id));
  });

  test("deleting a record removes its files in the same unit of work: each has a delete entry", { skip: files?.recordsCanBeDeleted ? needs(cfg, "cap:audit") : "the records of these fixtures cannot be deleted" }, async () => {
    // Not found over HTTP is not enough: a record that is gone hides its files whether or not their rows were removed. The audit entry is the observable sign that the row went (and in the same unit of work: an entry is written only by a saved change), so the test reads it as the proxy.
    const record = await newRecord();
    const added = [await add(record, "one.txt", "hello"), await add(record, "two.txt", "world")];
    const current = await request(cfg, { path: record, principal: "tenantA" });
    const etag = current.headers.get("etag");
    const res = await request(cfg, { method: "DELETE", path: record, principal: "tenantA", headers: etag ? { "if-match": etag } : {} });
    assert.equal(res.status, 204, `deleting the record: ${res.status} ${res.text.slice(0, 200)}`);
    const deleted = async (id) => ((await request(cfg, { path: `/api/v1/audit-logs?filter[resource.id]=${id}`, principal: "tenantA" })).json?.items ?? []).find((e) => e.kind === "delete" && e.resource.type === "Files.StoredFile");
    // The entries of the files are awaited together, so a failing run costs one timeout and not one per file.
    const entries = await Promise.all(added.map((file) => waitFor(cfg, () => deleted(file.id))));
    added.forEach((file, i) => {
      assert.ok(entries[i], `the file ${file.name} has no delete entry after its record was deleted: its row was not removed with the record`);
      assert.equal(entries[i].outcome, "succeeded");
    });
  });

  test("a repeated upload with the same Idempotency-Key adds one file", { skip: needs(cfg, "cap:idempotency") }, async () => {
    const record = await newRecord();
    const headers = { "idempotency-key": randomUUID() };
    const first = await add(record, "note.txt", "hello", { headers });
    const again = await upload(record, "note.txt", "hello", { headers }); // the same file in a message with another boundary
    assert.equal(again.status, 201, `repeating: ${again.status} ${again.text.slice(0, 200)}`);
    assert.equal(again.json.id, first.id, "the repeated upload made another file");
    assertProblem(await upload(record, "note.txt", "other", { headers }), { status: 422, code: "Eolent.IdempotencyKeyReuse" });
    assert.equal((await list(record)).length, 1);
  });

  test("adding, downloading and removing a file are audited", { skip: needs(cfg, "cap:audit") }, async () => {
    const record = await newRecord();
    const file = await add(record, "note.txt", "hello");
    await download(record, file.id);
    assert.equal((await remove(record, file.id)).status, 204);
    const entries = async () => (await request(cfg, { path: `/api/v1/audit-logs?filter[resource.id]=${file.id}`, principal: "tenantA" })).json?.items ?? [];
    const kinds = ["create", "read", "delete"];
    const found = await waitFor(cfg, async () => {
      const items = await entries();
      return kinds.every((k) => items.some((e) => e.kind === k)) ? items : undefined;
    });
    assert.ok(found, `expected entries ${kinds.join(", ")}, found ${(await entries()).map((e) => e.kind).join(", ") || "none"}`);
    for (const kind of kinds) {
      const entry = found.find((e) => e.kind === kind);
      assert.equal(entry.resource.type, "Files.StoredFile");
      assert.equal(entry.outcome, "succeeded");
      assert.ok(entry.actor.id, `the ${kind} entry has no actor`);
    }
  });
});
