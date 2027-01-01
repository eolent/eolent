// Stub only: the EOLENT_KAFKA_COMMAND of the self-test, which writes and reads the topics of the stub at
// EOLENT_BASE_URL.
//
//   echo '{"specversion":"1.0"}' | node conformance/stub/kafka-cli.mjs write eolent.in some-key
//   node conformance/stub/kafka-cli.mjs read eolent.out

const [action, topic, key] = process.argv.slice(2);
const chunks = [];
if (action === "write") for await (const c of process.stdin) chunks.push(c);
const url = `${process.env.EOLENT_BASE_URL}/__stub/kafka/${encodeURIComponent(topic)}`;
const res = await fetch(action === "write" ? `${url}?key=${encodeURIComponent(key)}` : url, action === "write" ? { method: "POST", body: Buffer.concat(chunks) } : {});
if (!res.ok) {
  console.error(`the stub refused: ${res.status}`);
  process.exit(1);
}
if (action === "read") for (const record of await res.json()) console.log(JSON.stringify(record));
