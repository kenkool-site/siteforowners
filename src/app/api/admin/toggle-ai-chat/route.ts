import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { revalidateTenantSite } from "@/lib/revalidate-tenant-site";
import {
  applyAiChatToggle,
  parseToggleAiChatBody,
} from "./toggle-ai-chat-logic";

function requireFounder(request: NextRequest): boolean {
  const adminPassword = process.env.ADMIN_PASSWORD || "";
  const cookie = request.cookies.get("admin_session")?.value;
  return !!adminPassword && cookie === adminPassword;
}

/**
 * Founder-only switch for the public website assistant. Writes
 * `tenants.ai_chat_enabled` for one tenant and revalidates that tenant's
 * cached public pages so the ChatWidget appears or disappears without a
 * redeploy. Uses the service-role client; never the browser anon key.
 */
export async function POST(request: NextRequest) {
  if (!requireFounder(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  let parsed: unknown;
  try {
    parsed = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const body = parseToggleAiChatBody(parsed);
  if (!body.ok) {
    return NextResponse.json({ error: body.error }, { status: 400 });
  }

  const supabase = createAdminClient();
  const result = await applyAiChatToggle(
    {
      async updateAiChatEnabled(tenantId, enabled) {
        const { data, error } = await supabase
          .from("tenants")
          .update({
            ai_chat_enabled: enabled,
            updated_at: new Date().toISOString(),
          })
          .eq("id", tenantId)
          .select("preview_slug")
          .maybeSingle();
        if (error) throw error;
        if (!data) return null;
        return {
          preview_slug: (data.preview_slug as string | null) ?? null,
        };
      },
    },
    body.tenantId,
    body.aiChatEnabled,
  );

  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: result.status });
  }

  if (result.preview_slug) revalidateTenantSite(result.preview_slug);

  return NextResponse.json({ ai_chat_enabled: result.ai_chat_enabled });
}
