const TENANT_ID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export type ToggleAiChatParseResult =
  | { ok: true; tenantId: string; aiChatEnabled: boolean }
  | { ok: false; error: string };

export function parseToggleAiChatBody(body: unknown): ToggleAiChatParseResult {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return { ok: false, error: "Invalid JSON" };
  }
  const record = body as { tenant_id?: unknown; ai_chat_enabled?: unknown };
  const tenantId = typeof record.tenant_id === "string" ? record.tenant_id.trim() : "";
  if (!tenantId) {
    return { ok: false, error: "tenant_id required" };
  }
  if (!TENANT_ID_RE.test(tenantId)) {
    return { ok: false, error: "Invalid tenant_id" };
  }
  if (typeof record.ai_chat_enabled !== "boolean") {
    return { ok: false, error: "ai_chat_enabled must be a boolean" };
  }
  return { ok: true, tenantId, aiChatEnabled: record.ai_chat_enabled };
}

export interface ToggleAiChatStore {
  updateAiChatEnabled(
    tenantId: string,
    enabled: boolean,
  ): Promise<{ preview_slug: string | null } | null>;
}

export type ToggleAiChatApplyResult =
  | { ok: true; ai_chat_enabled: boolean; preview_slug: string | null }
  | { ok: false; status: 404 | 500; error: string };

export async function applyAiChatToggle(
  store: ToggleAiChatStore,
  tenantId: string,
  enabled: boolean,
): Promise<ToggleAiChatApplyResult> {
  try {
    const updated = await store.updateAiChatEnabled(tenantId, enabled);
    if (!updated) {
      return { ok: false, status: 404, error: "Tenant not found" };
    }
    return {
      ok: true,
      ai_chat_enabled: enabled,
      preview_slug: updated.preview_slug,
    };
  } catch (error) {
    console.error("toggle-ai-chat failed:", error);
    return { ok: false, status: 500, error: "Failed to update AI chat" };
  }
}
