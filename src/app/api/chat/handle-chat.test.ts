import assert from "node:assert/strict";
import test from "node:test";
import type { ChatDependencies, ChatSite } from "./handle-chat";
import { handleChatPost } from "./handle-chat";

function site(overrides: Partial<ChatSite> = {}): ChatSite {
  return {
    tenantId: "tenant-1",
    aiChatEnabled: true,
    aiMonthlyMsgCap: 2,
    context: {
      businessName: "BraidsBySlim",
      services: [],
      bookingHours: null,
      deposit: null,
      bookingMode: "in_site_only",
    },
    ...overrides,
  };
}

function deps(overrides: Partial<ChatDependencies> = {}): ChatDependencies & {
  recorded: { tenantId: string; month: string; inputTokens: number; outputTokens: number }[];
  rateChecks: number;
} {
  const recorded: { tenantId: string; month: string; inputTokens: number; outputTokens: number }[] = [];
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
