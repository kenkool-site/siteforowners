import Anthropic from "@anthropic-ai/sdk";
import type { ChatTurn } from "@/lib/ai/chat-access";
import type { ChatSystemBlock } from "@/lib/ai/chat-context";
import { encodeSseEvent, type ChatSsePayload } from "@/lib/ai/chat-sse";

export const AI_CHAT_MODEL = "claude-haiku-4-5-20251001";
export const AI_CHAT_MAX_TOKENS = 400;

const MAX_TOOL_ROUNDS = 2;

export interface ChatUsage {
  inputTokens: number;
  outputTokens: number;
}

export interface ChatTool {
  name: string;
  description: string;
  input_schema: {
    type: "object";
    properties?: Record<string, unknown> | null;
    required?: string[] | null;
  };
  run: (input: unknown) => Promise<string>;
}

export interface ChatStreamRequest {
  system: ChatSystemBlock[];
  messages: ChatTurn[];
  tools?: ChatTool[];
  onComplete: (usage: ChatUsage) => Promise<void>;
}

interface TokenUsage {
  input_tokens: number | null;
  output_tokens?: number | null;
  cache_creation_input_tokens?: number | null;
  cache_read_input_tokens?: number | null;
}

type ChatContentBlock =
  | { type: "text"; text: string }
  | { type: "tool_use"; id: string; name: string; input: unknown }
  | { type: "tool_result"; tool_use_id: string; content: string; is_error?: boolean };

interface ChatApiMessage {
  role: "user" | "assistant";
  content: string | ChatContentBlock[];
}

export type ChatModelEvent =
  | { type: "message_start"; message: { usage: TokenUsage } }
  | {
      type: "content_block_start";
      content_block:
        | { type: "text"; text?: string }
        | { type: "tool_use"; id: string; name: string }
        | { type: string };
    }
  | {
      type: "content_block_delta";
      delta:
        | { type: "text_delta"; text: string }
        | { type: "input_json_delta"; partial_json: string }
        | { type: string };
    }
  | { type: "content_block_stop" }
  | { type: "message_delta"; usage: TokenUsage }
  | { type: string };

export interface ChatModelStream {
  stream(params: {
    system: ChatSystemBlock[];
    messages: ChatApiMessage[];
    tools?: ChatTool[];
    maxTokens: number;
  }): AsyncIterable<ChatModelEvent> | Promise<AsyncIterable<ChatModelEvent>>;
}

/** Billed input is uncached input plus cache write and cache read. */
export function totalInputTokens(usage: TokenUsage): number {
  return (usage.input_tokens ?? 0)
    + (usage.cache_creation_input_tokens ?? 0)
    + (usage.cache_read_input_tokens ?? 0);
}

let client: Anthropic | null = null;

function getClient(): Anthropic {
  if (!client) client = new Anthropic();
  return client;
}

function anthropicStream(): ChatModelStream {
  return {
    async stream(params) {
      const response = await getClient().messages.create({
        model: AI_CHAT_MODEL,
        max_tokens: params.maxTokens,
        stream: true,
        system: params.system,
        messages: params.messages,
        ...(params.tools && params.tools.length > 0
          ? {
              tools: params.tools.map((tool) => ({
                name: tool.name,
                description: tool.description,
                input_schema: tool.input_schema,
              })),
            }
          : {}),
      });
      return response as AsyncIterable<ChatModelEvent>;
    },
  };
}

function safeEnqueue(controller: ReadableStreamDefaultController<Uint8Array>, payload: ChatSsePayload): boolean {
  try {
    controller.enqueue(encodeSseEvent(payload));
    return true;
  } catch {
    return false;
  }
}

/**
 * Streams a Haiku reply as SSE. On native booking sites the model may call
 * check_open_slots; tool JSON is never forwarded, and the final answer still
 * streams token by token. Usage is recorded only after a complete response.
 */
export function streamAnthropicReply(request: ChatStreamRequest): Promise<ReadableStream<Uint8Array>> {
  return streamChatCompletion(anthropicStream(), request);
}

export function streamChatCompletion(
  model: ChatModelStream,
  request: ChatStreamRequest,
): Promise<ReadableStream<Uint8Array>> {
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const tools = request.tools ?? [];
      let messages: ChatApiMessage[] = request.messages.map((message) => ({
        role: message.role,
        content: message.content,
      }));
      let totalIn = 0;
      let totalOut = 0;
      let started = false;
      let clientGone = false;
      let toolsLeft = tools.length > 0 ? MAX_TOOL_ROUNDS : 0;

      try {
        while (!clientGone) {
          const round = await readRound(model, {
            system: request.system,
            messages,
            tools: toolsLeft > 0 ? tools : undefined,
            maxTokens: AI_CHAT_MAX_TOKENS,
          }, controller);
          if (round.clientGone) {
            clientGone = true;
            break;
          }
          if (!round.started) {
            safeEnqueue(controller, { error: "unavailable" });
            controller.close();
            return;
          }
          started = true;
          totalIn += round.inputTokens;
          totalOut += round.outputTokens;
          if (round.toolUses.length === 0 || toolsLeft <= 0) break;
          toolsLeft -= 1;
          messages = [
            ...messages,
            { role: "assistant", content: round.assistant },
            { role: "user", content: await toolResults(tools, round.toolUses) },
          ];
        }
      } catch (error) {
        console.error("[api/chat] stream failed", error);
        safeEnqueue(controller, { error: "unavailable" });
        controller.close();
        return;
      }

      if (clientGone) {
        controller.close();
        return;
      }

      if (!started) {
        safeEnqueue(controller, { error: "unavailable" });
        controller.close();
        return;
      }

      try {
        await request.onComplete({ inputTokens: totalIn, outputTokens: totalOut });
      } catch (error) {
        console.error("[api/chat] usage increment failed", error);
      }

      safeEnqueue(controller, { done: true });
      controller.close();
    },
  });

  return Promise.resolve(stream);
}

interface ToolUse {
  id: string;
  name: string;
  input: unknown;
}

interface RoundResult {
  started: boolean;
  clientGone: boolean;
  inputTokens: number;
  outputTokens: number;
  assistant: ChatContentBlock[];
  toolUses: ToolUse[];
}

async function readRound(
  model: ChatModelStream,
  params: {
    system: ChatSystemBlock[];
    messages: ChatApiMessage[];
    tools?: ChatTool[];
    maxTokens: number;
  },
  controller: ReadableStreamDefaultController<Uint8Array>,
): Promise<RoundResult> {
  const events = await model.stream(params);
  let started = false;
  let roundIn = 0;
  let roundOut = 0;
  let text = "";
  const assistant: ChatContentBlock[] = [];
  const toolUses: ToolUse[] = [];
  let current: { id: string; name: string; json: string } | null = null;

  const flushText = () => {
    if (!text) return;
    assistant.push({ type: "text", text });
    text = "";
  };

  for await (const event of events) {
    if (event.type === "message_start" && "message" in event) {
      started = true;
      roundIn = totalInputTokens(event.message.usage);
      roundOut = event.message.usage.output_tokens ?? 0;
      continue;
    }
    if (event.type === "content_block_start" && "content_block" in event) {
      const block = event.content_block;
      if (block.type === "tool_use" && "id" in block && "name" in block) {
        flushText();
        current = { id: block.id, name: block.name, json: "" };
      }
      continue;
    }
    if (event.type === "content_block_delta" && "delta" in event) {
      const delta = event.delta;
      if (delta.type === "text_delta" && "text" in delta && delta.text) {
        text += delta.text;
        if (!safeEnqueue(controller, { delta: delta.text })) {
          return { started, clientGone: true, inputTokens: roundIn, outputTokens: roundOut, assistant, toolUses };
        }
      } else if (delta.type === "input_json_delta" && "partial_json" in delta && current) {
        current.json += delta.partial_json;
      }
      continue;
    }
    if (event.type === "content_block_stop" && current) {
      toolUses.push({ id: current.id, name: current.name, input: parseToolInput(current.json) });
      assistant.push({
        type: "tool_use",
        id: current.id,
        name: current.name,
        input: parseToolInput(current.json),
      });
      current = null;
      continue;
    }
    if (event.type === "message_delta" && "usage" in event) {
      const nextIn = totalInputTokens(event.usage);
      if (nextIn > 0) roundIn = nextIn;
      if (typeof event.usage.output_tokens === "number") roundOut = event.usage.output_tokens;
    }
  }

  flushText();
  return { started, clientGone: false, inputTokens: roundIn, outputTokens: roundOut, assistant, toolUses };
}

async function toolResults(tools: ChatTool[], uses: ToolUse[]): Promise<ChatContentBlock[]> {
  const results: ChatContentBlock[] = [];
  for (const use of uses) {
    const tool = tools.find((candidate) => candidate.name === use.name);
    let content = "That lookup is not available. Do not invent open times.";
    let isError = true;
    if (tool) {
      try {
        content = (await tool.run(use.input)).slice(0, 4000);
        isError = false;
      } catch (error) {
        console.error("[api/chat] tool failed", error);
        content = "The calendar could not be read just now. Do not invent open times.";
      }
    }
    results.push({ type: "tool_result", tool_use_id: use.id, content, ...(isError ? { is_error: true } : {}) });
  }
  return results;
}

function parseToolInput(json: string): unknown {
  const trimmed = json.trim();
  if (!trimmed) return {};
  try {
    return JSON.parse(trimmed) as unknown;
  } catch {
    return {};
  }
}
