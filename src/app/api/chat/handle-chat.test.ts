import assert from "node:assert/strict";
import test from "node:test";
import type { SlotLookupRequest } from "@/lib/ai/chat-availability";
import type { ChatTool } from "./chat-stream";
import type { ChatDependencies, ChatSite } from "./handle-chat";
import { handleChatPost } from "./handle-chat";

function site(overrides: Partial<ChatSite> = {}): ChatSite {
  return {
    tenantId: "tenant-1",
    slug: "braidsbyslim",
    timeZone: "America/New_York",
    aiChatEnabled: true,
    aiMonthlyMsgCap: 2,
    context: {
      businessName: "BraidsBySlim",
      services: [{ name: "Knotless", price: "$180", duration_minutes: 180 }],
      bookingHours: null,
      deposit: null,
      bookingMode: "in_site_only",
      businessType: "braids",
      timeZone: "America/New_York",
    },
    ...overrides,
  };
}

function deps(overrides: Partial<ChatDependencies> = {}): ChatDependencies & {
  recorded: { tenantId: string; month: string; inputTokens: number; outputTokens: number }[];
  lookups: SlotLookupRequest[];
  rateChecks: number;
} {
  const recorded: { tenantId: string; month: string; inputTokens: number; outputTokens: number }[] = [];
  const lookups: SlotLookupRequest[] = [];
  const base: ChatDependencies = {
    loadSite: async () => site(),
    resolveHostTenantId: async () => null,
    checkRateLimit: async () => true,
    hashIp: (ip) => `hash:${ip}`,
    getClientIp: () => "1.2.3.4",
    readUsage: async () => 0,
    recordUsage: async (tenantId, month, usage) => {
      recorded.push({ tenantId, month, inputTokens: usage.inputTokens, outputTokens: usage.outputTokens });
    },
    now: () => new Date("2026-12-12T20:30:00.000Z"),
    lookupOpenSlots: async (request) => {
      lookups.push(request);
      return [{
        date: request.dates[0] ?? "2026-12-12",
        label: "Saturday, December 12, 2026",
        closed: false,
        services: request.services.map((service) => ({
          ...service,
          slots: ["4:00 PM", "5:00 PM"],
        })),
      }];
    },
    streamReply: async ({ onComplete }) => {
      await onComplete({ inputTokens: 12, outputTokens: 4 });
      return new ReadableStream({
        start(controller) {
          controller.enqueue(new TextEncoder().encode("data: {\"delta\":\"Hi\"}\n\n"));
          controller.close();
        },
      });
    },
  };
  return {
    ...base,
    ...overrides,
    recorded,
    lookups,
    rateChecks: 0,
  };
}

function post(body: unknown): Request {
  return new Request("https://braidsbyslim.siteforowners.com/api/chat", {
    method: "POST",
    headers: { "content-type": "application/json", host: "braidsbyslim.siteforowners.com" },
    body: JSON.stringify(body),
  });
}

test("handleChatPost streams a reply and records usage after completion", async () => {
  const dependencies = deps();
  const response = await handleChatPost(
    post({ slug: "braidsbyslim", messages: [{ role: "user", content: "What are your hours?" }] }),
    dependencies,
  );
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type") || "", /text\/event-stream/);
  assert.equal(await response.text(), "data: {\"delta\":\"Hi\"}\n\n");
  assert.equal(dependencies.recorded.length, 1);
  assert.equal(dependencies.recorded[0].inputTokens, 12);
  assert.equal(dependencies.recorded[0].outputTokens, 4);
  assert.equal(dependencies.lookups.length, 0);
});

test("handleChatPost blocks a disabled tenant before rate limiting", async () => {
  let rateChecks = 0;
  const response = await handleChatPost(
    post({ slug: "braidsbyslim", messages: [{ role: "user", content: "Hi" }] }),
    deps({
      loadSite: async () => site({ aiChatEnabled: false }),
      checkRateLimit: async () => {
        rateChecks += 1;
        return true;
      },
    }),
  );
  assert.equal(response.status, 403);
  assert.deepEqual(await response.json(), { error: "disabled" });
  assert.equal(rateChecks, 0);
});

test("handleChatPost rate limits and enforces the monthly cap", async () => {
  const limited = await handleChatPost(
    post({ slug: "braidsbyslim", messages: [{ role: "user", content: "Hi" }] }),
    deps({ checkRateLimit: async () => false }),
  );
  assert.equal(limited.status, 429);
  assert.deepEqual(await limited.json(), { error: "rate_limited" });

  const capped = await handleChatPost(
    post({ slug: "braidsbyslim", messages: [{ role: "user", content: "Hi" }] }),
    deps({ readUsage: async () => 2 }),
  );
  assert.equal(capped.status, 429);
  assert.deepEqual(await capped.json(), { error: "monthly_cap" });
});

test("handleChatPost rejects a slug that belongs to a different host tenant", async () => {
  const response = await handleChatPost(
    post({ slug: "braidsbyslim", messages: [{ role: "user", content: "Hi" }] }),
    deps({ resolveHostTenantId: async () => "someone-else" }),
  );
  assert.equal(response.status, 403);
});

test("native availability questions load live slots and external schedulers do not", async () => {
  const nativeLookups: SlotLookupRequest[] = [];
  let nativeSystem = "";
  let nativeTools: ChatTool[] | undefined;
  const native = await handleChatPost(
    post({ slug: "braidsbyslim", messages: [{ role: "user", content: "Are you available now?" }] }),
    deps({
      now: () => new Date("2026-12-12T03:30:00.000Z"),
      lookupOpenSlots: async (request) => {
        nativeLookups.push(request);
        return [{
          date: request.dates[0] ?? "",
          label: "Friday, December 11, 2026",
          closed: false,
          services: request.services.map((service) => ({ ...service, slots: ["4:00 PM"] })),
        }];
      },
      streamReply: async ({ system, tools, onComplete }) => {
        nativeSystem = system.map((block) => block.text).join("\n");
        nativeTools = tools;
        await onComplete({ inputTokens: 3, outputTokens: 1 });
        return new ReadableStream({
          start(controller) {
            controller.close();
          },
        });
      },
    }),
  );
  assert.equal(native.status, 200);
  assert.equal(nativeLookups.length, 1);
  assert.deepEqual(nativeLookups[0].dates, ["2026-12-11"]);
  assert.equal(nativeLookups[0].services[0]?.name, "Knotless");
  assert.equal(nativeLookups[0].services[0]?.durationMinutes, 180);
  assert.equal(nativeLookups[0].timeZone, "America/New_York");
  assert.match(nativeSystem, /4:00 PM/);
  assert.match(nativeSystem, /tap Book now/i);
  assert.doesNotMatch(nativeSystem, /cannot see the live calendar/i);
  assert.doesNotMatch(nativeSystem, /cannot see that scheduler/i);
  assert.equal(nativeTools?.[0]?.name, "check_open_slots");
  const beforeTool = nativeLookups.length;
  const toolResult = await nativeTools?.[0]?.run({ date: "2026-12-19", service_name: "Knotless" });
  assert.equal(nativeLookups.length, beforeTool + 1);
  assert.deepEqual(nativeLookups.at(-1)?.dates, ["2026-12-19"]);
  assert.match(toolResult ?? "", /LIVE OPENINGS/);

  const externalLookups: SlotLookupRequest[] = [];
  let externalSystem = "";
  let externalTools: ChatTool[] | undefined;
  const externalDeps = deps({
    loadSite: async () => site({
      context: {
        businessName: "BraidsBySlim",
        services: [{ name: "Knotless", price: "$180", duration_minutes: 180 }],
        bookingHours: null,
        deposit: null,
        bookingMode: "external_only",
        bookingUrl: "https://glossgenius.com/slim",
        businessType: "braids",
      },
    }),
    lookupOpenSlots: async (request) => {
      externalLookups.push(request);
      return [];
    },
    streamReply: async ({ system, tools }) => {
      externalSystem = system.map((block) => block.text).join("\n");
      externalTools = tools;
      return new ReadableStream({
        start(controller) {
          controller.close();
        },
      });
    },
  });
  const external = await handleChatPost(
    post({ slug: "braidsbyslim", messages: [{ role: "user", content: "Are you available now?" }] }),
    externalDeps,
  );
  assert.equal(external.status, 200);
  assert.equal(externalLookups.length, 0);
  assert.equal(externalTools, undefined);
  assert.match(externalSystem, /glossgenius.com\/slim/);
  assert.match(externalSystem, /cannot see that scheduler's live calendar/);
  assert.doesNotMatch(externalSystem, /LIVE OPENINGS as of/);

  const booksyLookups: SlotLookupRequest[] = [];
  await handleChatPost(
    post({ slug: "braidsbyslim", messages: [{ role: "user", content: "Anything open today?" }] }),
    deps({
      loadSite: async () => site({
        context: {
          businessName: "BraidsBySlim",
          services: [],
          bookingHours: null,
          deposit: null,
          bookingMode: "both",
          bookingUrl: "https://booksy.com/slim",
          businessType: "braids",
        },
      }),
      lookupOpenSlots: async (request) => {
        booksyLookups.push(request);
        return [];
      },
    }),
  );
  assert.equal(booksyLookups.length, 0);

  const hiddenLookups: SlotLookupRequest[] = [];
  await handleChatPost(
    post({ slug: "braidsbyslim", messages: [{ role: "user", content: "Do you have openings Saturday afternoon?" }] }),
    deps({
      loadSite: async () => site({
        context: {
          businessName: "BraidsBySlim",
          services: [],
          bookingHours: null,
          deposit: null,
          bookingMode: "in_site_only",
          showBooking: false,
          businessType: "braids",
        },
      }),
      lookupOpenSlots: async (request) => {
        hiddenLookups.push(request);
        return [];
      },
    }),
  );
  assert.equal(hiddenLookups.length, 0);
});
