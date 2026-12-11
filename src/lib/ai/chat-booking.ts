import type { BookingModePolicy } from "@/lib/admin-auth";

export interface BookNowLink {
  href: string;
  external: boolean;
}

export function readBookingUrl(preview: {
  booking_url?: string | null;
  generated_copy?: unknown;
}): string | null {
  const direct = preview.booking_url?.trim();
  if (direct) return direct;
  const copy = preview.generated_copy;
  if (!copy || typeof copy !== "object" || Array.isArray(copy)) return null;
  const raw = (copy as Record<string, unknown>).booking_url;
  return typeof raw === "string" && raw.trim() ? raw.trim() : null;
}

/** Known scheduler name for "Book on {tool}" labels. Null when the link is generic. */
export function bookingToolName(url: string | null | undefined): string | null {
  const safe = safeHttpUrl(url);
  if (!safe) return null;
  const lower = safe.toLowerCase();
  if (lower.includes("glossgenius")) return "GlossGenius";
  if (lower.includes("acuityscheduling.com") || lower.includes("as.me")) return "Acuity";
  if (lower.includes("booksy")) return "Booksy";
  if (lower.includes("vagaro")) return "Vagaro";
  if (lower.includes("squareup.com") || lower.includes("square.site")) return "Square";
  if (lower.includes("calendly")) return "Calendly";
  if (lower.includes("styleseat")) return "StyleSeat";
  if (lower.includes("fresha")) return "Fresha";
  return null;
}

export function bookCtaLabel(link: BookNowLink, locale: "en" | "es"): string {
  if (link.external) {
    const tool = bookingToolName(link.href);
    if (tool) {
      return locale === "es" ? `Reservar en ${tool} →` : `Book on ${tool} →`;
    }
  }
  return locale === "es" ? "Reservar ahora →" : "Book Now →";
}

/** Accept only absolute http(s) booking links. Rejects javascript: and bare paths. */
export function safeHttpUrl(value: string | null | undefined): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  try {
    const url = new URL(trimmed);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    return url.toString();
  } catch {
    return null;
  }
}

/**
 * True only for SiteForOwners' native calendar.
 * An external scheduler (GlossGenius, Booksy, StyleSeat, and `both` mode
 * with a booking URL) keeps the existing outbound Book link. External-only
 * mode, a hidden booking section, and home-services sites have no in-site
 * calendar, so the in-chat flow stays off.
 * `in_site_only` ignores a stored booking URL — that URL is not live.
 */
export function nativeInChatBookingEnabled(input: {
  bookingMode: BookingModePolicy;
  bookingUrl?: string | null;
  businessType?: string | null;
  /** `section_settings.show_booking`. Omitted means the section is visible. */
  showBooking?: boolean;
}): boolean {
  if (input.showBooking === false) return false;
  if (input.businessType === "home_services") return false;
  if (input.bookingMode === "external_only") return false;
  const external = safeHttpUrl(input.bookingUrl);
  if (input.bookingMode === "both") return !external;
  return input.bookingMode === "in_site_only";
}

/** Booking section visibility. Missing settings means the section is shown. */
export function readShowBooking(preview: { generated_copy?: unknown }): boolean {
  const copy = preview.generated_copy;
  if (!copy || typeof copy !== "object" || Array.isArray(copy)) return true;
  const settings = (copy as Record<string, unknown>).section_settings;
  if (!settings || typeof settings !== "object" || Array.isArray(settings)) return true;
  return (settings as Record<string, unknown>).show_booking !== false;
}

/**
 * Where the widget's Book Now control should send the visitor.
 * External booking uses booking_url. In-site booking uses the tenant /booking
 * route (or /site/{slug}/booking when the page is served from the app path).
 * Home-services sites have no in-site calendar.
 */
export function resolveBookNowHref(input: {
  bookingMode: BookingModePolicy;
  bookingUrl?: string | null;
  businessType?: string | null;
  slug?: string | null;
  pathname: string;
}): BookNowLink | null {
  const external = safeHttpUrl(input.bookingUrl);
  if (input.businessType === "home_services") {
    return external ? { href: external, external: true } : null;
  }
  if ((input.bookingMode === "external_only" || input.bookingMode === "both") && external) {
    return { href: external, external: true };
  }
  if (input.bookingMode === "external_only") return null;

  const slug = input.slug?.trim();
  const onAppPath = !!slug && (input.pathname === `/site/${slug}` || input.pathname.startsWith(`/site/${slug}/`));
  return {
    href: onAppPath ? `/site/${slug}/booking` : "/booking",
    external: false,
  };
}
