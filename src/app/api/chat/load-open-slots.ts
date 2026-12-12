import type { CalendarSnapshot, SlotLookupDay, SlotLookupRequest } from "@/lib/ai/chat-availability";
import { openingsFromSnapshot } from "@/lib/ai/chat-availability";
import type { WorkingHoursDay } from "@/lib/slot-grid";
import { createAdminClient } from "@/lib/supabase/admin";

export async function loadOpenSlots(request: SlotLookupRequest): Promise<SlotLookupDay[]> {
  const dates = request.dates.filter((date) => /^\d{4}-\d{2}-\d{2}$/.test(date)).slice(0, 4);
  const supabase = createAdminClient();
  const [settingsResult, bookingsResult] = await Promise.all([
    supabase
      .from("booking_settings")
      .select("working_hours, blocked_dates, max_per_slot")
      .eq("preview_slug", request.slug)
      .maybeSingle(),
    dates.length > 0
      ? supabase
        .from("bookings")
        .select("booking_date, booking_time, duration_minutes")
        .eq("preview_slug", request.slug)
        .in("booking_date", dates)
        .in("status", ["confirmed", "pending"])
      : Promise.resolve({ data: [], error: null }),
  ]);
  if (settingsResult.error) throw settingsResult.error;
  if (bookingsResult.error) throw bookingsResult.error;

  const settings = settingsResult.data;
  const snapshot: CalendarSnapshot = {
    workingHours: (settings?.working_hours as Record<string, WorkingHoursDay | null> | null) ?? null,
    blockedDates: Array.isArray(settings?.blocked_dates) ? settings.blocked_dates.filter((date) => typeof date === "string") : [],
    maxPerSlot: typeof settings?.max_per_slot === "number" ? settings.max_per_slot : 1,
    bookings: (bookingsResult.data ?? []).flatMap((row) => {
      const date = typeof row.booking_date === "string" ? row.booking_date : "";
      const time = typeof row.booking_time === "string" ? row.booking_time : "";
      if (!date || !time) return [];
      const duration = typeof row.duration_minutes === "number" ? row.duration_minutes : 60;
      return [{ date, time, durationMinutes: duration }];
    }),
  };

  return openingsFromSnapshot({
    snapshot,
    dates,
    services: request.services,
    timeZone: request.timeZone,
    now: request.now,
  });
}
