/**
 * Booking-calendar fields that live on `booking_settings` (and checkout mode
 * on `tenants`) once a preview has gone live. A duplicate has no tenant yet,
 * so these are snapshotted onto the new preview and applied only when that
 * copy is first provisioned.
 */

export interface PendingBookingSnapshot {
  slot_duration: number | null;
  buffer_minutes: number | null;
  max_per_slot: number | null;
  advance_days: number | null;
  working_hours: Record<string, { open: string; close: string } | null> | null;
  blocked_dates: string[] | null;
  checkout_mode: "mockup" | "pickup" | null;
}

function asInt(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return Math.trunc(value);
  if (typeof value === "string" && value.trim() !== "" && Number.isFinite(Number(value))) {
    return Math.trunc(Number(value));
  }
  return null;
}

function asCheckoutMode(value: unknown): "mockup" | "pickup" | null {
  return value === "mockup" || value === "pickup" ? value : null;
}

function asWorkingHours(
  value: unknown,
): Record<string, { open: string; close: string } | null> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const out: Record<string, { open: string; close: string } | null> = {};
  for (const [day, raw] of Object.entries(value)) {
    if (raw === null) {
      out[day] = null;
      continue;
    }
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) continue;
    const open = (raw as { open?: unknown }).open;
    const close = (raw as { close?: unknown }).close;
    if (typeof open !== "string" || typeof close !== "string") continue;
    out[day] = { open, close };
  }
  return Object.keys(out).length > 0 ? out : null;
}

function asBlockedDates(value: unknown): string[] | null {
  if (!Array.isArray(value)) return null;
  return value.filter((item): item is string => typeof item === "string");
}

export function normalizePendingBookingSnapshot(raw: unknown): PendingBookingSnapshot | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const record = raw as Record<string, unknown>;
  return {
    slot_duration: asInt(record.slot_duration),
    buffer_minutes: asInt(record.buffer_minutes),
    max_per_slot: asInt(record.max_per_slot),
    advance_days: asInt(record.advance_days),
    working_hours: asWorkingHours(record.working_hours),
    blocked_dates: asBlockedDates(record.blocked_dates),
    checkout_mode: asCheckoutMode(record.checkout_mode),
  };
}

export function pendingBookingFromTenant(
  tenant: Record<string, unknown>,
  booking: Record<string, unknown> | null,
): PendingBookingSnapshot {
  return {
    slot_duration: asInt(booking?.slot_duration),
    buffer_minutes: asInt(booking?.buffer_minutes),
    max_per_slot: asInt(booking?.max_per_slot),
    advance_days: asInt(booking?.advance_days),
    working_hours: asWorkingHours(booking?.working_hours),
    blocked_dates: asBlockedDates(booking?.blocked_dates),
    checkout_mode: asCheckoutMode(tenant.checkout_mode),
  };
}

export interface PendingBookingInsertExtras {
  checkoutMode: "mockup" | "pickup" | null;
  booking: Record<string, unknown>;
}

/** Fields to add when inserting a brand-new tenant. Null snapshot fields are omitted so database defaults stay in place. */
export function pendingBookingInsertExtras(raw: unknown): PendingBookingInsertExtras {
  const snapshot = normalizePendingBookingSnapshot(raw);
  if (!snapshot) return { checkoutMode: null, booking: {} };
  const booking: Record<string, unknown> = {};
  if (snapshot.slot_duration != null) booking.slot_duration = snapshot.slot_duration;
  if (snapshot.buffer_minutes != null) booking.buffer_minutes = snapshot.buffer_minutes;
  if (snapshot.max_per_slot != null) booking.max_per_slot = snapshot.max_per_slot;
  if (snapshot.advance_days != null) booking.advance_days = snapshot.advance_days;
  if (snapshot.working_hours) booking.working_hours = snapshot.working_hours;
  if (snapshot.blocked_dates) booking.blocked_dates = snapshot.blocked_dates;
  return { checkoutMode: snapshot.checkout_mode, booking };
}
