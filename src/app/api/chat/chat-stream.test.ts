import assert from "node:assert/strict";
import test from "node:test";
import { totalInputTokens } from "./chat-stream";

test("totalInputTokens adds cache writes and cache reads to billed input", () => {
  assert.equal(
    totalInputTokens({
      input_tokens: 20,
      cache_creation_input_tokens: 100,
      cache_read_input_tokens: 800,
    }),
    920,
  );
  assert.equal(totalInputTokens({ input_tokens: null, output_tokens: 4 }), 0);
});
