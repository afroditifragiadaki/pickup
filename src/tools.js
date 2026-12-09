import { checkApply } from "./guard.js";
import { formatRange, parseClock, resolveDay, ymdInZone, zonedDateTime } from "./time.js";
import { rhythmWindows } from "./rhythm.js";
import { findFreeSlot } from "./slots.js";

export const toolDefinitions = [
  {
    type: "function",
    name: "read_week",
    description: "Read events already on the calendar for the next seven days.",
    parameters: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    type: "function",
    name: "list_open_work",
    description: "List deadlines and other work that still have no block.",
    parameters: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    type: "function",
    name: "propose_change",
    description:
      "Choose one exact slot for an add, move, or shorten. Writes nothing. Say the returned hours out loud before asking to write.",
    parameters: {
      type: "object",
      additionalProperties: false,
      properties: {
        action: { type: "string", enum: ["add", "move", "shorten"] },
        title: { type: "string" },
        event_id: { type: "string", description: "Required for move and shorten." },
        day: { type: "string", description: "YYYY-MM-DD or a weekday name." },
        start: { type: "string", description: "HH:MM in the person's timezone." },
        end: { type: "string", description: "HH:MM in the person's timezone." },
        duration_minutes: { type: "number" },
        window: {
          type: "string",
          enum: ["morning", "afternoon", "evening", "focus", "any"],
          description: "Part of their day to search. focus = their best-work hours, for work that needs real concentration.",
        },
      },
      required: ["action", "title"],
    },
  },
  {
    type: "function",
    name: "remember",
    description:
      "Save something lasting about this person so future calls already know it: their name, when they wake or do their best work, a goal, a standing preference. Not for one-off scheduling in this call — only things true next week too.",
    parameters: {
      type: "object",
      additionalProperties: false,
      properties: {
        category: {
          type: "string",
          enum: ["identity", "rhythm", "preference", "goal", "fact"],
          description: "identity/rhythm/preference set one attribute (give key); goal/fact add to a list.",
        },
        key: {
          type: "string",
          description:
            "For identity/rhythm/preference, which attribute: e.g. name, role, pronouns, wakeTime, bedtime, deepWork, fadesAfter, tone, scheduling, avoid. For goal/fact, an optional short topic (e.g. work-schedule) — reuse the same topic when you correct or refine something you already saved so it updates in place instead of adding a duplicate.",
        },
        value: { type: "string", description: "The thing to remember, in plain words." },
      },
      required: ["category", "value"],
    },
  },
  {
    type: "function",
    name: "apply_change",
    description:
      "Write the one change they just agreed to. Set agreed to true only after a clear yes. A delete also needs the event id or its exact title.",
    parameters: {
      type: "object",
      additionalProperties: false,
      properties: {
        action: { type: "string", enum: ["add", "move", "shorten", "delete"] },
        title: { type: "string" },
        event_id: { type: "string" },
        start: { type: "string", description: "ISO start from propose_change." },
        end: { type: "string", description: "ISO end from propose_change." },
        agreed: { type: "boolean" },
      },
      required: ["action", "agreed"],
    },
  },
];

export function createTools({ listEvents, createEvent, updateEvent, deleteEvent, listOpenWork, saveMemory, getRhythm, timeZone, now = () => new Date() }) {
  return {
    definitions: toolDefinitions,
    async execute(name, args, state) {
      try {
        if (name === "read_week") return await readWeek(listEvents, timeZone);
        if (name === "list_open_work") return { items: await listOpenWork() };
        if (name === "remember") return await rememberFact(args, saveMemory);
        if (name === "propose_change") return await propose(args, state, { listEvents, getRhythm, timeZone, now });
        if (name === "apply_change") {
          return await apply(args, state, { listEvents, createEvent, updateEvent, deleteEvent, timeZone });
        }
        return { error: `Unknown tool: ${name}` };
      } catch (error) {
        return { error: error.message || "Tool failed." };
      }
    },
  };
}

async function rememberFact(args, saveMemory) {
  if (typeof saveMemory !== "function") return { error: "Memory is not available." };
  const value = String(args?.value ?? "").trim();
  if (!value) return { error: "Nothing to remember." };
  const saved = await saveMemory({ category: args.category, key: args.key, value });
  return { saved: true, category: args.category, key: args.key || null, say: "Got it, noted." };
}

async function readWeek(listEvents, timeZone) {
  const events = await listEvents();
  return {
    events: events.map((event) => ({
      id: event.id,
      title: event.title,
      start: event.start.toISOString(),
      end: event.end.toISOString(),
      all_day: event.allDay,
      say: event.allDay ? `${event.title}, all day` : `${event.title}, ${formatRange(event.start, event.end, timeZone)}`,
    })),
  };
}

async function propose(args, state, { listEvents, getRhythm, timeZone, now }) {
  const action = args.action;
  if (!["add", "move", "shorten"].includes(action)) {
    return { error: "propose_change only adds, moves, or shortens." };
  }
  const events = await listEvents();
  const current = args.event_id ? events.find((event) => event.id === args.event_id) : null;
  // A move keeps the event's own length unless a new duration is given, so a
  // three-hour block doesn't come back as one hour.
  const defaultMinutes = action === "move" && current ? (current.end - current.start) / 60000 : 60;
  const durationMs = Math.min(Math.max(Number(args.duration_minutes) || defaultMinutes, 15), 8 * 60) * 60 * 1000;

  if (action === "shorten") {
    const event = events.find((item) => item.id === args.event_id);
    if (!event) return { error: "Name the event to shorten." };
    const day = args.day ? resolveDay(args.day, now(), timeZone) : null;
    const endClock = parseClock(args.end);
    if (!day || !endClock) return { error: "Give the day and the new end as HH:MM." };
    const end = zonedDateTime(day, endClock, timeZone);
    if (end <= event.start || end >= event.end) {
      return { error: "The new end has to fall inside the event." };
    }
    return remember(state, {
      action,
      title: args.title || event.title,
      event_id: event.id,
      start: event.start.toISOString(),
      end: end.toISOString(),
      say: formatRange(event.start, end, timeZone),
    });
  }

  if (action === "move" && !current) return { error: "Name the event to change." };

  const day = resolveDay(args.day, now(), timeZone);
  if (!day) return { error: "Give a weekday or a YYYY-MM-DD day." };
  // Search inside their own day (wake time, when they fade, best-work hours)
  // when the profile has it; otherwise the fixed 8 AM to 9 PM defaults.
  const windows = rhythmWindows(readRhythm(getRhythm));
  const asked = ["morning", "afternoon", "evening", "focus", "any"].includes(args.window) ? args.window : "any";
  // No known best-work hours: a focus block can go anywhere in their day.
  const windowName = asked === "focus" && !windows.focus ? "any" : asked;
  if (!windows[windowName]) return { error: `No free time ${windowName} on that day.` };
  const [windowStart, windowEnd] = windows[windowName];
  const startClock = parseClock(args.start);
  const endClock = parseClock(args.end);
  const preferredStart = startClock ? zonedDateTime(day, startClock, timeZone) : null;
  const preferredEnd = endClock ? zonedDateTime(day, endClock, timeZone) : null;
  if (preferredStart && preferredEnd && preferredEnd <= preferredStart) {
    return { error: "The end has to be after the start." };
  }
  let rangeStart = zonedDateTime(day, windowStart, timeZone);
  const rangeEnd = zonedDateTime(day, windowEnd, timeZone);
  const nowDate = now();
  if (day === ymdInZone(nowDate, timeZone) && rangeStart < nowDate) {
    rangeStart = ceilTo(nowDate, 5);
  }
  if (rangeStart >= rangeEnd) return { error: `No free time ${windowName} on that day.` };
  // All-day events (birthdays, holidays, deadlines) and events marked "free"
  // don't take up hours, so they never block a slot.
  const others = events.filter((event) => event.id !== args.event_id && takesTime(event));
  const slot = findFreeSlot({
    events: others,
    rangeStart,
    rangeEnd,
    durationMs: preferredStart && preferredEnd ? preferredEnd - preferredStart : durationMs,
    preferredStart,
    preferredEnd,
  });
  if (!slot) return { error: `No free time ${windowName} on that day.` };

  const found = formatRange(slot.start, slot.end, timeZone);
  const requested =
    preferredStart && preferredEnd ? formatRange(preferredStart, preferredEnd, timeZone) : null;
  return remember(state, {
    action,
    title: args.title || current?.title,
    event_id: args.event_id || null,
    start: slot.start.toISOString(),
    end: slot.end.toISOString(),
    say: requested && slot.moved ? `${requested} is not free. ${found} is free.` : found,
  });
}

function readRhythm(getRhythm) {
  if (typeof getRhythm !== "function") return {};
  try {
    return getRhythm() || {};
  } catch {
    // An unreadable profile shouldn't stop scheduling; use the defaults.
    return {};
  }
}

async function apply(args, state, deps) {
  // Match this write to one of the outstanding proposals by its start time, so a
  // batch ("write all three") applies each to the right proposal instead of only
  // the most recent one. checkApply still validates agreement and exact hours.
  const proposal = args.action === "delete" ? null : findProposal(state, args);
  const decision = checkApply(proposal, args);
  if (!decision.ok) return { error: decision.error };

  if (args.action === "delete") {
    const events = await deps.listEvents();
    const eventId = resolveDeleteId(events, args);
    if (eventId.error) return eventId;
    await deps.deleteEvent(eventId);
    const match = events.find((event) => event.id === eventId);
    return { wrote: true, action: "delete", title: match?.title || args.title, say: `Removed ${match?.title || args.title}.` };
  }

  const change = {
    title: proposal.title,
    eventId: proposal.event_id,
    start: proposal.start,
    end: proposal.end,
  };
  const written = args.action === "add" ? await deps.createEvent(change) : await deps.updateEvent(change);
  // Drop the applied proposal so re-applying it (a retry) is refused rather than
  // writing a duplicate.
  forget(state, proposal);
  return {
    wrote: true,
    action: args.action,
    event_id: written.id,
    title: written.title,
    say: `${formatRange(written.start, written.end, deps.timeZone)} is on the calendar.`,
  };
}

function resolveDeleteId(events, args) {
  if (args.event_id) {
    const match = events.find((event) => event.id === args.event_id);
    if (!match) return { error: "That event is not on the calendar." };
    return match.id;
  }
  const matches = events.filter((event) => event.title.toLowerCase() === String(args.title || "").toLowerCase());
  if (matches.length !== 1) return { error: "Name one specific event to delete." };
  return matches[0].id;
}

function takesTime(event) {
  return !event.allDay && !event.transparent;
}

function ceilTo(date, minutes) {
  const ms = minutes * 60 * 1000;
  return new Date(Math.ceil(date.getTime() / ms) * ms);
}

function findProposal(state, args) {
  const list = state.proposals || [];
  // Start time keys a proposal (checkApply then verifies the end and action).
  return list.find((p) => p.action === args.action && p.start === args.start) || null;
}

function forget(state, proposal) {
  if (state.proposals) state.proposals = state.proposals.filter((p) => p !== proposal);
}

function remember(state, proposal) {
  const entry = {
    action: proposal.action,
    title: proposal.title,
    event_id: proposal.event_id,
    start: proposal.start,
    end: proposal.end,
  };
  if (!Array.isArray(state.proposals)) state.proposals = [];
  // Replace any earlier proposal for the same slot, then keep this one. Cap the
  // list so a long call can't grow it without bound.
  state.proposals = state.proposals.filter(
    (p) => !(p.action === entry.action && p.start === entry.start && p.end === entry.end),
  );
  state.proposals.push(entry);
  if (state.proposals.length > 24) state.proposals = state.proposals.slice(-24);
  return { writes: false, ...proposal };
}
