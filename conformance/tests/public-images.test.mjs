// Category: public images (spec/files.md section 8). Runs when the deployment claims the capability "publicImages". The
// fixtures name a collection whose entity declares publicImages; every test creates records of its own.

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { loadConfig, needs, multiOnly } from "../lib/config.mjs";
import { request, waitFor } from "../lib/http.mjs";
import { assertProblem } from "../lib/problem.mjs";
import { writePng, pngInfo } from "../lib/png.mjs";

const cfg = loadConfig();
const pi = cfg.fixtures.publicImages;

// A 24 by 24 baseline JPEG without any metadata segment.
const JPEG = Buffer.from("/9j/4AAQSkZJRgABAQAASABIAAD/wAARCAAYABgDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9sAQwAJCQkJCQkQCQkQFhAQEBYeFhYWFh4mHh4eHh4mLiYmJiYmJi4uLi4uLi4uNzc3Nzc3QEBAQEBISEhISEhISEhI/9sAQwELDAwSERIfEREfSzMqM0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tL/90ABAAC/9oADAMBAAIRAxEAPwDzaGz9q1YbP2rVhs/atWGz9q9OriiMBjdtTKhs/arX2P2roIbP2qz9j9q8+WK1PsaON91an//QtQ2ftWrDZ+1NhrVhriq1JHyeAqy0Hw2ftVn7H7VYhq1XnSqSufY0asuVH//Z", "base64");
// Text that stands for a place recorded by a camera; no published copy may hold it.
const SECRET = "conformance-secret-place-50.0755N-14.4378E";

// The JPEG with an Exif and a comment segment that hold the text.
function jpegWithMetadata() {
  const segment = (marker, data) => Buffer.concat([Buffer.from([0xff, marker, (data.length + 2) >> 8, (data.length + 2) & 0xff]), data]);
  return Buffer.concat([JPEG.subarray(0, 2), segment(0xe1, Buffer.from(`Exif\0\0MM\0*\0\0\0\x08\0\0${SECRET}`, "latin1")), segment(0xfe, Buffer.from(SECRET)), JPEG.subarray(2)]);
}

function png(width, height) {
  const pixels = Buffer.alloc(width * height * 3);
  for (let i = 0; i < pixels.length; i++) pixels[i] = (i * 7) % 256;
  return writePng(width, height, 3, pixels, [["tEXt", Buffer.from(`Comment\0${SECRET}`, "latin1")], ["eXIf", Buffer.from(`MM\0*\0\0\0\x08\0\0${SECRET}`, "latin1")]]);
}

async function newRecord(principal = "tenantA") {
  const res = await request(cfg, { method: "POST", path: pi.collectionPath, principal, body: pi.createBody });
  assert.equal(res.status, 201, `creating a record: ${res.status} ${res.text.slice(0, 200)}`);
  return { id: res.json.id, path: `${pi.collectionPath}/${res.json.id}` };
}

async function addFile(record, name, content) {
  const form = new FormData();
  form.append("file", new Blob([content]), name);
  const encoded = new Response(form);
  const res = await request(cfg, { method: "POST", path: `${record.path}/files`, principal: "tenantA", rawBody: Buffer.from(await encoded.arrayBuffer()), headers: { "content-type": encoded.headers.get("content-type") } });
  assert.equal(res.status, 201, `adding ${name}: ${res.status} ${res.text.slice(0, 200)}`);
  return res.json;
}

const publish = (record, fileId, principal = "tenantA") => request(cfg, { method: "PUT", path: `${record.path}/files/${fileId}/public-image`, principal });
const unpublish = (record, fileId, principal = "tenantA") => request(cfg, { method: "DELETE", path: `${record.path}/files/${fileId}/public-image`, principal });

// A record with one published picture.
async function published(content = png(8, 8), name = "picture.png") {
  const record = await newRecord();
  const file = await addFile(record, name, content);
  const res = await publish(record, file.id);
  assert.equal(res.status, 200, `publishing: ${res.status} ${res.text.slice(0, 200)}`);
  assert.equal(typeof res.json.publicUrl, "string", "the answer has no publicUrl");
  return { record, file, url: res.json.publicUrl };
}

// Opens an address as anybody would: no token, no cookie.
async function open(url) {
  const res = await fetch(new URL(url, `${cfg.baseUrl}/`), { redirect: "manual", signal: AbortSignal.timeout(cfg.timeoutMs) });
  return { status: res.status, headers: res.headers, bytes: Buffer.from(await res.arrayBuffer()) };
}

const listed = async (record, fileId) => (await request(cfg, { path: `${record.path}/files`, principal: "tenantA" })).json.items.find((f) => f.id === fileId);

describe("public images", { skip: needs(cfg, "cap:publicImages") }, () => {
  test("a published picture opens without a token, as a picture that runs nothing and may be cached", async () => {
    const { url } = await published();
    const got = await open(url);
    assert.equal(got.status, 200, `opening the address: ${got.status}`);
    assert.equal(got.headers.get("content-type"), "image/png");
    assert.match(got.headers.get("content-disposition") ?? "", /^inline\b/);
    assert.equal(got.headers.get("x-content-type-options"), "nosniff");
    assert.match(got.headers.get("content-security-policy") ?? "", /default-src 'none'/);
    assert.match(got.headers.get("cache-control") ?? "", /\bpublic\b/);
    assert.match(got.headers.get("cache-control") ?? "", /\bmax-age=\d+/);
    assert.equal(got.headers.get("cross-origin-resource-policy"), "cross-origin");
    assert.ok(got.headers.get("etag"), "no ETag");
    assert.equal(got.headers.get("set-cookie"), null);
    assert.ok(pngInfo(got.bytes), "the content is not a PNG");
  });

  test("the address holds no identifier of the record, the file or the tenant", async () => {
    const { record, file, url } = await published();
    const path = new URL(url, `${cfg.baseUrl}/`).pathname;
    assert.match(path, /^\/api\/v1\/public-images\/[A-Za-z0-9_-]{22,}$/, "the address is not the public path with a token of at least 128 bits");
    for (const id of [record.id, file.id, cfg.fixtures.tenants.a.id]) {
      assert.ok(!path.includes(id) && !path.includes(id.replaceAll("-", "")), "the address holds an identifier");
    }
  });

  test("the file list says the public address, and publishing again keeps it", async () => {
    const { record, file, url } = await published();
    assert.equal((await listed(record, file.id)).publicUrl, url);
    const again = await publish(record, file.id);
    assert.equal(again.status, 200);
    assert.equal(again.json.publicUrl, url, "publishing a published file changed its address");
    const other = await addFile(record, "other.png", png(8, 8));
    assert.equal((await listed(record, other.id)).publicUrl, undefined, "a file that nobody published has a public address");
  });

  test("publishing and taking back need the permission to publish", { skip: needs(cfg, "pi.noPublish") }, async () => {
    const { record, file, url } = await published();
    const other = await addFile(record, "other.png", png(8, 8));
    assertProblem(await publish(record, other.id, "pi.noPublish"), { status: 403, code: "Eolent.Forbidden" });
    assertProblem(await unpublish(record, file.id, "pi.noPublish"), { status: 403, code: "Eolent.Forbidden" });
    assert.equal((await open(url)).status, 200, "a refused caller took a picture back");
  });

  test("another tenant can neither publish nor take back", { skip: multiOnly(cfg) || needs(cfg, "tenantB") }, async () => {
    const { record, file, url } = await published();
    assertProblem(await publish(record, file.id, "tenantB"), { status: 404, code: "Eolent.NotFound" });
    assertProblem(await unpublish(record, file.id, "tenantB"), { status: 404, code: "Eolent.NotFound" });
    assert.equal((await open(url)).status, 200, "another tenant took a picture back");
  });

  test("publishing does not open the file itself to anybody", async () => {
    const { record, file } = await published();
    const res = await open(`${cfg.baseUrl}${record.path}/files/${file.id}/content`);
    assert.equal(res.status, 401, `the file opened without a token: ${res.status}`);
  });

  test("what is not a JPEG or PNG picture cannot be published", async () => {
    const record = await newRecord();
    for (const [name, content] of [["drawing.txt", "<svg xmlns='http://www.w3.org/2000/svg'><script>alert(1)</script></svg>"], ["note.txt", "hello"]]) {
      const file = await addFile(record, name, content);
      const res = await publish(record, file.id);
      assertProblem(res, { status: 400, code: "Eolent.Validation" });
      assert.ok(res.json.errors.some((e) => e.code === "Files.Public.NotAnImage"), `no item Files.Public.NotAnImage in ${JSON.stringify(res.json.errors)}`);
    }
  });

  test("the published copy has no metadata of the file", async () => {
    for (const [name, content, type] of [["photo.png", png(8, 8), "image/png"], ["photo.jpg", jpegWithMetadata(), "image/jpeg"]]) {
      const { url } = await published(content, name);
      const got = await open(url);
      assert.equal(got.status, 200);
      assert.equal(got.headers.get("content-type"), type);
      assert.ok(!got.bytes.includes(SECRET), `the published ${type} holds the text of the file's metadata`);
    }
  });

  test("a picture larger than the limit is scaled down, keeping its proportions", async () => {
    const { url } = await published(png(pi.maxSide * 2, pi.maxSide));
    const info = pngInfo((await open(url)).bytes);
    assert.ok(info, "the content is not a PNG");
    assert.deepEqual([info.width, info.height], [pi.maxSide, Math.round(pi.maxSide / 2)]);
  });

  test("a picture taken back is gone, and a new publication has a new address", async () => {
    const { record, file, url } = await published();
    assert.equal((await unpublish(record, file.id)).status, 204);
    assert.equal((await open(url)).status, 404, "the address still answers after the picture was taken back");
    assert.equal((await listed(record, file.id)).publicUrl, undefined);
    assert.equal((await unpublish(record, file.id)).status, 204, "taking back a file that is not published");
    const again = await publish(record, file.id);
    assert.equal(again.status, 200);
    assert.notEqual(again.json.publicUrl, url, "the old address was given again");
    assert.equal((await open(url)).status, 404);
  });

  test("removing the file ends its public address", async () => {
    const { record, file, url } = await published();
    const res = await request(cfg, { method: "DELETE", path: `${record.path}/files/${file.id}`, principal: "tenantA" });
    assert.equal(res.status, 204, `removing the file: ${res.status}`);
    assert.equal((await open(url)).status, 404, "the picture of a removed file still opens");
  });

  test("deleting the record ends the public address", async () => {
    const { record, url } = await published();
    const got = await request(cfg, { path: record.path, principal: "tenantA" });
    const etag = got.headers.get("etag");
    const res = await request(cfg, { method: "DELETE", path: record.path, principal: "tenantA", headers: etag ? { "if-match": etag } : {} });
    assert.equal(res.status, 204, `deleting the record: ${res.status}`);
    assert.equal((await open(url)).status, 404, "the picture of a deleted record still opens");
  });

  test("publishing and taking back are audited, without the address", { skip: needs(cfg, "cap:audit") }, async () => {
    const { record, file, url } = await published();
    assert.equal((await unpublish(record, file.id)).status, 204);
    const changes = await waitFor(cfg, async () => {
      const res = await request(cfg, { path: `/api/v1/audit-logs?filter[resource.id]=${file.id}`, principal: "tenantA" });
      const found = (res.json?.items ?? []).filter((e) => e.kind === "update").flatMap((e) => (e.changes ?? []).filter((c) => c.path === "/public"));
      return found.length >= 2 ? { found, text: res.text } : undefined;
    });
    assert.ok(changes, "the audit log does not have both changes of /public");
    assert.deepEqual(changes.found.map((c) => c.new).sort(), [false, true]);
    assert.ok(!changes.text.includes(url.split("/").pop()), "the audit log holds the token of the address");
  });
});
