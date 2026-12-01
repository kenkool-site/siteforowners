import { NextRequest, NextResponse } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  duplicatePreview,
  type DuplicatePreviewDb,
} from "@/lib/duplicate-preview";

function requireFounder(request: NextRequest): boolean {
  const adminPassword = process.env.ADMIN_PASSWORD || "";
  const cookie = request.cookies.get("admin_session")?.value;
  return !!adminPassword && cookie === adminPassword;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function adminStore(supabase: SupabaseClient): DuplicatePreviewDb {
  return {
    async loadPreview(slug) {
      const { data, error } = await supabase.from("previews").select("*").eq("slug", slug).maybeSingle();
      if (error) throw error;
      return asRecord(data);
    },
    async loadTenantByPreviewSlug(slug) {
      const { data, error } = await supabase
        .from("tenants")
        .select("*")
        .eq("preview_slug", slug)
        .maybeSingle();
      if (error) throw error;
      return asRecord(data);
    },
    async loadBookingSettings(tenantId) {
      const { data, error } = await supabase
        .from("booking_settings")
        .select("*")
        .eq("tenant_id", tenantId)
        .maybeSingle();
      if (error) throw error;
      return asRecord(data);
    },
    async isSlugTaken(slug) {
      const { data, error } = await supabase.from("previews").select("slug").eq("slug", slug).maybeSingle();
      if (error) throw error;
      return !!data;
    },
    async insertPreview(row) {
      const { error } = await supabase.from("previews").insert(row);
      if (!error) return { ok: true };
      const code = typeof error.code === "string" ? error.code : undefined;
      console.error("duplicate-preview insert failed:", error);
      return { ok: false, code };
    },
  };
}

export async function POST(request: NextRequest) {
  if (!requireFounder(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const slug = asRecord(body)?.slug;
  if (typeof slug !== "string" || !slug.trim()) {
    return NextResponse.json({ error: "slug required" }, { status: 400 });
  }

  try {
    const result = await duplicatePreview(adminStore(createAdminClient()), slug);
    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: result.status });
    }
    return NextResponse.json({
      slug: result.slug,
      edit_url: `/previews/${result.slug}/edit`,
    });
  } catch (error) {
    console.error("duplicate-preview failed:", error);
    return NextResponse.json({ error: "Failed to duplicate preview" }, { status: 500 });
  }
}
