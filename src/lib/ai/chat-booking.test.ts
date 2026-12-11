import assert from "node:assert/strict";
import test from "node:test";
import { bookCtaLabel, bookingToolName, readBookingUrl, resolveBookNowHref, safeHttpUrl } from "./chat-booking";

test("safeHttpUrl keeps http(s) links and drops anything else", () => {
  assert.equal(safeHttpUrl(" https://glossgenius.com/slim "), "https://glossgenius.com/slim");
  assert.equal(safeHttpUrl("javascript:alert(1)"), null);
  assert.equal(safeHttpUrl("/booking"), null);
});

test("booking tool label and CTA copy", () => {
  assert.equal(bookingToolName("https://glossgenius.com/slim"), "GlossGenius");
  assert.equal(bookingToolName("https://example.com/book"), null);
  const external = { href: "https://booksy.com/slim", external: true as const };
  assert.equal(bookCtaLabel(external, "en"), "Book on Booksy →");
  assert.equal(bookCtaLabel({ href: "/booking", external: false }, "en"), "Book Now →");
  assert.equal(bookCtaLabel(external, "es"), "Reservar en Booksy →");
});

test("resolveBookNowHref prefers an external scheduler and otherwise the site booking page", () => {
  assert.deepEqual(
    resolveBookNowHref({
      bookingMode: "external_only",
      bookingUrl: "https://glossgenius.com/slim",
      businessType: "braids",
      slug: "braidsbyslim",
      pathname: "/",
    }),
    { href: "https://glossgenius.com/slim", external: true },
  );
  assert.deepEqual(
    resolveBookNowHref({
      bookingMode: "in_site_only",
      bookingUrl: null,
      businessType: "braids",
      slug: "braidsbyslim",
      pathname: "/site/braidsbyslim",
    }),
    { href: "/site/braidsbyslim/booking", external: false },
  );
  assert.equal(
    resolveBookNowHref({
      bookingMode: "in_site_only",
      businessType: "home_services",
      slug: "lawn",
      pathname: "/",
    }),
    null,
  );
});

test("readBookingUrl checks the column, then generated copy", () => {
  assert.equal(readBookingUrl({ booking_url: "https://vagaro.com/x" }), "https://vagaro.com/x");
  assert.equal(
    readBookingUrl({ generated_copy: { booking_url: "https://square.site/book" } }),
    "https://square.site/book",
  );
  assert.equal(readBookingUrl({}), null);
});
