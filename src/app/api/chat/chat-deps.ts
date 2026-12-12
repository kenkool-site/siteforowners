import { checkRateLimit, getClientIp, hashIp } from "@/lib/api-rate-limit";
import { resolveTenantByHost } from "@/lib/admin-auth";
import { readBookingUrl, readShowBooking } from "@/lib/ai/chat-booking";
import type { ChatContextInput } from "@/lib/ai/chat-context";
import { inferSiteTimeZone } from "@/lib/site-clock";
import { createAdminClient } from "@/lib/supabase/admin";
import { getSiteData, type SiteData } from "@/app/site/[slug]/getSiteData";
import type { ChatDependencies, ChatSite } from "./handle-chat";
import { loadOpenSlots } from "./load-open-slots";
import { streamAnthropicReply, type ChatUsage } from "./chat-stream";

function contextFromSite(site: SiteData): ChatContextInput {
  const preview = site.preview;
  return {
    businessName: preview.business_name,
    services: Array.isArray(preview.services) ? preview.services : [],
    serviceDescriptions: preview.generated_copy?.en?.service_descriptions ?? null,
    bookingHours: site.bookingHours,
    previewHours: preview.hours ?? null,
    bookingPolicies: preview.booking_policies ?? null,
    deposit: site.depositSettings ?? null,
    address: preview.address ?? null,
    phone: preview.phone ?? null,
    bookingUrl: readBookingUrl(preview),
    bookingMode: site.bookingMode,
    businessType: preview.business_type,
    showBooking: readShowBooking(preview),
    timeZone: inferSiteTimeZone(preview.address),
    aiFaq: preview.ai_faq ?? null,
  };
}

async function loadSite(slug: string): Promise<ChatSite | null> {
  const site = await getSiteData(slug);
  if (!site?.tenantId) return null;
  return {
    tenantId: site.tenantId,
    slug,
    timeZone: inferSiteTimeZone(site.preview.address),
    aiChatEnabled: site.aiChatEnabled,
    aiMonthlyMsgCap: site.aiMonthlyMsgCap,
    context: contextFromSite(site),
  };
}

async function resolveHostTenantId(host: string): Promise<string | null> {
  const tenant = await resolveTenantByHost(host);
  return tenant?.id ?? null;
}

async function readUsage(tenantId: string, month: string): Promise<number> {
  const supabase = createAdminClient();
  const { data, error } = await supabase
    .from("ai_chat_usage")
    .select("messages")
    .eq("tenant_id", tenantId)
    .eq("month", month)
    .maybeSingle();
  if (error) throw error;
  return typeof data?.messages === "number" ? data.messages : 0;
}

async function recordUsage(tenantId: string, month: string, usage: ChatUsage): Promise<void> {
  const supabase = createAdminClient();
  const { error } = await supabase.rpc("increment_ai_chat_usage", {
    p_tenant_id: tenantId,
    p_month: month,
    p_input_tokens: usage.inputTokens,
    p_output_tokens: usage.outputTokens,
  });
  if (error) throw error;
}

export const chatDependencies: ChatDependencies = {
  loadSite,
  resolveHostTenantId,
  checkRateLimit,
  hashIp,
  getClientIp,
  readUsage,
  recordUsage,
  now: () => new Date(),
  lookupOpenSlots: loadOpenSlots,
  streamReply: streamAnthropicReply,
};
