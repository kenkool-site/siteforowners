import assert from "node:assert/strict";
import test from "node:test";
import { inferSiteTimeZone, zonedClock } from "./site-clock";

test("inferSiteTimeZone reads the state and falls back to Eastern", () => {
  assert.equal(inferSiteTimeZone("1732 East Carson St, Pittsburgh, PA 15203"), "America/New_York");
  assert.equal(inferSiteTimeZone("1200 Broadway, New York, NY 10001"), "America/New_York");
  assert.equal(inferSiteTimeZone("1 Market St, San Francisco, CA 94105"), "America/Los_Angeles");
  assert.equal(inferSiteTimeZone("400 Congress Ave, Austin, TX 78701"), "America/Chicago");
  assert.equal(inferSiteTimeZone("Phoenix, AZ"), "America/Phoenix");
  assert.equal(inferSiteTimeZone("123 NE 8th St, Miami, FL 33101"), "America/New_York");
  assert.equal(inferSiteTimeZone("Charleston, West Virginia"), "America/New_York");
  assert.equal(inferSiteTimeZone(""), "America/New_York");
  assert.equal(inferSiteTimeZone("somewhere"), "America/New_York");
});

test("zonedClock follows the business zone across the UTC date line", () => {
  const evening = zonedClock(new Date("2026-12-12T03:30:00.000Z"), "America/New_York");
  assert.equal(evening.isoDate, "2026-12-11");
  assert.equal(evening.hour, 22);
  assert.match(evening.label, /December 11, 2026, 10:30 PM/);

  const sameInstant = zonedClock(new Date("2026-12-12T22:30:00.000Z"), "America/Los_Angeles");
  assert.equal(sameInstant.isoDate, "2026-12-12");
  assert.equal(sameInstant.hour, 14);
});
