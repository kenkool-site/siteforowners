import Anthropic from "@anthropic-ai/sdk";
import type { ChatTurn } from "@/lib/ai/chat-access";
import type { ChatSystemBlock } from "@/lib/ai/chat-context";
import { encodeSseEvent, type ChatSsePayload } from "@/lib/ai/chat-sse";

export const AI_CHAT_MODEL = "claude-haiku-4-5-20251001";
export const AI_CHAT_MAX_TOKENS = 400;

export interface ChatUsage {
  inputTokens: number;
  outputTokens: number;
}

export interface ChatStreamRequest {
  system: ChatSystemBlock[];
  messages: ChatTurn[];
  onComplete: (usage: ChatUsage) => Promise<void>;
}

interface TokenUsage {
  input_tokens: number | null;
  output_tokens?: number | null;
  cache_creation_input_tokens?: number | null;
  cache_read_input_tokens?: number | null;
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

function safeEnqueue(controller: ReadableStreamDefaultController<Uint8Array>, payload: ChatSsePayload): boolean {
  try {
    controller.enqueue(encodeSseEvent(payload));
    return true;
  } catch {
    return false;
  }
}

/**
 * Streams a Haiku reply as SSE. Usage is recorded only after the model
 * finishes a complete response.
 */
export function streamAnthropicReply(request: ChatStreamRequest): Promise<ReadableStream<Uint8Array>> {
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      let inputTokens = 0;
      let outputTokens = 0;
      let started = false;
      let clientGone = false;

      try {
        const response = await getClient().messages.create({
          model: AI_CHAT_MODEL,
          max_tokens: AI_CHAT_MAX_TOKENS,
          stream: true,
          system: request.system,
          messages: request.messages.map((message) => ({
            role: message.role,
            content: message.content,
          })),
        });

        for await (const event of response) {
          if (event.type === "message_start") {
            started = true;
            inputTokens = totalInputTokens(event.message.usage);
            outputTokens = event.message.usage.output_tokens ?? 0;
          } else if (event.type === "content_block_delta" && event.delta.type === "text_delta") {
            if (event.delta.text && !safeEnqueue(controller, { delta: event.delta.text })) {
              clientGone = true;
              break;
            }
          } else if (event.type === "message_delta") {
            inputTokens = totalInputTokens(event.usage);
            outputTokens = event.usage.output_tokens ?? outputTokens;
          }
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
        await request.onComplete({ inputTokens, outputTokens });
      } catch (error) {
        console.error("[api/chat] usage increment failed", error);
      }

      safeEnqueue(controller, { done: true });
      controller.close();
    },
  });

  return Promise.resolve(stream);
}
