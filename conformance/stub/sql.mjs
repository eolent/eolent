// Stub only: the EOLENT_SQL_COMMAND of the self-test. Reads one SQL statement on standard input and sends it to the
// stub at EOLENT_BASE_URL, which applies it to its shop tables as a direct write by "the shop".
//
//   echo "UPDATE shop.products SET name = 'x' WHERE eolent_id = '...'" | node conformance/stub/sql.mjs

const chunks = [];
for await (const c of process.stdin) chunks.push(c);
const res = await fetch(`${process.env.EOLENT_BASE_URL}/__stub/sql`, { method: "POST", body: Buffer.concat(chunks) });
if (res.status !== 204) {
  console.error(`the stub refused the statement: ${res.status}`);
  process.exit(1);
}
