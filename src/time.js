const WEEKDAYS = [
  "sunday",
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
];

export function zonedParts(date, timeZone) {
  const fmt = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    weekday: "long",
  });
  const bag = {};
  for (const part of fmt.formatToParts(date)) {
    if (part.type !== "literal") bag[part.type] = part.value;
  }
  if (bag.hour === "24") bag.hour = "00";
  return bag;
}

export function ymdInZone(date, timeZone) {
  const p = zonedParts(date, timeZone);
  return `${p.year}-${p.month}-${p.day}`;
}

export function hmInZone(date, timeZone) {
  const p = zonedParts(date, timeZone);
  return `${p.hour}:${p.minute}`;
}

export function addDays(ymd, days) {
  const [y, m, d] = ymd.split("-").map(Number);
  const shifted = new Date(Date.UTC(y, m - 1, d + days));
  const year = shifted.getUTCFullYear();
  const month = String(shifted.getUTCMonth() + 1).padStart(2, "0");
  const day = String(shifted.getUTCDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function zonedDateTime(ymd, hm, timeZone) {
  const [y, m, d] = ymd.split("-").map(Number);
  const [hh, mm] = hm.split(":").map(Number);
  const want = Date.UTC(y, m - 1, d, hh, mm, 0);
  let utc = want;
  for (let i = 0; i < 2; i += 1) {
    const p = zonedParts(new Date(utc), timeZone);
    const asUtc = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second);
    utc += want - asUtc;
  }
  return new Date(utc);
}

export function resolveDay(day, now, timeZone) {
  const raw = String(day || "").trim().toLowerCase();
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw;
  const idx = WEEKDAYS.indexOf(raw);
  if (idx < 0) return null;
  const today = ymdInZone(now, timeZone);
  const todayName = zonedParts(now, timeZone).weekday.toLowerCase();
  const todayIdx = WEEKDAYS.indexOf(todayName);
  const delta = (idx - todayIdx + 7) % 7;
  return addDays(today, delta);
}

export function weekRange(now, timeZone) {
  const startDay = ymdInZone(now, timeZone);
  const start = zonedDateTime(startDay, "00:00", timeZone);
  const end = zonedDateTime(addDays(startDay, 7), "00:00", timeZone);
  return { start, end };
}

export function formatClock(date, timeZone) {
  const p = zonedParts(date, timeZone);
  const hour = String(Number(p.hour));
  return `${p.weekday} ${hour}:${p.minute}`;
}

export function formatRange(start, end, timeZone) {
  const a = zonedParts(start, timeZone);
  const b = zonedParts(end, timeZone);
  const sameDay = a.year === b.year && a.month === b.month && a.day === b.day;
  const startText = `${a.weekday} ${Number(a.hour)}:${a.minute}`;
  const endText = sameDay ? `${Number(b.hour)}:${b.minute}` : `${b.weekday} ${Number(b.hour)}:${b.minute}`;
  return `${startText} to ${endText}`;
}

export function parseClock(value) {
  if (!value) return null;
  const match = String(value).trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return null;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (hour > 23 || minute > 59) return null;
  return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}

export const WINDOWS = {
  morning: ["08:00", "12:00"],
  afternoon: ["12:00", "17:00"],
  evening: ["17:00", "21:00"],
  any: ["08:00", "21:00"],
};
