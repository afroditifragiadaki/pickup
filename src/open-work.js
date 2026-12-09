import fs from "node:fs";

export function readOpenWork(path) {
  try {
    const parsed = JSON.parse(fs.readFileSync(path, "utf8"));
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item) => item && item.title)
      .map((item) => ({
        title: String(item.title),
        due: item.due ? String(item.due) : null,
        notes: item.notes ? String(item.notes) : null,
      }));
  } catch (error) {
    if (error.code === "ENOENT") return [];
    throw error;
  }
}

function normalizeTitle(value) {
  return String(value || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

// Drop backlog items that already have a matching event on the calendar, so
// Pickup stops re-pitching work it has already scheduled. The calendar is the
// source of truth for "handled" — no separate done-list to keep in sync, and an
// item re-surfaces on its own if its event is later deleted. An item counts as
// scheduled when an event's title is the item's title, or contains it as whole
// words ("ML: Homework 3 (work block)"). Only that direction: a short event
// like "Class" must not hide "Read for class". The prompt tells the agent to
// use the item's exact title when it schedules one, so this match holds.
export function pendingOpenWork(openWork, events) {
  const scheduled = (events || []).map((e) => ` ${normalizeTitle(e.title)} `).filter((s) => s.trim());
  return (openWork || []).filter((item) => {
    const title = normalizeTitle(item.title);
    if (!title) return false;
    return !scheduled.some((s) => s.includes(` ${title} `));
  });
}

// Render the backlog for the prompt. Anything already past its due date (and so
// still unsubmitted, since scheduled/handled work is filtered out upstream) is
// tagged OVERDUE and listed first, so Pickup raises it before the rest of the
// week. todayYmd is the caller's local date as YYYY-MM-DD.
export function formatOpenWork(items, todayYmd) {
  if (!items.length) return "Nothing on the open-work list.";
  const decorated = items.map((item) => {
    const ymd = (String(item.due || "").match(/\d{4}-\d{2}-\d{2}/) || [])[0] || null;
    return { item, overdue: Boolean(todayYmd && ymd && ymd < todayYmd) };
  });
  decorated.sort((a, b) => Number(b.overdue) - Number(a.overdue));
  return decorated
    .map(({ item, overdue }) => {
      const due = item.due ? `, due ${item.due}` : "";
      const notes = item.notes ? `. ${item.notes}` : "";
      const flag = overdue ? " [OVERDUE — past due, not submitted]" : "";
      return `- ${item.title}${due}${notes}${flag}`;
    })
    .join("\n");
}
