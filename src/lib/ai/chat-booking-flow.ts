import type { ServiceItem } from "@/lib/ai/types";
import { computeDeposit, parseServicePrice } from "@/lib/deposit";
import { safeHttpUrl } from "@/lib/ai/chat-booking";

/** Same window as CustomerBookingFlow: today through 30 days ahead. */
export const BOOKING_WINDOW_DAYS = 30;

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"] as const;

export type WorkingHoursMap = Record<string, { open: string; close: string } | null> | null;

export interface ChatBookableService {
  name: string;
  price: string;
  durationMinutes: number;
}

export interface ChatDepositSettings {
  deposit_required: boolean;
  deposit_mode: "fixed" | "percent" | null;
  deposit_value: number | null;
  deposit_cashapp: string | null;
  deposit_zelle: string | null;
  deposit_other_label: string | null;
  deposit_other_value: string | null;
}

export interface ClientDetails {
  name: string;
  phone: string;
  email: string;
  notes: string;
  smsOptIn: boolean;
}

export type ClientField = "name" | "phone" | "email";

export interface NativeBookingPayload {
  preview_slug: string;
  service_name: string;
  service_price: string;
  duration_minutes: number;
  booking_date: string;
  booking_time: string;
  customer_name: string;
  customer_phone: string;
  customer_email?: string;
  customer_notes?: string;
  customer_sms_opt_in: boolean;
}

export interface NativeBookingSuccess {
  bookingId: string;
  status: "confirmed" | "pending";
  depositAmount: number | null;
  /** Present only if the native API hands back a checkout URL. */
  checkoutUrl: string | null;
}

/**
 * Services the native calendar can book. Duration falls back to 60 minutes,
 * matching CustomerBookingFlow, then clamps to the slot API's 5–720 range.
 */
export function bookableServices(services: ServiceItem[] | null | undefined): ChatBookableService[] {
  if (!Array.isArray(services)) return [];
  const list: ChatBookableService[] = [];
  for (const service of services) {
    if (!service || typeof service.name !== "string" || !service.name.trim()) continue;
    const raw = service.duration_minutes;
    const minutes = typeof raw === "number" && Number.isFinite(raw) && raw > 0 ? Math.round(raw) : 60;
    list.push({
      name: service.name.trim(),
      price: typeof service.price === "string" ? service.price.trim() : "",
      durationMinutes: Math.min(720, Math.max(5, minutes)),
    });
  }
  return list;
}

export function isoDate(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

/**
 * A day is open when the stylist's working hours say so.
 * A missing day uses the same fallback as `/api/available-slots`:
 * Sunday closed, every other day open. An explicit `null` is closed.
 * Blocked dates are never open.
 */
export function isBookableDate(
  date: Date,
  workingHours: WorkingHoursMap | undefined,
  blockedDates: readonly string[],
): boolean {
  if (blockedDates.includes(isoDate(date))) return false;
  const weekday = WEEKDAYS[date.getDay()];
  if (workingHours && Object.prototype.hasOwnProperty.call(workingHours, weekday)) {
    return workingHours[weekday] !== null;
  }
  return weekday !== "Sunday";
}

/** Open dates from `now` through the native 30-day booking window. */
export function bookableDates(input: {
  workingHours?: WorkingHoursMap;
  blockedDates?: readonly string[];
  now?: Date;
}): Date[] {
  const today = new Date(input.now ?? new Date());
  today.setHours(0, 0, 0, 0);
  const blocked = input.blockedDates ?? [];
  const dates: Date[] = [];
  for (let offset = 0; offset <= BOOKING_WINDOW_DAYS; offset += 1) {
    const date = new Date(today);
    date.setDate(today.getDate() + offset);
    if (isBookableDate(date, input.workingHours, blocked)) dates.push(date);
  }
  return dates;
}

const WEEKDAY_SHORT = {
  en: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"],
  es: ["dom", "lun", "mar", "mié", "jue", "vie", "sáb"],
} as const;

const MONTH_SHORT = {
  en: ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"],
  es: ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"],
} as const;

const MONTH_FULL = {
  en: ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"],
  es: ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"],
} as const;

export function formatBookingDay(date: Date, locale: "en" | "es"): string {
  return `${WEEKDAY_SHORT[locale][date.getDay()]}, ${MONTH_SHORT[locale][date.getMonth()]} ${date.getDate()}`;
}

export function formatBookingDayLong(date: Date, locale: "en" | "es"): string {
  const weekday = locale === "es"
    ? ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"][date.getDay()]
    : ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"][date.getDay()];
  return `${weekday}, ${MONTH_FULL[locale][date.getMonth()]} ${date.getDate()}`;
}

export function emptyClientDetails(): ClientDetails {
  return { name: "", phone: "", email: "", notes: "", smsOptIn: false };
}

/** Fields the native `/api/create-booking` route requires, plus a real email when one is entered. */
export function validateClientDetails(details: ClientDetails): Partial<Record<ClientField, "required" | "invalid">> {
  const errors: Partial<Record<ClientField, "required" | "invalid">> = {};
  if (!details.name.trim()) errors.name = "required";
  const phone = details.phone.trim();
  const digits = phone.replace(/\D/g, "");
  if (!phone) errors.phone = "required";
  else if (digits.length < 7 || digits.length > 15) errors.phone = "invalid";
  const email = details.email.trim();
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) errors.email = "invalid";
  return errors;
}

export function depositAmountFor(settings: ChatDepositSettings | null | undefined, price: string): number {
  if (!settings?.deposit_required) return 0;
  return computeDeposit(
    {
      deposit_required: true,
      deposit_mode: settings.deposit_mode,
      deposit_value: settings.deposit_value,
    },
    parseServicePrice(price),
    0,
  );
}

export function buildNativeBookingPayload(input: {
  slug: string;
  service: ChatBookableService;
  date: Date;
  time: string;
  details: ClientDetails;
}): NativeBookingPayload {
  const email = input.details.email.trim();
  const notes = input.details.notes.trim();
  return {
    preview_slug: input.slug,
    service_name: input.service.name,
    service_price: input.service.price,
    duration_minutes: input.service.durationMinutes,
    booking_date: isoDate(input.date),
    booking_time: input.time,
    customer_name: input.details.name.trim(),
    customer_phone: input.details.phone.trim(),
    customer_sms_opt_in: input.details.smsOptIn,
    ...(email ? { customer_email: email } : {}),
    ...(notes ? { customer_notes: notes } : {}),
  };
}

export function parseCreateBookingResponse(
  status: number,
  body: unknown,
): { ok: true; result: NativeBookingSuccess } | { ok: false; error: string } {
  const record = body && typeof body === "object" ? (body as Record<string, unknown>) : {};
  if (status < 200 || status >= 300) {
    const message = typeof record.error === "string" && record.error.trim()
      ? record.error.trim()
      : "Booking failed";
    return { ok: false, error: message };
  }
  const checkoutRaw = [record.checkout_url, record.stripe_checkout_url].find(
    (value): value is string => typeof value === "string" && value.trim().length > 0,
  );
  return {
    ok: true,
    result: {
      bookingId: typeof record.booking_id === "string" ? record.booking_id : "",
      status: record.status === "pending" ? "pending" : "confirmed",
      depositAmount: typeof record.deposit_amount === "number" && record.deposit_amount > 0
        ? record.deposit_amount
        : null,
      checkoutUrl: checkoutRaw ? safeHttpUrl(checkoutRaw) : null,
    },
  };
}
