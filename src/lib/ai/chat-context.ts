import type { BookingModePolicy } from "@/lib/admin-auth";
import { nativeInChatBookingEnabled } from "@/lib/ai/chat-booking";
import type { BusinessHours, ServiceItem } from "@/lib/ai/types";

export interface ChatSystemBlock {
  type: "text";
  text: string;
  cache_control?: { type: "ephemeral" };
}

export type ChatHoursMap = Record<string, { open: string; close: string } | null> | null;

export interface ChatDepositFacts {
  deposit_required: boolean;
  deposit_mode: "fixed" | "percent" | null;
  deposit_value: number | null;
  deposit_cashapp: string | null;
  deposit_zelle: string | null;
  deposit_other_label: string | null;
  deposit_other_value: string | null;
}

export interface ChatContextInput {
  businessName: string;
  services: ServiceItem[];
  serviceDescriptions?: Record<string, string> | null;
  /** booking_settings.working_hours. Closed days are null. */
  bookingHours: ChatHoursMap;
  /** previews.hours, used only when booking hours are absent. */
  previewHours?: BusinessHours | null;
  bookingPolicies?: string | null;
  /** Null when the tenant has no booking_settings row. */
  deposit: ChatDepositFacts | null;
  address?: string | null;
  phone?: string | null;
  bookingUrl?: string | null;
  bookingMode: BookingModePolicy;
  businessType?: string | null;
  /** section_settings.show_booking. Omitted means the booking section is visible. */
  showBooking?: boolean;
  /** IANA zone for the business clock. Omitted outside native booking. */
  timeZone?: string | null;
  aiFaq?: string | null;
}

const DAY_ORDER = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday",
] as const;

export const CHAT_GUARDRAILS = `You are the website assistant for this business. Prospective clients ask about services, prices, durations, hours, policies, and how to book while the stylist is with a client.

Follow these rules on every reply:
- Use only the BUSINESS FACTS and, when it is present, the LIVE OPENINGS section. If a detail is not listed, say you don't have it and point them to the phone number or the booking page.
- Never invent prices, services, durations, add-ons, hours, policies, or availability.
- Never say an appointment time is open unless the booking facts give you that exact time from the live calendar. Weekly hours are the schedule, not proof that a slot is free. If this business has no live calendar, do not guess.
- Never claim a booking, reservation, or deposit is confirmed. Typing in this chat does not book an appointment.
- When they want to book, follow the booking instructions in the facts. If those facts say clients tap Book now in this chat, tell them to tap that button. Otherwise send them to the external booking link when one is given, or to this website's Book button when booking happens on the site.
- Keep answers short, warm, and in plain language. You may use **bold** for a button name or phone number, and short lists. No markdown headings and no HTML.
- Reply in the same language the client uses (English or Spanish).`;

/**
 * System prompt for the website assistant.
 * The tenant facts block carries the prompt-cache breakpoint so repeat
 * questions for the same business reuse that prefix.
 */
export function buildChatSystem(
  input: ChatContextInput,
  extras?: { liveOpenings?: string | null },
): ChatSystemBlock[] {
  const blocks: ChatSystemBlock[] = [
    { type: "text", text: CHAT_GUARDRAILS },
    {
      type: "text",
      text: buildTenantContext(input),
      cache_control: { type: "ephemeral" },
    },
  ];
  const live = extras?.liveOpenings?.trim();
  if (live) blocks.push({ type: "text", text: live });
  return blocks;
}

export function buildTenantContext(input: ChatContextInput): string {
  const name = input.businessName.trim() || "This business";
  const sections = [
    `BUSINESS FACTS for ${name}`,
    `Business name: ${name}`,
    formatServices(input.services, input.serviceDescriptions),
    formatHours(input.bookingHours, input.previewHours),
    formatPolicies(input.bookingPolicies),
    formatDeposit(input.deposit),
    formatLine("Address", input.address, "Address is not listed. Do not invent one."),
    formatLine("Phone", input.phone, "Phone number is not listed. Do not invent one."),
    formatBooking(input),
    formatFaq(input.aiFaq),
  ];
  return sections.join("\n\n");
}

function formatLine(label: string, value: string | null | undefined, missing: string): string {
  const text = value?.trim();
  return text ? `${label}: ${text}` : `${label}: ${missing}`;
}

function formatServices(services: ServiceItem[], descriptions?: Record<string, string> | null): string {
  const list = Array.isArray(services) ? services.filter((service) => service && typeof service.name === "string" && service.name.trim()) : [];
  if (list.length === 0) {
    return "Services: none are listed. Do not invent services or prices.";
  }

  const lines = list.map((service) => {
    const name = service.name.trim();
    const bits = [`- ${name}: ${priceLabel(service.price)}; ${durationLabel(service.duration_minutes)}`];
    if (typeof service.category === "string" && service.category.trim()) {
      bits[0] += `; category: ${service.category.trim()}`;
    }
    const storedDescription = typeof service.description === "string" ? service.description.trim() : "";
    const generated = descriptions?.[name]?.trim() ?? "";
    const description = (storedDescription || generated).slice(0, 400);
    if (description) bits.push(`  Description: ${description}`);
    const addOns = formatAddOns(service.add_ons);
    if (addOns) bits.push(`  Add-ons: ${addOns}`);
    return bits.join("\n");
  });

  return `Services (quote these prices, durations, and add-ons exactly; if a field says "not listed", say you don't have it):\n${lines.join("\n")}`;
}

function priceLabel(price: unknown): string {
  if (typeof price === "number" && Number.isFinite(price)) return `$${price}`;
  if (typeof price === "string" && price.trim()) return price.trim();
  return "price not listed";
}

function durationLabel(minutes: unknown): string {
  if (typeof minutes !== "number" || !Number.isFinite(minutes) || minutes <= 0) {
    return "duration not listed";
  }
  return `${Math.round(minutes)} minutes`;
}

function formatAddOns(addOns: ServiceItem["add_ons"]): string {
  if (!Array.isArray(addOns) || addOns.length === 0) return "";
  const parts: string[] = [];
  for (const addOn of addOns) {
    if (!addOn || typeof addOn.name !== "string" || !addOn.name.trim()) continue;
    const price = typeof addOn.price_delta === "number" && Number.isFinite(addOn.price_delta)
      ? `+$${addOn.price_delta}`
      : "price not listed";
    const duration = typeof addOn.duration_delta_minutes === "number" && addOn.duration_delta_minutes > 0
      ? `, +${addOn.duration_delta_minutes} minutes`
      : "";
    parts.push(`${addOn.name.trim()} (${price}${duration})`);
  }
  return parts.join("; ");
}

function formatHours(bookingHours: ChatHoursMap, previewHours?: BusinessHours | null): string {
  const fromBooking = formatBookingHours(bookingHours);
  if (fromBooking) return `Hours:\n${fromBooking}`;
  const fromPreview = formatPreviewHours(previewHours);
  if (fromPreview) return `Hours:\n${fromPreview}`;
  return "Hours: not listed. Do not guess or invent opening hours.";
}

function formatBookingHours(bookingHours: ChatHoursMap): string | null {
  if (!bookingHours || Object.keys(bookingHours).length === 0) return null;
  const lines: string[] = [];
  for (const day of DAY_ORDER) {
    if (!Object.prototype.hasOwnProperty.call(bookingHours, day)) continue;
    const value = bookingHours[day];
    if (value === null) {
      lines.push(`${day}: closed`);
    } else if (value && (value.open || value.close)) {
      lines.push(`${day}: ${value.open} – ${value.close}`);
    }
  }
  return lines.length > 0 ? lines.join("\n") : null;
}

function formatPreviewHours(hours?: BusinessHours | null): string | null {
  if (!hours || Object.keys(hours).length === 0) return null;
  const lines: string[] = [];
  for (const day of DAY_ORDER) {
    const value = hours[day];
    if (!value) continue;
    if (value.closed || (!value.open && !value.close)) {
      lines.push(`${day}: closed`);
    } else {
      lines.push(`${day}: ${value.open} – ${value.close}`);
    }
  }
  return lines.length > 0 ? lines.join("\n") : null;
}

function formatPolicies(policies?: string | null): string {
  const text = policies?.trim();
  if (!text) {
    return "Booking policies: not listed. Do not invent cancellation, lateness, or reschedule rules.";
  }
  return `Booking policies (quote only what is written here):\n${text.slice(0, 2000)}`;
}

function formatDeposit(deposit: ChatDepositFacts | null): string {
  if (!deposit) {
    return "Deposit: not listed. Do not invent a deposit requirement.";
  }
  if (!deposit.deposit_required) return "Deposit: not required.";

  let amount = "amount not listed";
  if (deposit.deposit_mode === "percent" && typeof deposit.deposit_value === "number") {
    amount = `${deposit.deposit_value}% of the service total`;
  } else if (deposit.deposit_mode === "fixed" && typeof deposit.deposit_value === "number") {
    amount = `$${deposit.deposit_value}`;
  }

  const methods: string[] = [];
  if (deposit.deposit_cashapp?.trim()) methods.push(`Cash App: ${deposit.deposit_cashapp.trim()}`);
  if (deposit.deposit_zelle?.trim()) methods.push(`Zelle: ${deposit.deposit_zelle.trim()}`);
  const other = [deposit.deposit_other_label?.trim(), deposit.deposit_other_value?.trim()].filter(Boolean).join(": ");
  if (other) methods.push(other);

  const methodText = methods.length > 0 ? ` Payment methods: ${methods.join("; ")}.` : "";
  return `Deposit: required, ${amount}.${methodText} Sending a deposit through chat does not confirm a booking.`;
}

function formatBooking(input: ChatContextInput): string {
  const url = safeBookingUrl(input.bookingUrl);
  if (input.showBooking === false && input.bookingMode !== "external_only" && !(input.bookingMode === "both" && url)) {
    return "Booking: turned off on this website. Tell them to call or text the phone number. Do not invent a booking link, and do not say a booking is confirmed.";
  }
  if (
    nativeInChatBookingEnabled({
      bookingMode: input.bookingMode,
      bookingUrl: input.bookingUrl,
      businessType: input.businessType,
      showBooking: input.showBooking,
    })
  ) {
    const zone = input.timeZone?.trim() ? ` Business clock: ${input.timeZone.trim()}.` : "";
    return `Booking: on this website, inside this chat. Clients tap the Book now button in the chat (the label is Book now in English and Reservar in Spanish) to choose a service, an open date, and a time, then enter their name and phone. That button checks the live calendar and books the appointment.${zone} You can quote live open times when they are listed in LIVE OPENINGS or returned by check_open_slots. If a lookup lists no open times, say so. Tell them to tap Book now to lock a time in. Do not invent open times. Do not say a booking is confirmed yourself. Do not invent a booking link.`;
  }
  if (input.bookingMode === "external_only") {
    if (!url) {
      return "Booking: external, but no booking link is listed. Tell them to call or text the phone number. You cannot see that scheduler's live calendar. Do not invent a link, and do not say a booking is confirmed.";
    }
    return `Booking: external. Clients book at ${url}. Direct them to that link. You cannot see that scheduler's live calendar. Do not say a booking is confirmed, and do not invent open times. Do not tell them to tap Book now in this chat.`;
  }
  if (input.bookingMode === "both" && url) {
    return `Booking: clients can book on this website (the Book button, which opens the site's booking page) or at the external link ${url}. Direct them to that link for the external scheduler. You cannot see that scheduler's live calendar. Do not say a time is available or that a booking is confirmed. Do not tell them to tap Book now in this chat.`;
  }
  return "Booking: on this website. Clients book with the Book button, which opens the site's booking page. Do not say a time is available or that a booking is confirmed. Do not invent a booking link.";
}

function safeBookingUrl(value?: string | null): string | null {
  const trimmed = value?.trim();
  if (!trimmed) return null;
  try {
    const url = new URL(trimmed);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    return url.toString();
  } catch {
    return null;
  }
}

function formatFaq(aiFaq?: string | null): string {
  const text = aiFaq?.trim();
  if (!text) return "Stylist notes: none provided.";
  return `Stylist notes (extra facts from the business; still do not invent beyond them):\n${text.slice(0, 4000)}`;
}
