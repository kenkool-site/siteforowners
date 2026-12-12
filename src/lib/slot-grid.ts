import type { WorkingHours } from "@/lib/availability";

export interface WorkingHoursDay {
  open: string;
  close: string;
}

/**
 * Hour grid used by `/api/available-slots`.
 * Open rounds up and close rounds down so a booking never starts before open
 * or ends after close when the stored clock has minutes.
 */
export function toAvailabilityWorkingHours(
  dbHours: Record<string, WorkingHoursDay | null> | null,
): WorkingHours {
  const days = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
  const out: WorkingHours = {};
  const defaults: Record<string, { openHour: number; closeHour: number } | null> = {
    Sunday: null,
    Monday: { openHour: 10, closeHour: 19 },
    Tuesday: { openHour: 10, closeHour: 19 },
    Wednesday: { openHour: 10, closeHour: 19 },
    Thursday: { openHour: 10, closeHour: 19 },
    Friday: { openHour: 10, closeHour: 19 },
    Saturday: { openHour: 10, closeHour: 17 },
  };
  for (const day of days) {
    const dbDay = dbHours?.[day];
    if (dbDay === null) {
      out[day] = null;
    } else if (dbDay) {
      out[day] = {
        openHour: Math.ceil(parseClockTime(dbDay.open) / 60),
        closeHour: Math.floor(parseClockTime(dbDay.close) / 60),
      };
    } else {
      out[day] = defaults[day];
    }
  }
  return out;
}

export function formatSlotHour(hour: number): string {
  const period = hour >= 12 ? "PM" : "AM";
  const h12 = hour % 12 === 0 ? 12 : hour % 12;
  return `${h12}:00 ${period}`;
}

function parseClockTime(t: string): number {
  const amPmMatch = t.match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
  if (amPmMatch) {
    let h = parseInt(amPmMatch[1], 10);
    const m = parseInt(amPmMatch[2], 10);
    if (amPmMatch[3].toUpperCase() === "PM" && h !== 12) h += 12;
    if (amPmMatch[3].toUpperCase() === "AM" && h === 12) h = 0;
    return h * 60 + m;
  }
  const [h, m] = t.split(":").map(Number);
  return h * 60 + (m || 0);
}
