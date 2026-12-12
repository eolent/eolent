// The mail catcher keeps a message whose DATA terminator arrives split over several TCP chunks.
import { test } from "node:test";
import assert from "node:assert/strict";
import { connect } from "node:net";
import { createMailCatcher } from "./server.mjs";

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

test("a split DATA terminator ends the message", async () => {
  const { smtp, http } = createMailCatcher();
  await new Promise((resolve) => smtp.listen(0, "127.0.0.1", resolve));
  await new Promise((resolve) => http.listen(0, "127.0.0.1", resolve));
  const socket = connect(smtp.address().port, "127.0.0.1");
  socket.setEncoding("utf8");
  let replies = "";
  socket.on("data", (chunk) => (replies += chunk));
  const send = async (text) => {
    socket.write(text);
    await pause(30);
  };
  await pause(30);
  await send("EHLO test\r\nMAIL FROM:<a@example.com>\r\nRCPT TO:<b@example.org>\r\nDATA\r\n");
  await send("Subject: Hello\r\n\r\nBody");
  await send("\r\n");
  await send(".");
  await send("\r\n");
  assert.match(replies, /250 queued/);
  await send("QUIT\r\n");
  const body = await (await fetch(`http://127.0.0.1:${http.address().port}/received`)).json();
  assert.equal(body.items.length, 1);
  assert.equal(body.items[0].raw, "Subject: Hello\r\n\r\nBody\r\n");
  socket.destroy();
  smtp.close();
  http.close();
});
