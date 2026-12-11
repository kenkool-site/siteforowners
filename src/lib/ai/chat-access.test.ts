import assert from "node:assert/strict";
import test from "node:test";
import { isAiChatAllowed, isChatSlug, normalizeChatMessages, usageMonthKey } from "./chat-access";

test("isAiChatAllowed: demo with the switch on", () => {
  assert.equal(
    isAiChatAllowed({
      ai_chat_enabled: true,
      is_demo: true,
      plan: "site",
      subscription_status: "trialing",
    }),
    true,
  );
});

test("isAiChatAllowed: site_ai active or trialing", () => {
  assert.equal(
    isAiChatAllowed({
      ai_chat_enabled: true,
      is_demo: false,
      plan: "site_ai",
      subscription_status: "active",
    }),
    true,
  );
  assert.equal(
    isAiChatAllowed({
      ai_chat_enabled: true,
      is_demo: false,
      plan: "site_ai",
      subscription_status: "trialing",
    }),
    true,
  );
});

test("isAiChatAllowed: rejects website-only, past_due, and a disabled switch", () => {
  assert.equal(
    isAiChatAllowed({
      ai_chat_enabled: true,
      is_demo: false,
      plan: "site",
      subscription_status: "active",
    }),
    false,
  );
  assert.equal(
    isAiChatAllowed({
      ai_chat_enabled: true,
      is_demo: false,
      plan: "site_ai",
      subscription_status: "past_due",
    }),
    false,
  );
  assert.equal(
    isAiChatAllowed({
      ai_chat_enabled: false,
      is_demo: true,
      plan: "site_ai",
      subscription_status: "active",
    }),
    false,
  );
});

test("usageMonthKey uses the UTC year and month", () => {
  assert.equal(usageMonthKey(new Date("2026-12-11T23:30:00Z")), "2026-12");
  assert.equal(usageMonthKey(new Date("2026-01-01T00:30:00Z")), "2026-01");
});

test("normalizeChatMessages keeps the last 10 user turns and requires a user ending", () => {
  const messages = [];
  for (let i = 0; i < 12; i++) {
    messages.push({ role: "user", content: `question ${i}` });
    messages.push({ role: "assistant", content: `answer ${i}` });
  }
  messages.push({ role: "user", content: "latest" });
  const normalized = normalizeChatMessages(messages);
  assert.ok(normalized);
  assert.equal(normalized[0].content, "question 3");
  assert.equal(normalized.at(-1)?.content, "latest");
  assert.equal(normalized.filter((message) => message.role === "user").length, 10);
});

test("normalizeChatMessages drops a leading assistant reply and rejects empty or oversized input", () => {
  const normalized = normalizeChatMessages([
    { role: "assistant", content: "hello" },
    { role: "user", content: "hours?" },
  ]);
  assert.deepEqual(normalized, [{ role: "user", content: "hours?" }]);
  assert.equal(normalizeChatMessages([{ role: "assistant", content: "only" }]), null);
  assert.equal(normalizeChatMessages([{ role: "user", content: "x".repeat(1501) }]), null);
  assert.equal(isChatSlug("braidsbyslim"), true);
  assert.equal(isChatSlug("Braids"), false);
  assert.equal(isChatSlug("../etc"), false);
});
