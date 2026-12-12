import assert from "node:assert/strict";
import test from "node:test";
import {
  createCheckOpenSlotsTool,
  dropPastSlots,
  formatLiveOpenings,
  isAvailabilityQuestion,
  openingsFromSnapshot,
  planAvailabilityLookup,
  type SlotLookupRequest,
} from "./chat-availability";

const services = [
  { name: "Knotless", price: "$180", duration_minutes: 180 },
  { name: "Consult", price: "$40", duration_minutes: 60 },
];

const nowEasternAfternoon = new Date("2026-12-12T20:30:00.000Z");

test("availability questions are recognized without treating hours or policies as slot checks", () => {
  assert.equal(isAvailabilityQuestion("Are you available now?"), true);
  assert.equal(isAvailabilityQuestion("Anything open today?"), true);
  assert.equal(isAvailabilityQuestion("Do you have openings Saturday afternoon?"), true);
  assert.equal(isAvailabilityQuestion("¿Estás disponible ahora?"), true);
  assert.equal(isAvailabilityQuestion("¿Tienes cupo el sábado?"), true);
  assert.equal(isAvailabilityQuestion("What are your hours?"), false);
  assert.equal(isAvailabilityQuestion("What are your booking policies?"), false);
  assert.equal(isAvailabilityQuestion("How do I book?"), false);
  assert.equal(isAvailabilityQuestion("How much is knotless?"), false);
});

test("the planner uses the business clock and the named service", () => {
  const lateUtc = planAvailabilityLookup({
    messages: [{ role: "user", content: "Are you available now?" }],
    services,
    timeZone: "America/New_York",
    now: new Date("2026-12-12T03:30:00.000Z"),
  });
  assert.deepEqual(lateUtc?.dates, ["2026-12-11"]);

  const saturday = planAvailabilityLookup({
    messages: [{ role: "user", content: "Do you have openings Saturday afternoon for Knotless?" }],
    services,
    timeZone: "America/New_York",
    now: nowEasternAfternoon,
  });
  assert.deepEqual(saturday?.dates, ["2026-12-12"]);
  assert.equal(saturday?.timeOfDay, "afternoon");
  assert.deepEqual(saturday?.services.map((service) => service.name), ["Knotless"]);
  assert.equal(saturday?.services[0]?.durationMinutes, 180);

  const hours = planAvailabilityLookup({
    messages: [{ role: "user", content: "What are your hours?" }],
    services,
    timeZone: "America/New_York",
    now: nowEasternAfternoon,
  });
  assert.equal(hours, null);
});

test("open slots respect hours, bookings, duration, blocked dates, and the local hour", () => {
  const hours = {
    Saturday: { open: "10:00 AM", close: "7:00 PM" },
    Sunday: null,
  };
  const snapshot = {
    workingHours: hours,
    blockedDates: ["2026-12-25"],
    maxPerSlot: 1,
    bookings: [{ date: "2026-12-12", time: "4:00 PM", durationMinutes: 60 }],
  };
  const days = openingsFromSnapshot({
    snapshot,
    dates: ["2026-12-12", "2026-12-13", "2026-12-25"],
    services: [
      { name: "Consult", durationMinutes: 60 },
      { name: "Knotless", durationMinutes: 240 },
    ],
    timeZone: "America/New_York",
    now: nowEasternAfternoon,
  });

  const saturday = days[0];
  assert.equal(saturday?.closed, false);
  assert.deepEqual(
    saturday?.services.find((service) => service.name === "Consult")?.slots,
    ["5:00 PM", "6:00 PM"],
  );
  assert.deepEqual(
    saturday?.services.find((service) => service.name === "Knotless")?.slots,
    [],
  );
  assert.equal(days[1]?.closed, true);
  assert.deepEqual(days[1]?.services[0]?.slots, []);
  assert.equal(days[2]?.closed, true);

  const pacific = dropPastSlots(
    ["2:00 PM", "3:00 PM", "5:00 PM", "6:00 PM"],
    "2026-12-12",
    "America/Los_Angeles",
    new Date("2026-12-12T22:30:00.000Z"),
  );
  assert.deepEqual(pacific, ["3:00 PM", "5:00 PM", "6:00 PM"]);
});

test("the slot tool looks up a future date and refuses dates outside the window", async () => {
  const calls: SlotLookupRequest[] = [];
  const tool = createCheckOpenSlotsTool({
    slug: "maison",
    services,
    timeZone: "America/New_York",
    now: () => nowEasternAfternoon,
    lookup: async (request) => {
      calls.push(request);
      return [{
        date: request.dates[0] ?? "",
        label: "Saturday, December 19, 2026",
        closed: false,
        services: request.services.map((service) => ({ ...service, slots: ["11:00 AM"] })),
      }];
    },
  });

  const listed = await tool.run({ date: "2026-12-19", service_name: "Consult" });
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0].dates, ["2026-12-19"]);
  assert.deepEqual(calls[0].services.map((service) => service.name), ["Consult"]);
  assert.match(listed, /11:00 AM/);
  assert.match(listed, /Book now/);

  const past = await tool.run({ date: "2026-12-01" });
  assert.equal(calls.length, 1);
  assert.match(past, /in the past/);

  const far = await tool.run({ date: "2027-03-01" });
  assert.equal(calls.length, 1);
  assert.match(far, /outside the booking window/);

  const text = formatLiveOpenings({
    days: [],
    timeZone: "America/New_York",
    now: nowEasternAfternoon,
  });
  assert.match(text, /Do not invent open times/);
});
