import assert from "node:assert/strict";
import test from "node:test";
import { buildChatSystem, buildTenantContext, CHAT_GUARDRAILS } from "./chat-context";

const base = {
  businessName: "BraidsBySlim",
  services: [
    {
      name: "Knotless Mid Length",
      price: "$185",
      duration_minutes: 240,
      description: "Soft, lightweight knotless braids.",
      add_ons: [{ name: "Curly ends", price_delta: 25, duration_delta_minutes: 30 }],
    },
  ],
  bookingHours: {
    Monday: { open: "9:00 AM", close: "6:00 PM" },
    Sunday: null,
  },
  bookingPolicies: "15-minute grace period. Late arrivals may be rescheduled.",
  deposit: {
    deposit_required: true,
    deposit_mode: "fixed" as const,
    deposit_value: 25,
    deposit_cashapp: "$slim",
    deposit_zelle: null,
    deposit_other_label: null,
    deposit_other_value: null,
  },
  address: "1732 East Carson St",
  phone: "(412) 555-0100",
  bookingUrl: "https://glossgenius.com/braidsbyslim",
  bookingMode: "external_only" as const,
  aiFaq: "Kids under 10 need a parent present.",
};

test("tenant context quotes stored services, hours, deposit, and FAQ", () => {
  const text = buildTenantContext(base);
  assert.match(text, /BraidsBySlim/);
  assert.match(text, /Knotless Mid Length: \$185; 240 minutes/);
  assert.match(text, /Curly ends \(\+\$25, \+30 minutes\)/);
  assert.match(text, /Monday: 9:00 AM – 6:00 PM/);
  assert.match(text, /Sunday: closed/);
  assert.match(text, /15-minute grace period/);
  assert.match(text, /Deposit: required, \$25/);
  assert.match(text, /Cash App: \$slim/);
  assert.match(text, /1732 East Carson St/);
  assert.match(text, /\(412\) 555-0100/);
  assert.match(text, /https:\/\/glossgenius.com\/braidsbyslim/);
  assert.match(text, /Kids under 10/);
  assert.match(text, /You cannot see that scheduler's live calendar/);
  assert.match(text, /Do not tell them to tap Book now in this chat/);
  assert.doesNotMatch(text, /Tell them to tap Book now/);
  assert.doesNotMatch(text, /check_open_slots/);
  assert.doesNotMatch(text, /10:00 AM – 7:00 PM/);
});

test("native booking sites tell the assistant about the in-chat Book now button", () => {
  const text = buildTenantContext({
    ...base,
    bookingUrl: null,
    bookingMode: "in_site_only",
    businessType: "braids",
    timeZone: "America/New_York",
  });
  assert.match(text, /tap the Book now button in the chat/);
  assert.match(text, /Tell them to tap Book now/);
  assert.match(text, /Do not invent a booking link/);
  assert.match(text, /check_open_slots/);
  assert.match(text, /LIVE OPENINGS/);
  assert.match(text, /Business clock: America\/New_York/);
  assert.doesNotMatch(text, /cannot see that scheduler's live calendar/);
});

test("a hidden booking section does not offer in-chat booking", () => {
  const text = buildTenantContext({
    ...base,
    bookingUrl: null,
    bookingMode: "in_site_only",
    showBooking: false,
  });
  assert.match(text, /Booking: turned off/);
  assert.doesNotMatch(text, /tap the Book now button/);
});

test("tenant context refuses to invent missing prices, hours, and booking links", () => {
  const text = buildTenantContext({
    ...base,
    services: [{ name: "Consult", price: "" }],
    bookingHours: null,
    previewHours: null,
    bookingPolicies: "",
    deposit: null,
    address: "",
    phone: "",
    bookingUrl: "javascript:alert(1)",
    bookingMode: "in_site_only",
    aiFaq: "",
  });
  assert.match(text, /price not listed/);
  assert.match(text, /duration not listed/);
  assert.match(text, /Hours: not listed/);
  assert.match(text, /Booking policies: not listed/);
  assert.match(text, /Deposit: not listed/);
  assert.match(text, /Do not invent a booking link/);
  assert.doesNotMatch(text, /javascript:/);
});

test("system prompt caches the tenant block and states the guardrails", () => {
  const system = buildChatSystem(base);
  assert.equal(system[0].text, CHAT_GUARDRAILS);
  assert.equal(system[0].cache_control, undefined);
  assert.equal(system[1].cache_control?.type, "ephemeral");
  assert.equal(system.length, 2);
  assert.match(system[1].text, /BraidsBySlim/);
  assert.match(CHAT_GUARDRAILS, /Never invent prices/);
  assert.match(CHAT_GUARDRAILS, /Never claim a booking/);
  assert.match(CHAT_GUARDRAILS, /tap Book now/);
  assert.doesNotMatch(CHAT_GUARDRAILS, /You cannot see the live calendar/);
});

test("live openings stay outside the cached tenant block", () => {
  const system = buildChatSystem(base, { liveOpenings: "LIVE OPENINGS\n- 4:00 PM" });
  assert.equal(system.length, 3);
  assert.equal(system[1].cache_control?.type, "ephemeral");
  assert.equal(system[2].cache_control, undefined);
  assert.match(system[2].text, /4:00 PM/);
});
