export const DEFAULT_SITE_TIME_ZONE = "America/New_York";

const STATE_TIME_ZONES: Record<string, string> = {
  AL: "America/Chicago",
  AK: "America/Anchorage",
  AZ: "America/Phoenix",
  AR: "America/Chicago",
  CA: "America/Los_Angeles",
  CO: "America/Denver",
  CT: "America/New_York",
  DE: "America/New_York",
  DC: "America/New_York",
  FL: "America/New_York",
  GA: "America/New_York",
  HI: "Pacific/Honolulu",
  ID: "America/Boise",
  IL: "America/Chicago",
  IN: "America/Indiana/Indianapolis",
  IA: "America/Chicago",
  KS: "America/Chicago",
  KY: "America/New_York",
  LA: "America/Chicago",
  ME: "America/New_York",
  MD: "America/New_York",
  MA: "America/New_York",
  MI: "America/Detroit",
  MN: "America/Chicago",
  MS: "America/Chicago",
  MO: "America/Chicago",
  MT: "America/Denver",
  NE: "America/Chicago",
  NV: "America/Los_Angeles",
  NH: "America/New_York",
  NJ: "America/New_York",
  NM: "America/Denver",
  NY: "America/New_York",
  NC: "America/New_York",
  ND: "America/Chicago",
  OH: "America/New_York",
  OK: "America/Chicago",
  OR: "America/Los_Angeles",
  PA: "America/New_York",
  RI: "America/New_York",
  SC: "America/New_York",
  SD: "America/Chicago",
  TN: "America/Chicago",
  TX: "America/Chicago",
  UT: "America/Denver",
  VT: "America/New_York",
  VA: "America/New_York",
  WA: "America/Los_Angeles",
  WV: "America/New_York",
  WI: "America/Chicago",
  WY: "America/Denver",
};

const STATE_NAMES: ReadonlyArray<readonly [string, string]> = [
  ["alabama", "AL"],
  ["alaska", "AK"],
  ["arizona", "AZ"],
  ["arkansas", "AR"],
  ["california", "CA"],
  ["colorado", "CO"],
  ["connecticut", "CT"],
  ["delaware", "DE"],
  ["district of columbia", "DC"],
  ["florida", "FL"],
  ["georgia", "GA"],
  ["hawaii", "HI"],
  ["idaho", "ID"],
  ["illinois", "IL"],
  ["indiana", "IN"],
  ["iowa", "IA"],
  ["kansas", "KS"],
  ["kentucky", "KY"],
  ["louisiana", "LA"],
  ["maine", "ME"],
  ["maryland", "MD"],
  ["massachusetts", "MA"],
  ["michigan", "MI"],
  ["minnesota", "MN"],
  ["mississippi", "MS"],
  ["missouri", "MO"],
  ["montana", "MT"],
  ["nebraska", "NE"],
  ["nevada", "NV"],
  ["new hampshire", "NH"],
  ["new jersey", "NJ"],
  ["new mexico", "NM"],
  ["new york", "NY"],
  ["north carolina", "NC"],
  ["north dakota", "ND"],
  ["ohio", "OH"],
  ["oklahoma", "OK"],
  ["oregon", "OR"],
  ["pennsylvania", "PA"],
  ["rhode island", "RI"],
  ["south carolina", "SC"],
  ["south dakota", "SD"],
  ["tennessee", "TN"],
  ["texas", "TX"],
  ["utah", "UT"],
  ["vermont", "VT"],
  ["virginia", "VA"],
  ["washington", "WA"],
  ["west virginia", "WV"],
  ["wisconsin", "WI"],
  ["wyoming", "WY"],
];

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"] as const;

const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
] as const;

export interface ZonedClock {
  isoDate: string;
  hour: number;
  minute: number;
  weekday: string;
  label: string;
}

export function validTimeZone(timeZone: string | null | undefined): string {
  const trimmed = timeZone?.trim() ?? "";
  if (!trimmed) return DEFAULT_SITE_TIME_ZONE;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: trimmed }).format(0);
    return trimmed;
  } catch {
    return DEFAULT_SITE_TIME_ZONE;
  }
}

/** Primary IANA zone for a US address. Unknown addresses use Eastern time. */
export function inferSiteTimeZone(address: string | null | undefined): string {
  const text = address?.trim() ?? "";
  if (!text) return DEFAULT_SITE_TIME_ZONE;
  const fromAbbr = lastStateAbbreviation(text);
  const fromName = lastStateName(text);
  const abbr = laterState(fromAbbr, fromName);
  return abbr ? STATE_TIME_ZONES[abbr] ?? DEFAULT_SITE_TIME_ZONE : DEFAULT_SITE_TIME_ZONE;
}

export function zonedClock(now: Date, timeZone: string): ZonedClock {
  const zone = validTimeZone(timeZone);
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: zone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    weekday: "long",
  }).formatToParts(now);
  const read = (type: Intl.DateTimeFormatPartTypes) => parts.find((part) => part.type === type)?.value ?? "";
  const year = Number(read("year"));
  const month = Number(read("month"));
  const day = Number(read("day"));
  let hour = Number(read("hour"));
  if (hour === 24) hour = 0;
  const minute = Number(read("minute"));
  const weekday = read("weekday") || "Sunday";
  const isoDate = `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  return {
    isoDate,
    hour,
    minute,
    weekday,
    label: `${weekday}, ${MONTHS[month - 1] ?? "January"} ${day}, ${year}, ${formatClock(hour, minute)}`,
  };
}

export function weekdayName(isoDate: string): string {
  const [year, month, day] = isoDate.split("-").map(Number);
  if (!year || !month || !day) return "Sunday";
  return WEEKDAYS[new Date(Date.UTC(year, month - 1, day)).getUTCDay()] ?? "Sunday";
}

export function weekdayIndex(isoDate: string): number {
  return WEEKDAYS.indexOf(weekdayName(isoDate) as (typeof WEEKDAYS)[number]);
}

export function formatCalendarDate(isoDate: string): string {
  const [year, month, day] = isoDate.split("-").map(Number);
  if (!year || !month || !day) return isoDate;
  return `${weekdayName(isoDate)}, ${MONTHS[month - 1] ?? "January"} ${day}, ${year}`;
}

export function addIsoDays(isoDate: string, days: number): string {
  const [year, month, day] = isoDate.split("-").map(Number);
  const utc = new Date(Date.UTC(year, month - 1, day + days));
  return utc.toISOString().slice(0, 10);
}

function formatClock(hour24: number, minute: number): string {
  const period = hour24 >= 12 ? "PM" : "AM";
  let hour = hour24 % 12;
  if (hour === 0) hour = 12;
  return `${hour}:${String(minute).padStart(2, "0")} ${period}`;
}

function laterState(
  left: { index: number; abbr: string } | null,
  right: { index: number; abbr: string } | null,
): string | null {
  if (!left) return right?.abbr ?? null;
  if (!right) return left.abbr;
  return right.index > left.index ? right.abbr : left.abbr;
}

function lastStateAbbreviation(address: string): { index: number; abbr: string } | null {
  const upper = address.toUpperCase();
  let best: { index: number; abbr: string } | null = null;
  const patterns = [
    /,\s*([A-Z]{2})\b/g,
    /\b([A-Z]{2})\s+\d{5}(?:-\d{4})?\b/g,
  ];
  for (const pattern of patterns) {
    for (const match of collectMatches(upper, pattern)) {
      const abbr = match[1];
      if (!abbr || !STATE_TIME_ZONES[abbr]) continue;
      const index = match.index ?? 0;
      if (!best || index >= best.index) best = { index, abbr };
    }
  }
  return best;
}

function lastStateName(address: string): { index: number; abbr: string } | null {
  const lower = address.toLowerCase();
  let best: { index: number; end: number; length: number; abbr: string } | null = null;
  for (const [name, abbr] of STATE_NAMES) {
    const pattern = new RegExp(`\\b${name}\\b`, "g");
    for (const match of collectMatches(lower, pattern)) {
      const index = match.index ?? 0;
      const end = index + name.length;
      if (!best || end > best.end || (end === best.end && name.length > best.length)) {
        best = { index, end, length: name.length, abbr };
      }
    }
  }
  return best ? { index: best.index, abbr: best.abbr } : null;
}

function collectMatches(text: string, pattern: RegExp): RegExpExecArray[] {
  const flags = pattern.flags.includes("g") ? pattern.flags : `${pattern.flags}g`;
  const expression = new RegExp(pattern.source, flags);
  const matches: RegExpExecArray[] = [];
  let match = expression.exec(text);
  while (match) {
    matches.push(match);
    if (match.index === expression.lastIndex) expression.lastIndex += 1;
    match = expression.exec(text);
  }
  return matches;
}
