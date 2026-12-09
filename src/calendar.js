import fs from "node:fs";
import { google } from "googleapis";
import { formatRange, weekRange, zonedDateTime, zonedParts } from "./time.js";

const REDIRECT = "http://127.0.0.1:42813/callback";

export function calendarConfigured(cfg) {
  return Boolean(cfg.googleClientId && cfg.googleClientSecret && fs.existsSync(cfg.googleTokenPath));
}

export async function listWeek(cfg, now = new Date()) {
  const calendar = await client(cfg);
  const { start, end } = weekRange(now, cfg.timeZone);
  const response = await calendar.events.list({
    calendarId: cfg.calendarId,
    timeMin: start.toISOString(),
    timeMax: end.toISOString(),
    singleEvents: true,
    orderBy: "startTime",
    maxResults: 50,
  });
  return (response.data.items || []).map((event) => normalize(event, cfg.timeZone));
}

export async function createEvent(cfg, { title, start, end }) {
  const calendar = await client(cfg);
  const response = await calendar.events.insert({
    calendarId: cfg.calendarId,
    requestBody: {
      summary: title,
      start: { dateTime: start, timeZone: cfg.timeZone },
      end: { dateTime: end, timeZone: cfg.timeZone },
    },
  });
  return normalize(response.data, cfg.timeZone);
}

export async function updateEvent(cfg, { eventId, title, start, end }) {
  const calendar = await client(cfg);
  const response = await calendar.events.patch({
    calendarId: cfg.calendarId,
    eventId,
    requestBody: {
      summary: title,
      start: { dateTime: start, timeZone: cfg.timeZone },
      end: { dateTime: end, timeZone: cfg.timeZone },
    },
  });
  return normalize(response.data, cfg.timeZone);
}

export async function deleteEvent(cfg, eventId) {
  const calendar = await client(cfg);
  await calendar.events.delete({ calendarId: cfg.calendarId, eventId });
}

export function formatWeek(events, timeZone) {
  if (!events.length) return "The next seven days are empty.";
  return events
    .map((event) => {
      const when = event.allDay
        ? `${zonedParts(event.start, timeZone).weekday} all day`
        : formatRange(event.start, event.end, timeZone);
      return `- ${when}: ${event.title} (id: ${event.id})`;
    })
    .join("\n");
}

export function oauthClient(cfg) {
  return new google.auth.OAuth2(cfg.googleClientId, cfg.googleClientSecret, REDIRECT);
}

// A ready-to-use authenticated OAuth client, shared by the Calendar and Tasks
// APIs (both ride the same Google token). Refreshed tokens are saved back.
export function authedClient(cfg) {
  if (!calendarConfigured(cfg)) {
    throw new Error("Google is not connected. Run npm run auth.");
  }
  const auth = oauthClient(cfg);
  const saved = JSON.parse(fs.readFileSync(cfg.googleTokenPath, "utf8"));
  auth.setCredentials(saved);
  auth.on("tokens", (tokens) => {
    const merged = { ...saved, ...tokens };
    fs.writeFileSync(cfg.googleTokenPath, JSON.stringify(merged, null, 2), { mode: 0o600 });
  });
  return auth;
}

export { REDIRECT };

function normalize(event, timeZone) {
  const allDay = Boolean(event.start?.date && !event.start?.dateTime);
  const start = allDay
    ? zonedDateTime(event.start.date, "00:00", timeZone)
    : new Date(event.start.dateTime);
  const end = allDay
    ? zonedDateTime(event.end.date, "00:00", timeZone)
    : new Date(event.end.dateTime);
  return {
    id: event.id,
    title: event.summary || "(untitled)",
    start,
    end,
    allDay,
    transparent: event.transparency === "transparent",
  };
}

async function client(cfg) {
  return google.calendar({ version: "v3", auth: authedClient(cfg) });
}
