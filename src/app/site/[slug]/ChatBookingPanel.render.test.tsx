import assert from "node:assert/strict";
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ChatBookingBody, ChatBookingFooter, type ChatBookingSurface } from "./ChatBookingPanel";
import { chatFieldChrome } from "./chat-widget-chrome";
import { emptyClientDetails } from "@/lib/ai/chat-booking-flow";

(globalThis as Record<string, unknown>).React = React;

const surface: ChatBookingSurface = {
  background: "#111111",
  foreground: "#F7F3EA",
  primary: "#E2C27A",
  onPrimary: "#1C1915",
  raised: "#1C1C1C",
  line: "rgba(247,243,234,0.12)",
  chipBorder: "rgba(226,194,122,0.55)",
  field: chatFieldChrome({
    background: "#111111",
    foreground: "#F7F3EA",
    accent: "#E2C27A",
  }),
};

const noop = () => {};

function body(overrides: Partial<React.ComponentProps<typeof ChatBookingBody>> = {}) {
  return renderToStaticMarkup(
    <ChatBookingBody
      locale="en"
      surface={surface}
      step="service"
      services={[{ name: "Knotless Mid", price: "$185", durationMinutes: 240 }]}
      dates={[new Date(2026, 11, 18)]}
      selectedService={null}
      selectedDate={null}
      selectedTime={null}
      slots={[]}
      slotsStatus="ready"
      details={emptyClientDetails()}
      fieldErrors={{}}
      depositAmount={0}
      depositSettings={null}
      policies=""
      businessName="BraidsBySlim"
      phone=""
      submitting={false}
      submitError={null}
      result={null}
      onSelectService={noop}
      onSelectDate={noop}
      onSelectTime={noop}
      onDetailsChange={noop}
      onRetrySlots={noop}
      {...overrides}
    />,
  );
}

test("service step lists name, price, and duration", () => {
  const html = body();
  assert.match(html, /Which service would you like/);
  assert.match(html, /Knotless Mid/);
  assert.match(html, /\$185/);
  assert.match(html, /4h/);
  assert.match(html, /Step 1 of 5/);
});

test("time step shows loading and an empty day", () => {
  const loading = body({ step: "time", slotsStatus: "loading" });
  assert.match(loading, /Checking open times/);
  const empty = body({ step: "time", slotsStatus: "ready", slots: [] });
  assert.match(empty, /No slots left on this day/);
});

test("details step names the native booking fields and shows validation", () => {
  const html = body({
    step: "details",
    fieldErrors: { name: "required", phone: "invalid", email: "invalid" },
  });
  assert.match(html, /Name/);
  assert.match(html, /Phone/);
  assert.match(html, /Email/);
  assert.match(html, /Notes/);
  assert.match(html, /Enter your name/);
  assert.match(html, /Enter a phone number/);
  assert.match(html, /Enter a valid email/);
  assert.match(html, /id="chat-book-name"/);
  assert.match(html, /id="chat-book-phone"/);
  assert.match(html, /id="chat-book-email"/);
  assert.match(html, /id="chat-book-notes"/);
  assert.match(html, new RegExp(`background:${surface.field.fill}`, "i"));
  assert.match(html, new RegExp(`border-color:${surface.field.border}`, "i"));
  assert.match(html, /border-width:1px/);
  assert.doesNotMatch(html, /placeholder:opacity-50/);
});

test("confirmation card shows the booked service, date, and time", () => {
  const html = body({
    step: "done",
    selectedService: { name: "Knotless Mid", price: "$185", durationMinutes: 240 },
    selectedDate: new Date(2026, 11, 18),
    selectedTime: "11:00 AM",
    result: { bookingId: "book_1", status: "confirmed", depositAmount: null, checkoutUrl: null },
    details: { ...emptyClientDetails(), email: "ana@example.com" },
  });
  assert.match(html, /Your appointment is confirmed/);
  assert.match(html, /Knotless Mid/);
  assert.match(html, /December 18/);
  assert.match(html, /11:00 AM/);
  assert.match(html, /ana@example.com/);
});

test("a pending deposit shows payment instructions and a checkout link when the API returns one", () => {
  const html = body({
    step: "done",
    selectedService: { name: "Knotless Mid", price: "$185", durationMinutes: 240 },
    selectedDate: new Date(2026, 11, 18),
    selectedTime: "11:00 AM",
    depositAmount: 25,
    depositSettings: {
      deposit_required: true,
      deposit_mode: "fixed",
      deposit_value: 25,
      deposit_cashapp: "$slim",
      deposit_zelle: "slim@example.com",
      deposit_other_label: null,
      deposit_other_value: null,
    },
    result: {
      bookingId: "book_2",
      status: "pending",
      depositAmount: 25,
      checkoutUrl: "https://checkout.stripe.com/c/pay_123",
    },
  });
  assert.match(html, /Almost there/);
  assert.match(html, /\$25\.00 deposit/);
  assert.match(html, /cash\.app/);
  assert.match(html, /Zelle: slim@example.com/);
  assert.match(html, /checkout\.stripe\.com/);
  assert.match(html, /Continue to payment/);
});

test("footer can go back or cancel before the booking is confirmed", () => {
  const html = renderToStaticMarkup(
    <ChatBookingFooter
      locale="en"
      surface={surface}
      step="time"
      keyboard={false}
      submitting={false}
      depositAmount={0}
      onBack={noop}
      onCancel={noop}
      onContinue={noop}
      onConfirm={noop}
      onDone={noop}
    />,
  );
  assert.match(html, />Back</);
  assert.match(html, />Cancel</);
});
