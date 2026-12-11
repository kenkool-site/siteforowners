import assert from "node:assert/strict";
import test from "node:test";
import {
  bookableDates,
  bookableServices,
  buildNativeBookingPayload,
  depositAmountFor,
  emptyClientDetails,
  isoDate,
  parseCreateBookingResponse,
  validateClientDetails,
} from "./chat-booking-flow";

test("bookable services keep name, price, and duration and default missing durations to 60", () => {
  const services = bookableServices([
    { name: " Knotless ", price: "$185", duration_minutes: 240 },
    { name: "Consult", price: "" },
    { name: "   ", price: "$10" },
  ]);
  assert.deepEqual(services, [
    { name: "Knotless", price: "$185", durationMinutes: 240 },
    { name: "Consult", price: "", durationMinutes: 60 },
  ]);
});

test("open dates follow working days, blocked dates, and the 30-day window", () => {
  const friday = new Date(2026, 11, 11);
  const dates = bookableDates({
    now: friday,
    blockedDates: ["2026-12-12"],
    workingHours: {
      Sunday: { open: "11:00 AM", close: "3:00 PM" },
      Monday: null,
    },
  });
  const isos = dates.map(isoDate);
  assert.equal(isos[0], "2026-12-11");
  assert.equal(isos.includes("2026-12-12"), false);
  assert.equal(isos.includes("2026-12-13"), true);
  assert.equal(isos.includes("2026-12-14"), false);
  assert.equal(isos.at(-1), "2027-01-10");
  assert.equal(isos.includes("2027-01-11"), false);
});

test("missing hours use the slot API fallback: Sunday closed, other days open", () => {
  const friday = new Date(2026, 11, 11);
  const isos = bookableDates({ now: friday }).map(isoDate);
  assert.equal(isos.includes("2026-12-11"), true);
  assert.equal(isos.includes("2026-12-13"), false);
});

test("client details require a name and a callable phone, and check email only when present", () => {
  assert.deepEqual(validateClientDetails(emptyClientDetails()), { name: "required", phone: "required" });
  assert.equal(validateClientDetails({ ...emptyClientDetails(), name: "Ana", phone: "12" }).phone, "invalid");
  assert.equal(
    validateClientDetails({ ...emptyClientDetails(), name: "Ana", phone: "(412) 555-0100", email: "nope" }).email,
    "invalid",
  );
  assert.deepEqual(
    validateClientDetails({ ...emptyClientDetails(), name: "Ana", phone: "412-555-0100", email: "ana@example.com" }),
    {},
  );
});

test("booking payload matches the native create-booking fields", () => {
  const payload = buildNativeBookingPayload({
    slug: "braidsbyslim",
    service: { name: "Knotless", price: "$185", durationMinutes: 240 },
    date: new Date(2026, 11, 18),
    time: "11:00 AM",
    details: { name: " Ana ", phone: " 4125550100 ", email: "", notes: " side part ", smsOptIn: true },
  });
  assert.deepEqual(payload, {
    preview_slug: "braidsbyslim",
    service_name: "Knotless",
    service_price: "$185",
    duration_minutes: 240,
    booking_date: "2026-12-18",
    booking_time: "11:00 AM",
    customer_name: "Ana",
    customer_phone: "4125550100",
    customer_notes: "side part",
    customer_sms_opt_in: true,
  });
});

test("deposit amount uses the native deposit calculator", () => {
  assert.equal(
    depositAmountFor(
      {
        deposit_required: true,
        deposit_mode: "fixed",
        deposit_value: 25,
        deposit_cashapp: "$slim",
        deposit_zelle: null,
        deposit_other_label: null,
        deposit_other_value: null,
      },
      "$185",
    ),
    25,
  );
  assert.equal(depositAmountFor(null, "$185"), 0);
});

test("create-booking responses keep confirmation, pending deposit, checkout, and slot conflicts", () => {
  const confirmed = parseCreateBookingResponse(200, {
    success: true,
    booking_id: "book_1",
    status: "confirmed",
    deposit_amount: null,
  });
  assert.equal(confirmed.ok, true);
  if (confirmed.ok) {
    assert.equal(confirmed.result.status, "confirmed");
    assert.equal(confirmed.result.bookingId, "book_1");
    assert.equal(confirmed.result.checkoutUrl, null);
  }

  const pending = parseCreateBookingResponse(200, {
    status: "pending",
    booking_id: "book_2",
    deposit_amount: 25,
    checkout_url: "https://checkout.stripe.com/c/pay_123",
  });
  assert.equal(pending.ok, true);
  if (pending.ok) {
    assert.equal(pending.result.status, "pending");
    assert.equal(pending.result.depositAmount, 25);
    assert.equal(pending.result.checkoutUrl, "https://checkout.stripe.com/c/pay_123");
  }

  const conflict = parseCreateBookingResponse(409, {
    error: "This time slot is no longer available. Please choose another time.",
  });
  assert.deepEqual(conflict, {
    ok: false,
    error: "This time slot is no longer available. Please choose another time.",
  });

  const unsafe = parseCreateBookingResponse(200, { status: "confirmed", checkout_url: "javascript:alert(1)" });
  assert.equal(unsafe.ok, true);
  if (unsafe.ok) assert.equal(unsafe.result.checkoutUrl, null);
});
