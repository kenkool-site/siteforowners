import assert from "node:assert/strict";
import test from "node:test";
import { consumeSseBuffer, encodeSseEvent, parseSseBlock } from "./chat-sse";

test("SSE encode and parse round-trip a text delta", () => {
  const encoded = new TextDecoder().decode(encodeSseEvent({ delta: "Hello\nthere" }));
  const parsed = parseSseBlock(encoded);
  assert.deepEqual(parsed, { delta: "Hello\nthere" });
});

test("consumeSseBuffer keeps an incomplete tail", () => {
  const first = new TextDecoder().decode(encodeSseEvent({ delta: "Hi" }));
  const consumed = consumeSseBuffer(`${first}data: {"done":true}`);
  assert.deepEqual(consumed.events, [{ delta: "Hi" }]);
  assert.match(consumed.rest, /done/);
  const rest = consumeSseBuffer(`${consumed.rest}\n\n`);
  assert.deepEqual(rest.events, [{ done: true }]);
});
