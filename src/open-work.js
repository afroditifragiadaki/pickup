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
// item re-surfaces on its own if its event is later deleted. Matching is by
// normalized title (exact, or one title contained in the other), because
// apply_change creates events using the open-work title.
export function pendingOpenWork(openWork, events) {
  const scheduled = (events || []).map((e) => normalizeTitle(e.title)).filter(Boolean);
  return (openWork || []).filter((item) => {
    const title = normalizeTitle(item.title);
    if (!title) return false;
    return !scheduled.some((s) => s === title || s.includes(title) || title.includes(s));
  });
}

export function formatOpenWork(items) {
  if (!items.length) return "Nothing on the open-work list.";
  return items
    .map((item) => {
      const due = item.due ? `, due ${item.due}` : "";
      const notes = item.notes ? `. ${item.notes}` : "";
      return `- ${item.title}${due}${notes}`;
    })
    .join("\n");
}
