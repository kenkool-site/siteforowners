import assert from "node:assert/strict";
import test from "node:test";
import type { ChatModelEvent, ChatModelStream, ChatTool } from "./chat-stream";
import { streamChatCompletion, totalInputTokens } from "./chat-stream";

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

function scripted(rounds: ChatModelEvent[][]): ChatModelStream & { calls: number } {
  let cursor = 0;
  return {
    calls: 0,
    stream() {
      cursor += 1;
      this.calls = cursor;
      const events = rounds[cursor - 1] ?? [];
      return (async function* () {
        for (const event of events) yield event;
      })();
    },
  };
}

test("a text reply streams deltas and records usage once", async () => {
  const model = scripted([[
    { type: "message_start", message: { usage: { input_tokens: 10, output_tokens: 1 } } },
    { type: "content_block_delta", delta: { type: "text_delta", text: "Hi" } },
    { type: "message_delta", usage: { input_tokens: 10, output_tokens: 4 } },
  ]]);
  let usage: { inputTokens: number; outputTokens: number } | null = null;
  const stream = await streamChatCompletion(model, {
    system: [{ type: "text", text: "facts" }],
    messages: [{ role: "user", content: "Hello" }],
    onComplete: async (next) => {
      usage = next;
    },
  });
  const body = await new Response(stream).text();
  assert.match(body, /"delta":"Hi"/);
  assert.match(body, /"done":true/);
  assert.deepEqual(usage, { inputTokens: 10, outputTokens: 4 });
  assert.equal(model.calls, 1);
});

test("tool calls are executed and their JSON is not streamed", async () => {
  const calls: unknown[] = [];
  const tool: ChatTool = {
    name: "check_open_slots",
    description: "slots",
    input_schema: { type: "object", properties: { date: { type: "string" } }, required: ["date"] },
    run: async (input) => {
      calls.push(input);
      return "LIVE OPENINGS\n- 4:00 PM";
    },
  };
  const model = scripted([
    [
      { type: "message_start", message: { usage: { input_tokens: 20, output_tokens: 1 } } },
      { type: "content_block_start", content_block: { type: "tool_use", id: "toolu_1", name: "check_open_slots" } },
      { type: "content_block_delta", delta: { type: "input_json_delta", partial_json: "{\"date\":\"2026-12-12\"}" } },
      { type: "content_block_stop" },
      { type: "message_delta", usage: { input_tokens: 20, output_tokens: 8 } },
    ],
    [
      { type: "message_start", message: { usage: { input_tokens: 30, output_tokens: 1 } } },
      { type: "content_block_delta", delta: { type: "text_delta", text: "4:00 PM is open. Tap **Book now**." } },
      { type: "message_delta", usage: { input_tokens: 30, output_tokens: 12 } },
    ],
  ]);
  const stream = await streamChatCompletion(model, {
    system: [{ type: "text", text: "facts" }],
    messages: [{ role: "user", content: "Are you available now?" }],
    tools: [tool],
    onComplete: async () => undefined,
  });
  const body = await new Response(stream).text();
  assert.deepEqual(calls, [{ date: "2026-12-12" }]);
  assert.match(body, /4:00 PM is open/);
  assert.doesNotMatch(body, /toolu_1/);
  assert.doesNotMatch(body, /partial_json/);
  assert.doesNotMatch(body, /check_open_slots/);
  assert.equal(model.calls, 2);
});
