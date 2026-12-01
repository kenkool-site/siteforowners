import {
  pendingBookingFromTenant,
  type PendingBookingSnapshot,
} from "@/lib/pending-booking-settings";

const COPY_WINDOW_MS = 30 * 24 * 60 * 60 * 1000;
const COPY_NAME = /^(.*) \(copy(?: (\d+))?\)$/;

/** Identity and lifecycle fields. Sharing them would relink the source's compare group, stats, or selection. */
const CLEARED_KEYS = new Set([
  "id",
  "slug",
  "created_at",
  "expires_at",
  "updated_at",
  "view_count",
  "converted",
  "is_selected",
  "group_id",
  "variant_label",
]);

export interface CanonicalPreviewSettings {
  booking_mode: string | null;
  notification_email: string | null;
  deposit_required: boolean;
  deposit_mode: string | null;
  deposit_value: number | string | null;
  deposit_cashapp: string | null;
  deposit_zelle: string | null;
  deposit_other_label: string | null;
  deposit_other_value: string | null;
}

export interface DuplicatePreviewDb {
  loadPreview(slug: string): Promise<Record<string, unknown> | null>;
  loadTenantByPreviewSlug(slug: string): Promise<Record<string, unknown> | null>;
  loadBookingSettings(tenantId: string): Promise<Record<string, unknown> | null>;
  isSlugTaken(slug: string): Promise<boolean>;
  insertPreview(row: Record<string, unknown>): Promise<{ ok: true } | { ok: false; code?: string }>;
}

export type DuplicatePreviewResult =
  | { ok: true; slug: string }
  | { ok: false; status: number; error: string };

export function duplicateBusinessName(name: string): string {
  const trimmed = name.trim();
  const match = COPY_NAME.exec(trimmed);
  if (!match) return trimmed ? `${trimmed} (copy)` : "(copy)";
  const base = match[1];
  const next = match[2] ? Number(match[2]) + 1 : 2;
  return `${base} (copy ${next})`;
}

/** `base-copy`, then `base-copy-2`, … The source's own slug is never reused. */
export function nextDuplicateSlug(sourceSlug: string, isTaken: (candidate: string) => boolean): string {
  const root = sourceSlug.replace(/-copy(?:-\d+)?$/, "") || "preview";
  const first = `${root}-copy`;
  if (!isTaken(first)) return first;
  for (let n = 2; n <= 999; n++) {
    const candidate = `${root}-copy-${n}`;
    if (!isTaken(candidate)) return candidate;
  }
  throw new Error("nextDuplicateSlug: no available slug");
}

function asNullableString(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

function asDepositValue(value: unknown): number | string | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "") return value;
  return null;
}

const EMPTY_DEPOSIT: Omit<CanonicalPreviewSettings, "booking_mode" | "notification_email"> = {
  deposit_required: false,
  deposit_mode: null,
  deposit_value: null,
  deposit_cashapp: null,
  deposit_zelle: null,
  deposit_other_label: null,
  deposit_other_value: null,
};

/**
 * What the founder editor shows for a live preview: booking mode and email
 * come from the tenant, deposits from booking_settings (or the empty default
 * when that row is missing).
 */
export function canonicalSettingsFromTenant(
  tenant: Record<string, unknown>,
  booking: Record<string, unknown> | null,
): CanonicalPreviewSettings {
  const deposit = booking
    ? {
        deposit_required: booking.deposit_required === true,
        deposit_mode: booking.deposit_mode === "fixed" || booking.deposit_mode === "percent"
          ? booking.deposit_mode
          : null,
        deposit_value: asDepositValue(booking.deposit_value),
        deposit_cashapp: asNullableString(booking.deposit_cashapp),
        deposit_zelle: asNullableString(booking.deposit_zelle),
        deposit_other_label: asNullableString(booking.deposit_other_label),
        deposit_other_value: asNullableString(booking.deposit_other_value),
      }
    : EMPTY_DEPOSIT;
  return {
    booking_mode: asNullableString(tenant.booking_mode),
    notification_email: asNullableString(tenant.email),
    ...deposit,
  };
}

export function buildDuplicatePreviewRow(input: {
  source: Record<string, unknown>;
  slug: string;
  now: Date;
  canonical?: CanonicalPreviewSettings | null;
  pendingBooking?: PendingBookingSnapshot | null;
}): Record<string, unknown> {
  const clone = structuredClone(input.source) as Record<string, unknown>;
  const row: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(clone)) {
    if (CLEARED_KEYS.has(key)) continue;
    row[key] = value;
  }
  row.slug = input.slug;
  row.business_name = duplicateBusinessName(
    typeof input.source.business_name === "string" ? input.source.business_name : "",
  );
  row.view_count = 0;
  row.converted = false;
  row.is_selected = false;
  row.group_id = null;
  row.variant_label = null;
  row.created_at = input.now.toISOString();
  row.expires_at = new Date(input.now.getTime() + COPY_WINDOW_MS).toISOString();
  if (input.canonical) {
    row.booking_mode = input.canonical.booking_mode;
    row.notification_email = input.canonical.notification_email;
    row.deposit_required = input.canonical.deposit_required;
    row.deposit_mode = input.canonical.deposit_mode;
    row.deposit_value = input.canonical.deposit_value;
    row.deposit_cashapp = input.canonical.deposit_cashapp;
    row.deposit_zelle = input.canonical.deposit_zelle;
    row.deposit_other_label = input.canonical.deposit_other_label;
    row.deposit_other_value = input.canonical.deposit_other_value;
  }
  if (input.pendingBooking) {
    row.pending_booking_settings = structuredClone(input.pendingBooking);
  }
  return row;
}

async function pickSlug(
  sourceSlug: string,
  reserved: Set<string>,
  isSlugTaken: (slug: string) => Promise<boolean>,
): Promise<string> {
  for (let attempt = 0; attempt < 20; attempt++) {
    const slug = nextDuplicateSlug(
      sourceSlug,
      (candidate) => reserved.has(candidate) || candidate === sourceSlug,
    );
    if (!(await isSlugTaken(slug))) return slug;
    reserved.add(slug);
  }
  throw new Error("nextDuplicateSlug: no available slug");
}

export async function duplicatePreview(
  db: DuplicatePreviewDb,
  sourceSlug: string,
  now = new Date(),
): Promise<DuplicatePreviewResult> {
  const trimmed = sourceSlug.trim();
  if (!trimmed) return { ok: false, status: 400, error: "slug required" };

  const source = await db.loadPreview(trimmed);
  if (!source) return { ok: false, status: 404, error: "Preview not found" };

  const tenant = await db.loadTenantByPreviewSlug(trimmed);
  const tenantId = typeof tenant?.id === "string" ? tenant.id : null;
  const booking = tenantId ? await db.loadBookingSettings(tenantId) : null;
  const canonical = tenant ? canonicalSettingsFromTenant(tenant, booking) : null;
  const pendingBooking = tenant ? pendingBookingFromTenant(tenant, booking) : null;

  const sourceSlugValue = typeof source.slug === "string" ? source.slug : trimmed;
  const reserved = new Set<string>();

  for (let attempt = 0; attempt < 5; attempt++) {
    let slug: string;
    try {
      slug = await pickSlug(sourceSlugValue, reserved, db.isSlugTaken);
    } catch {
      return { ok: false, status: 409, error: "Could not find a free slug for the copy" };
    }
    reserved.add(slug);
    const row = buildDuplicatePreviewRow({
      source,
      slug,
      now,
      canonical,
      pendingBooking,
    });
    const inserted = await db.insertPreview(structuredClone(row));
    if (inserted.ok) return { ok: true, slug };
    if (inserted.code !== "23505") {
      return { ok: false, status: 500, error: "Failed to duplicate preview" };
    }
  }
  return { ok: false, status: 409, error: "Could not find a free slug for the copy" };
}
