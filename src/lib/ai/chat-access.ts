export type AiChatPlan = "site" | "site_ai";

export interface AiChatAccessInput {
  ai_chat_enabled: boolean;
  is_demo: boolean;
  plan: string | null;
  subscription_status: string | null;
}

const LIVE_AI_STATUSES = new Set(["active", "trialing"]);

/**
 * Public chat is on only when the founder enabled it AND either the tenant
 * is a demo or they are on the site_ai plan with a live trial/subscription.
 * past_due does not qualify — the assistant is the paid add-on, not the site.
 */
export function isAiChatAllowed(tenant: AiChatAccessInput): boolean {
  if (tenant.ai_chat_enabled !== true) return false;
  if (tenant.is_demo === true) return true;
  return tenant.plan === "site_ai" && LIVE_AI_STATUSES.has(tenant.subscription_status ?? "");
}

export function usageMonthKey(now = new Date()): string {
  const year = now.getUTCFullYear();
  const month = String(now.getUTCMonth() + 1).padStart(2, "0");
  return `${year}-${month}`;
}

export type ChatRole = "user" | "assistant";

export interface ChatTurn {
  role: ChatRole;
  content: string;
}

const MAX_TURNS = 10;
const MAX_MESSAGE_CHARS = 1500;
const MAX_COLLAPSED_CHARS = 4000;

export function normalizeChatMessages(input: unknown): ChatTurn[] | null {
  if (!Array.isArray(input) || input.length === 0) return null;

  const cleaned: ChatTurn[] = [];
  for (const item of input) {
    if (!item || typeof item !== "object") return null;
    const role = (item as { role?: unknown }).role;
    const content = (item as { content?: unknown }).content;
    if (role !== "user" && role !== "assistant") return null;
    if (typeof content !== "string") return null;
    const text = content.trim();
    if (!text) continue;
    if (text.length > MAX_MESSAGE_CHARS) return null;
    cleaned.push({ role, content: text });
  }

  if (cleaned.length === 0) return null;

  const collapsed = collapseRoles(cleaned);
  const windowed = lastUserTurns(collapsed, MAX_TURNS);
  const firstUser = windowed.findIndex((message) => message.role === "user");
  if (firstUser === -1) return null;
  const trimmed = windowed.slice(firstUser);
  if (trimmed[trimmed.length - 1]?.role !== "user") return null;
  return trimmed;
}

function collapseRoles(messages: ChatTurn[]): ChatTurn[] {
  const out: ChatTurn[] = [];
  for (const message of messages) {
    const prev = out[out.length - 1];
    if (prev && prev.role === message.role) {
      const joined = `${prev.content}\n\n${message.content}`;
      prev.content = joined.length > MAX_COLLAPSED_CHARS ? joined.slice(-MAX_COLLAPSED_CHARS) : joined;
    } else {
      out.push({ role: message.role, content: message.content });
    }
  }
  return out;
}

function lastUserTurns(messages: ChatTurn[], maxTurns: number): ChatTurn[] {
  let userCount = 0;
  let start = messages.length;
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i].role === "user") {
      userCount += 1;
      if (userCount > maxTurns) break;
    }
    start = i;
  }
  return messages.slice(start);
}

const SLUG_RE = /^[a-z0-9](?:[a-z0-9-]{0,126}[a-z0-9])?$/;

export function isChatSlug(value: unknown): value is string {
  return typeof value === "string" && SLUG_RE.test(value);
}
