import assert from "node:assert/strict";
import test from "node:test";
import { formatSlotHour, toAvailabilityWorkingHours } from "./slot-grid";

test("slot hours match the booking calendar labels", () => {
  assert.equal(formatSlotHour(0), "12:00 AM");
  assert.equal(formatSlotHour(12), "12:00 PM");
  assert.equal(formatSlotHour(15), "3:00 PM");
});

test("working hours round open up and close down, and closed days stay closed", () => {
  const hours = toAvailabilityWorkingHours({
    Monday: { open: "10:30 AM", close: "5:30 PM" },
    Sunday: null,
  });
  assert.deepEqual(hours.Monday, { openHour: 11, closeHour: 17 });
  assert.equal(hours.Sunday, null);
  assert.deepEqual(hours.Saturday, { openHour: 10, closeHour: 17 });
});
