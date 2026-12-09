// Turn the person's saved rhythm (data/profile.json → rhythm) into the hour
// windows propose_change searches. The onboarding interview stores rhythm as
// spoken words ("around 7", "9 to noon", "after 9pm"), so parsing here is
// forgiving: anything it can't read falls back to the fixed defaults in WINDOWS.

import { WINDOWS } from "./time.js";

const MORNING_END = "12:00";
const AFTERNOON_END = "17:00";
// Give them a little time after waking before the first block.
const WAKE_BUFFER_MIN = 60;
// Stop booking an hour before bed.
const BED_BUFFER_MIN = 60;

// Read a loose spoken clock time. `prefer` decides a bare hour with no am/pm:
// "am" for wake times, "pm" for evening limits, otherwise a daytime guess.
export function parseLooseClock(text, prefer) {
  const raw = String(text || "").toLowerCase().trim();
  if (!raw) return null;
  if (/\bnoon\b|\bmidday\b/.test(raw)) return "12:00";
  if (/\bmidnight\b/.test(raw)) return "00:00";
  const match = raw.match(/(\d{1,2})(?:[:.](\d{2}))?\s*(a\.?m\.?|p\.?m\.?)?/);
  if (!match) return null;
  let hour = Number(match[1]);
  const minute = Number(match[2] || 0);
  if (hour > 23 || minute > 59) return null;
  const period = match[3]?.[0];
  if (period) {
    if (hour < 1 || hour > 12) return null;
    if (period === "a") hour = hour === 12 ? 0 : hour;
    else hour = hour === 12 ? 12 : hour + 12;
  } else if (hour >= 1 && hour <= 12) {
    if (prefer === "pm") hour = hour === 12 ? 0 : hour + 12;
    else if (prefer !== "am" && hour <= 6) hour += 12;
  }
  return toClock(hour * 60 + minute);
}

// A focus period: a named part of the day ("mornings") or a range ("9 to noon",
// "2-5pm"). Returns [start, end] clocks or null.
function parseFocus(text, dayStart, dayEnd) {
  const raw = String(text || "").toLowerCase();
  if (!raw.trim()) return null;
  const parts = raw.split(/\s*(?:-|–|—|\bto\b|\buntil\b|\btill\b)\s*/);
  if (parts.length >= 2) {
    const endPeriod = parts[1].match(/(a|p)\.?m/)?.[1];
    // "2-5pm": the end's am/pm carries to a bare start.
    const startText = /(a|p)\.?m|noon|midnight/.test(parts[0]) || !endPeriod ? parts[0] : `${parts[0]} ${endPeriod}m`;
    const start = parseLooseClock(startText);
    const end = parseLooseClock(parts[1]);
    if (start && end && minutes(end) > minutes(start)) return [start, end];
  }
  if (/morning/.test(raw)) return [dayStart, MORNING_END];
  if (/afternoon/.test(raw)) return [MORNING_END, AFTERNOON_END];
  if (/evening|night/.test(raw)) return [AFTERNOON_END, dayEnd];
  return null;
}

// The windows propose_change uses, shaped like WINDOWS plus a "focus" window.
// With no usable rhythm this returns the defaults unchanged.
export function rhythmWindows(rhythm = {}) {
  const [defaultStart, defaultEnd] = WINDOWS.any;
  let dayStart = defaultStart;
  let dayEnd = defaultEnd;

  const wake = parseLooseClock(rhythm?.wakeTime, "am");
  if (wake) dayStart = toClock(minutes(wake) + WAKE_BUFFER_MIN);

  const ends = [];
  const fades = parseLooseClock(rhythm?.fadesAfter, "pm");
  if (fades) ends.push(minutes(fades));
  const bed = parseLooseClock(rhythm?.bedtime, "pm");
  // A bedtime after midnight leaves the evening open; only an evening bedtime caps it.
  if (bed && minutes(bed) > minutes(dayStart)) ends.push(minutes(bed) - BED_BUFFER_MIN);
  const end = ends.length ? Math.min(...ends) : null;
  if (end != null && end > minutes(dayStart)) dayEnd = toClock(end);

  // A rhythm that leaves no day at all is unreadable; keep the defaults.
  if (minutes(dayEnd) <= minutes(dayStart)) {
    dayStart = defaultStart;
    dayEnd = defaultEnd;
  }

  const windows = {
    morning: clip([dayStart, MORNING_END], dayStart, dayEnd),
    afternoon: clip([MORNING_END, AFTERNOON_END], dayStart, dayEnd),
    evening: clip([AFTERNOON_END, dayEnd], dayStart, dayEnd),
    any: [dayStart, dayEnd],
  };
  const focus = parseFocus(rhythm?.deepWork, dayStart, dayEnd);
  windows.focus = focus ? clip(focus, dayStart, dayEnd) : null;
  return windows;
}

// Keep a window inside the waking day; an empty result is null.
function clip([start, end], dayStart, dayEnd) {
  const from = Math.max(minutes(start), minutes(dayStart));
  const to = Math.min(minutes(end), minutes(dayEnd));
  return to > from ? [toClock(from), toClock(to)] : null;
}

function minutes(clock) {
  const [h, m] = clock.split(":").map(Number);
  return h * 60 + m;
}

function toClock(total) {
  const bounded = Math.max(0, Math.min(total, 23 * 60 + 59));
  return `${String(Math.floor(bounded / 60)).padStart(2, "0")}:${String(bounded % 60).padStart(2, "0")}`;
}
