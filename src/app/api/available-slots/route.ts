import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { computeAvailableStarts, parseBookingTime } from "@/lib/availability";
import { formatSlotHour, toAvailabilityWorkingHours, type WorkingHoursDay } from "@/lib/slot-grid";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const slug = searchParams.get("slug");
  const date = searchParams.get("date");
  const durationParam = searchParams.get("duration_minutes");
  const excludeBookingId = searchParams.get("exclude_booking_id");

  if (!slug || !date) {
    return NextResponse.json({ error: "slug and date required" }, { status: 400 });
  }

  const durationMinutes = durationParam ? Number(durationParam) : 60;
  if (!Number.isInteger(durationMinutes) || durationMinutes < 5 || durationMinutes > 720) {
    return NextResponse.json({ error: "duration_minutes must be an integer between 5 and 720 minutes" }, { status: 400 });
  }

  const supabase = createAdminClient();

  const { data: settings } = await supabase
    .from("booking_settings")
    .select("working_hours, blocked_dates, max_per_slot")
    .eq("preview_slug", slug)
    .maybeSingle();

  const blockedDates: string[] = settings?.blocked_dates ?? [];
  const maxPerSlot: number = settings?.max_per_slot ?? 1;
  const workingHours = toAvailabilityWorkingHours(
    (settings?.working_hours as Record<string, WorkingHoursDay | null> | null) ?? null,
  );

  // Spec 5: pending bookings reserve slots too, so customer-facing slot
  // availability must hide them from new customers. Confirmed + pending
  // both block the slot.
  let q = supabase
    .from("bookings")
    .select("booking_time, duration_minutes")
    .eq("preview_slug", slug)
    .eq("booking_date", date)
    .in("status", ["confirmed", "pending"]);
  if (excludeBookingId) q = q.neq("id", excludeBookingId);
  const { data: bookings } = await q;

  const existing = (bookings ?? []).map((b) => ({
    startMinutes: parseBookingTime(b.booking_time as string),
    durationMinutes: (b.duration_minutes as number) ?? 60,
  }));

  const startHours = computeAvailableStarts({
    date,
    durationMinutes,
    workingHours,
    existingBookings: existing,
    maxPerSlot,
    blockedDates,
  });

  return NextResponse.json({ slots: startHours.map(formatSlotHour) });
}
