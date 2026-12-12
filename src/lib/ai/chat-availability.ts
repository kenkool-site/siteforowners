import type { ServiceItem } from "@/lib/ai/types";
import { computeAvailableStarts, parseBookingTime } from "@/lib/availability";
import { bookableServices } from "@/lib/ai/chat-booking-flow";
import { formatSlotHour, toAvailabilityWorkingHours, type WorkingHoursDay } from "@/lib/slot-grid";
import { addIsoDays, formatCalendarDate, weekdayIndex, weekdayName, zonedClock } from "@/lib/site-clock";

export const CHECK_OPEN_SLOTS_TOOL = "check_open_slots";
export const LIVE_OPENINGS_UNAVAILABLE =
  "LIVE OPENINGS: the calendar could not be read just now. Do not invent times. Tell them to tap Book now to see open times.";

const BOOKING_WINDOW_DAYS = 30;
const MAX_DATES = 4;
const MAX_SERVICES = 8;

const AVAILABILITY_WORD = /\b(available|availability|opening|openings|slot|slots|appointment|appointments|booked up|disponible|disponibilidad|cupo|cita|citas)\b/i;
const OPEN_WORD = /\bopen\b/i;
const BOOK_WORD = /\b(book|booking|reserve|reservar|agendar)\b/i;
const TIME_WORD = /\b(today|tonight|tomorrow|now|morning|afternoon|evening|weekend|hoy|ahora|manana|tarde|noche|lunes|martes|miercoles|jueves|viernes|sabado|domingo|monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b/i;
const COME_IN = /\b(come in|walk[\s-]?in|stop by)\b/i;

const WEEKDAY_INDEX: Record<string, number> = {
  sunday: 0,
  domingo: 0,
  monday: 1,
  lunes: 1,
  tuesday: 2,
  martes: 2,
  wednesday: 3,
  miercoles: 3,
  thursday: 4,
  jueves: 4,
  friday: 5,
  viernes: 5,
  saturday: 6,
  sabado: 6,
};

export type TimeOfDay = "morning" | "afternoon" | "evening";

export interface SlotService {
  name: string;
  durationMinutes: number;
}

export interface SlotLookupRequest {
  slug: string;
  dates: string[];
  services: SlotService[];
  timeZone: string;
  now: Date;
}

export interface SlotLookupDay {
  date: string;
  label: string;
  closed: boolean;
  services: Array<SlotService & { slots: string[] }>;
}

export interface CalendarSnapshot {
  workingHours: Record<string, WorkingHoursDay | null> | null;
  blockedDates: string[];
  maxPerSlot: number;
  bookings: Array<{ date: string; time: string; durationMinutes: number }>;
}

export interface AvailabilityPlan {
  dates: string[];
  services: SlotService[];
  timeOfDay: TimeOfDay | null;
}

export interface OpenSlotTool {
  name: typeof CHECK_OPEN_SLOTS_TOOL;
  description: string;
  input_schema: {
    type: "object";
    properties: Record<string, { type: "string"; description: string }>;
    required: string[];
  };
  run: (input: unknown) => Promise<string>;
}

export function isAvailabilityQuestion(text: string): boolean {
  const folded = fold(text);
  if (!folded) return false;
  if (AVAILABILITY_WORD.test(folded) || COME_IN.test(folded)) return true;
  const weekday = hasWeekday(folded);
  if (weekday && (OPEN_WORD.test(folded) || BOOK_WORD.test(folded))) return true;
  if (OPEN_WORD.test(folded) && TIME_WORD.test(folded)) return true;
  if (BOOK_WORD.test(folded) && TIME_WORD.test(folded)) return true;
  return false;
}

export function planAvailabilityLookup(input: {
  messages: Array<{ role: string; content: string }>;
  services: ServiceItem[];
  timeZone: string;
  now: Date;
}): AvailabilityPlan | null {
  const latest = [...input.messages].reverse().find((message) => message.role === "user");
  if (!latest || !isAvailabilityQuestion(latest.content)) return null;
  const today = zonedClock(input.now, input.timeZone).isoDate;
  const dates = datesForQuestion(latest.content, today).slice(0, MAX_DATES);
  return {
    dates: dates.length > 0 ? dates : [today],
    services: servicesForMessage(latest.content, input.services),
    timeOfDay: timeOfDayFor(latest.content),
  };
}

export function openingsFromSnapshot(input: {
  snapshot: CalendarSnapshot;
  dates: string[];
  services: SlotService[];
  timeZone: string;
  now: Date;
}): SlotLookupDay[] {
  const grid = toAvailabilityWorkingHours(input.snapshot.workingHours);
  const services = (input.services.length > 0 ? input.services : [{ name: "Appointment", durationMinutes: 60 }])
    .slice(0, MAX_SERVICES);
  const maxPerSlot = positiveInt(input.snapshot.maxPerSlot, 1);
  const blocked = input.snapshot.blockedDates;

  return input.dates.slice(0, MAX_DATES).map((date) => {
    const weekday = weekdayName(date);
    const dayHours = grid[weekday];
    const closed = blocked.includes(date) || !dayHours;
    const existing = input.snapshot.bookings
      .filter((booking) => booking.date === date)
      .flatMap((booking) => {
        try {
          return [{
            startMinutes: parseBookingTime(booking.time),
            durationMinutes: positiveInt(booking.durationMinutes, 60),
          }];
        } catch {
          return [];
        }
      });

    const slotsByDuration = new Map<number, string[]>();
    const serviceSlots = services.map((service) => {
      const duration = positiveInt(service.durationMinutes, 60);
      let slots = slotsByDuration.get(duration);
      if (!slots) {
        slots = closed
          ? []
          : dropPastSlots(
            computeAvailableStarts({
              date,
              durationMinutes: duration,
              workingHours: grid,
              existingBookings: existing,
              maxPerSlot,
              blockedDates: blocked,
            }).map(formatSlotHour),
            date,
            input.timeZone,
            input.now,
          );
        slotsByDuration.set(duration, slots);
      }
      return { name: service.name, durationMinutes: duration, slots };
    });

    return {
      date,
      label: formatCalendarDate(date),
      closed,
      services: serviceSlots,
    };
  });
}

export function formatLiveOpenings(input: {
  days: SlotLookupDay[];
  timeZone: string;
  now: Date;
  timeOfDay?: TimeOfDay | null;
}): string {
  const clock = zonedClock(input.now, input.timeZone);
  const lines = [
    `LIVE OPENINGS as of ${clock.label} (${input.timeZone}).`,
    "Quote only times listed here. Past times today, blocked dates, existing bookings, and hours outside the working day are already removed.",
    "Do not call check_open_slots for a date listed here.",
  ];
  if (input.timeOfDay) {
    lines.push(`The visitor asked about the ${input.timeOfDay}. Prefer those times, and say so if none of them are open.`);
  }
  if (input.days.length === 0) {
    lines.push("No dates were checked. Do not invent open times.");
  }
  for (const day of input.days) {
    const groups = groupServices(day.services);
    const anyOpen = groups.some((group) => group.slots.length > 0);
    if (day.closed || !anyOpen) {
      lines.push(`${day.label}: ${day.closed ? "closed" : "no open times"}.`);
      continue;
    }
    lines.push(`${day.label}:`);
    for (const group of groups) {
      const slots = group.slots.length > 0 ? group.slots.join(", ") : "no open times";
      lines.push(`- ${group.names.join(" or ")} (${group.durationMinutes} minutes): ${slots}`);
    }
  }
  lines.push("After you quote times, tell them to tap Book now to lock one in. Do not say a booking is confirmed.");
  return lines.join("\n");
}

export function createCheckOpenSlotsTool(input: {
  slug: string;
  services: ServiceItem[];
  timeZone: string;
  now: () => Date;
  lookup: (request: SlotLookupRequest) => Promise<SlotLookupDay[]>;
}): OpenSlotTool {
  const known = servicesForMessage("", input.services);
  return {
    name: CHECK_OPEN_SLOTS_TOOL,
    description: "Look up real open appointment times on this business's SiteForOwners calendar for one date. Call this only when the visitor asks what is open, whether a day is available, or if they can come in, and that date is not already listed under LIVE OPENINGS. Do not call it for prices, policies, the address, or the weekly hours. Never invent times.",
    input_schema: {
      type: "object",
      properties: {
        date: { type: "string", description: "Calendar date YYYY-MM-DD in the business timezone." },
        service_name: { type: "string", description: "Service name when the visitor named one. Omit to check every listed service." },
      },
      required: ["date"],
    },
    run: async (raw) => {
      const parsed = readToolInput(raw);
      if (!parsed) return "Pass date as YYYY-MM-DD. Do not invent open times.";
      const now = input.now();
      const today = zonedClock(now, input.timeZone).isoDate;
      const last = addIsoDays(today, BOOKING_WINDOW_DAYS);
      if (parsed.date < today) {
        return `That date is in the past. Do not invent open times. Offer today (${formatCalendarDate(today)}) or tell them to tap Book now.`;
      }
      if (parsed.date > last) {
        return "That date is outside the booking window. Tell them to tap Book now. Do not invent open times.";
      }
      const services = matchNamedService(parsed.serviceName, known);
      if (!services) {
        const names = known.map((service) => service.name).join(", ");
        return `No listed service matches "${parsed.serviceName}". Known services: ${names}. Do not invent a service or open times.`;
      }
      try {
        const days = await input.lookup({
          slug: input.slug,
          dates: [parsed.date],
          services,
          timeZone: input.timeZone,
          now,
        });
        return formatLiveOpenings({ days, timeZone: input.timeZone, now, timeOfDay: null });
      } catch (error) {
        console.error("[api/chat] check_open_slots failed", error);
        return LIVE_OPENINGS_UNAVAILABLE;
      }
    },
  };
}

export function dropPastSlots(slots: string[], date: string, timeZone: string, now: Date): string[] {
  const clock = zonedClock(now, timeZone);
  if (clock.isoDate !== date) return slots;
  return slots.filter((slot) => {
    const hour = slotHour(slot);
    return hour !== null && hour > clock.hour;
  });
}

function datesForQuestion(text: string, today: string): string[] {
  const folded = fold(text);
  const found: string[] = [];
  const add = (iso: string) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return;
    const last = addIsoDays(today, BOOKING_WINDOW_DAYS);
    if (iso < today || iso > last || found.includes(iso)) return;
    found.push(iso);
  };

  for (const match of collectMatches(folded, /\b(20\d{2}-\d{2}-\d{2})\b/g)) {
    if (match[1]) add(match[1]);
  }

  const weekdayPattern = /\b(?:(next|this|proximo)\s+)?(sunday|monday|tuesday|wednesday|thursday|friday|saturday|domingo|lunes|martes|miercoles|jueves|viernes|sabado)\b/g;
  let sawWeekday = false;
  for (const match of collectMatches(folded, weekdayPattern)) {
    const name = match[2];
    const index = name ? WEEKDAY_INDEX[name] : undefined;
    if (index === undefined) continue;
    sawWeekday = true;
    const prefix = match[1] ?? "";
    const forceNext = prefix === "next" || prefix === "proximo";
    add(upcomingWeekday(today, index, forceNext));
  }

  if (/\b(weekend|fin de semana)\b/.test(folded) && !sawWeekday) {
    add(upcomingWeekday(today, 6, false));
    add(upcomingWeekday(today, 0, false));
  }

  const thisMorning = /\b(this morning|esta manana)\b/.test(folded);
  if (!thisMorning && /\b(tomorrow|manana)\b/.test(folded)) add(addIsoDays(today, 1));
  if (/\b(today|tonight|now|hoy|ahora|esta noche|this afternoon|esta tarde|this evening|this morning|esta manana)\b/.test(folded)) {
    add(today);
  }

  return found.length > 0 ? found : [today];
}

function upcomingWeekday(today: string, target: number, forceNext: boolean): string {
  const current = weekdayIndex(today);
  let delta = (target - current + 7) % 7;
  if (delta === 0 && forceNext) delta = 7;
  return addIsoDays(today, delta);
}

function timeOfDayFor(text: string): TimeOfDay | null {
  const folded = fold(text);
  if (/\b(afternoon|esta tarde|en la tarde|por la tarde)\b/.test(folded)) return "afternoon";
  if (/\b(tonight|this evening|evening|esta noche|en la noche|por la noche)\b/.test(folded)) return "evening";
  if (/\b(morning|esta manana|en la manana|por la manana|this morning)\b/.test(folded)) return "morning";
  return null;
}

function servicesForMessage(message: string, services: ServiceItem[]): SlotService[] {
  const bookable = bookableServices(services).map((service) => ({
    name: service.name,
    durationMinutes: service.durationMinutes,
  }));
  const fallback = bookable.length > 0 ? bookable : [{ name: "Appointment", durationMinutes: 60 }];
  if (!message.trim()) return fallback.slice(0, MAX_SERVICES);
  const hay = fold(message);
  const matched = fallback.filter((service) => {
    const name = fold(service.name);
    if (name.length >= 4 && hay.includes(name)) return true;
    const token = name.split(/\s+/)[0] ?? "";
    return token.length >= 4 && new RegExp(`\\b${escapeRegExp(token)}\\b`).test(hay);
  });
  return (matched.length > 0 ? matched : fallback).slice(0, MAX_SERVICES);
}

function matchNamedService(serviceName: string | null, known: SlotService[]): SlotService[] | null {
  if (!serviceName) return known.slice(0, MAX_SERVICES);
  const needle = fold(serviceName);
  const matched = known.filter((service) => {
    const name = fold(service.name);
    return name.includes(needle) || needle.includes(name);
  });
  return matched.length > 0 ? matched.slice(0, MAX_SERVICES) : null;
}

function groupServices(services: Array<SlotService & { slots: string[] }>): Array<{
  names: string[];
  durationMinutes: number;
  slots: string[];
}> {
  const groups = new Map<string, { names: string[]; durationMinutes: number; slots: string[] }>();
  for (const service of services) {
    const key = `${service.durationMinutes}|${service.slots.join(",")}`;
    const existing = groups.get(key);
    if (existing) existing.names.push(service.name);
    else groups.set(key, { names: [service.name], durationMinutes: service.durationMinutes, slots: service.slots });
  }
  return Array.from(groups.values());
}

function readToolInput(value: unknown): { date: string; serviceName: string | null } | null {
  if (!value || typeof value !== "object") return null;
  const date = (value as { date?: unknown }).date;
  const service = (value as { service_name?: unknown }).service_name;
  if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const [year, month, day] = date.split("-").map(Number);
  const check = new Date(Date.UTC(year, month - 1, day));
  if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) return null;
  return {
    date,
    serviceName: typeof service === "string" && service.trim() ? service.trim() : null,
  };
}

function slotHour(slot: string): number | null {
  const match = slot.trim().match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
  if (!match) return null;
  let hour = Number(match[1]);
  const period = match[3].toUpperCase();
  if (hour === 12) hour = 0;
  if (period === "PM") hour += 12;
  return hour;
}

function positiveInt(value: number, fallback: number): number {
  if (!Number.isInteger(value) || value <= 0) return fallback;
  return value;
}

function hasWeekday(folded: string): boolean {
  return /\b(sunday|monday|tuesday|wednesday|thursday|friday|saturday|domingo|lunes|martes|miercoles|jueves|viernes|sabado)\b/.test(folded);
}

function fold(text: string): string {
  return text
    .toLowerCase()
    .replace(/[áàäâ]/g, "a")
    .replace(/[éèëê]/g, "e")
    .replace(/[íìïî]/g, "i")
    .replace(/[óòöô]/g, "o")
    .replace(/[úùüû]/g, "u")
    .replace(/ñ/g, "n");
}

function collectMatches(text: string, pattern: RegExp): RegExpExecArray[] {
  const flags = pattern.flags.includes("g") ? pattern.flags : `${pattern.flags}g`;
  const expression = new RegExp(pattern.source, flags);
  const matches: RegExpExecArray[] = [];
  let match = expression.exec(text);
  while (match) {
    matches.push(match);
    if (match.index === expression.lastIndex) expression.lastIndex += 1;
    match = expression.exec(text);
  }
  return matches;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
