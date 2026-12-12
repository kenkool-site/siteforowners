import { aiChatBucket } from "@/lib/api-rate-limit";
import {
  isChatSlug,
  normalizeChatMessages,
  usageMonthKey,
  type ChatTurn,
} from "@/lib/ai/chat-access";
import { nativeInChatBookingEnabled } from "@/lib/ai/chat-booking";
import {
  createCheckOpenSlotsTool,
  formatLiveOpenings,
  LIVE_OPENINGS_UNAVAILABLE,
  planAvailabilityLookup,
  type SlotLookupDay,
  type SlotLookupRequest,
} from "@/lib/ai/chat-availability";
import { buildChatSystem, type ChatContextInput, type ChatSystemBlock } from "@/lib/ai/chat-context";
import type { ChatTool, ChatUsage } from "./chat-stream";

export const AI_CHAT_WINDOW_SECONDS = 10 * 60;
export const AI_CHAT_MAX_REQUESTS = 20;

const MAX_BODY_CHARS = 100_000;

export interface ChatSite {
  tenantId: string;
  slug: string;
  timeZone: string;
  aiChatEnabled: boolean;
  aiMonthlyMsgCap: number;
  context: ChatContextInput;
}

export interface ChatDependencies {
  loadSite: (slug: string) => Promise<ChatSite | null>;
  resolveHostTenantId: (host: string) => Promise<string | null>;
  checkRateLimit: (bucket: string, windowSeconds: number, maxRequests: number) => Promise<boolean>;
  hashIp: (ip: string) => string;
  getClientIp: (headers: Headers) => string;
  readUsage: (tenantId: string, month: string) => Promise<number>;
  recordUsage: (tenantId: string, month: string, usage: ChatUsage) => Promise<void>;
  now: () => Date;
  lookupOpenSlots: (request: SlotLookupRequest) => Promise<SlotLookupDay[]>;
  streamReply: (request: {
    system: ChatSystemBlock[];
    messages: ChatTurn[];
    tools?: ChatTool[];
    onComplete: (usage: ChatUsage) => Promise<void>;
  }) => Promise<ReadableStream<Uint8Array>>;
}

type ChatErrorCode = "invalid" | "disabled" | "rate_limited" | "monthly_cap" | "unavailable";

function json(error: ChatErrorCode, status: number): Response {
  return new Response(JSON.stringify({ error }), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

export async function handleChatPost(request: Request, deps: ChatDependencies): Promise<Response> {
  let raw: string;
  try {
    raw = await request.text();
  } catch {
    return json("invalid", 400);
  }
  if (raw.length > MAX_BODY_CHARS) return json("invalid", 413);

  let body: unknown;
  try {
    body = JSON.parse(raw) as unknown;
  } catch {
    return json("invalid", 400);
  }
  if (!body || typeof body !== "object") return json("invalid", 400);

  const slug = (body as { slug?: unknown }).slug;
  const messages = normalizeChatMessages((body as { messages?: unknown }).messages);
  if (!isChatSlug(slug) || !messages) return json("invalid", 400);

  const host = request.headers.get("host") || "";
  let site: ChatSite | null;
  let hostTenantId: string | null;
  try {
    [site, hostTenantId] = await Promise.all([
      deps.loadSite(slug),
      deps.resolveHostTenantId(host),
    ]);
  } catch (error) {
    console.error("[api/chat] tenant lookup failed", error);
    return json("unavailable", 503);
  }

  if (!site || !site.aiChatEnabled) return json("disabled", 403);
  if (hostTenantId && hostTenantId !== site.tenantId) return json("disabled", 403);

  const ipHash = deps.hashIp(deps.getClientIp(request.headers));
  const allowed = await deps.checkRateLimit(
    aiChatBucket(site.tenantId, ipHash),
    AI_CHAT_WINDOW_SECONDS,
    AI_CHAT_MAX_REQUESTS,
  );
  if (!allowed) return json("rate_limited", 429);

  const month = usageMonthKey();
  let used: number;
  try {
    used = await deps.readUsage(site.tenantId, month);
  } catch (error) {
    console.error("[api/chat] usage read failed", error);
    return json("unavailable", 503);
  }
  if (used >= site.aiMonthlyMsgCap) return json("monthly_cap", 429);

  const nativeBooking = nativeInChatBookingEnabled({
    bookingMode: site.context.bookingMode,
    bookingUrl: site.context.bookingUrl,
    businessType: site.context.businessType,
    showBooking: site.context.showBooking,
  });
  const now = deps.now();
  let liveOpenings: string | null = null;
  let tools: ChatTool[] | undefined;
  if (nativeBooking) {
    const plan = planAvailabilityLookup({
      messages,
      services: site.context.services,
      timeZone: site.timeZone,
      now,
    });
    if (plan) {
      try {
        const days = await deps.lookupOpenSlots({
          slug: site.slug,
          dates: plan.dates,
          services: plan.services,
          timeZone: site.timeZone,
          now,
        });
        liveOpenings = formatLiveOpenings({
          days,
          timeZone: site.timeZone,
          now,
          timeOfDay: plan.timeOfDay,
        });
      } catch (error) {
        console.error("[api/chat] availability lookup failed", error);
        liveOpenings = LIVE_OPENINGS_UNAVAILABLE;
      }
    }
    tools = [createCheckOpenSlotsTool({
      slug: site.slug,
      services: site.context.services,
      timeZone: site.timeZone,
      now: deps.now,
      lookup: deps.lookupOpenSlots,
    })];
  }

  let stream: ReadableStream<Uint8Array>;
  try {
    stream = await deps.streamReply({
      system: buildChatSystem(site.context, { liveOpenings }),
      messages,
      tools,
      onComplete: async (usage) => {
        await deps.recordUsage(site.tenantId, month, usage);
      },
    });
  } catch (error) {
    console.error("[api/chat] failed to start stream", error);
    return json("unavailable", 503);
  }

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      "X-Accel-Buffering": "no",
    },
  });
}
