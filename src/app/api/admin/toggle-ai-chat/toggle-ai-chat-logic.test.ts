import assert from "node:assert/strict";
import test from "node:test";
import {
  applyAiChatToggle,
  parseToggleAiChatBody,
  type ToggleAiChatStore,
} from "./toggle-ai-chat-logic";

const TENANT_ID = "a64f7eb4-40ca-4194-ae7d-4346145399fe";

test("parseToggleAiChatBody accepts a tenant UUID and boolean flag", () => {
  const parsed = parseToggleAiChatBody({
    tenant_id: `  ${TENANT_ID}  `,
    ai_chat_enabled: true,
  });
  assert.deepEqual(parsed, {
    ok: true,
    tenantId: TENANT_ID,
    aiChatEnabled: true,
  });
});

test("parseToggleAiChatBody rejects missing, non-UUID, and non-boolean input", () => {
  assert.equal(parseToggleAiChatBody(null).ok, false);
  assert.equal(parseToggleAiChatBody({ ai_chat_enabled: true }).ok, false);
  assert.equal(
    parseToggleAiChatBody({ tenant_id: "preview-lolat", ai_chat_enabled: true }).ok,
    false,
  );
  assert.equal(
    parseToggleAiChatBody({ tenant_id: TENANT_ID, ai_chat_enabled: "true" }).ok,
    false,
  );
});

test("applyAiChatToggle writes only the requested tenant and returns its slug", async () => {
  const writes: Array<{ tenantId: string; enabled: boolean }> = [];
  const store: ToggleAiChatStore = {
    async updateAiChatEnabled(tenantId, enabled) {
      writes.push({ tenantId, enabled });
      if (tenantId !== TENANT_ID) return null;
      return { preview_slug: "lolat-african-hair" };
    },
  };

  const result = await applyAiChatToggle(store, TENANT_ID, true);
  assert.deepEqual(result, {
    ok: true,
    ai_chat_enabled: true,
    preview_slug: "lolat-african-hair",
  });
  assert.deepEqual(writes, [{ tenantId: TENANT_ID, enabled: true }]);
});

test("applyAiChatToggle returns 404 when the tenant row is missing", async () => {
  const store: ToggleAiChatStore = {
    async updateAiChatEnabled() {
      return null;
    },
  };
  const result = await applyAiChatToggle(store, TENANT_ID, false);
  assert.deepEqual(result, { ok: false, status: 404, error: "Tenant not found" });
});
