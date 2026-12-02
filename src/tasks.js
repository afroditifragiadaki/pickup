import { google } from "googleapis";
import { authedClient } from "./calendar.js";
import { readOpenWork } from "./open-work.js";

// Turn Google Tasks items into the backlog shape Pickup already understands
// ({ title, due, notes }). Completed and untitled tasks are dropped.
export function tasksToOpenWork(items) {
  return (items || [])
    .filter((task) => task && task.title && task.status !== "completed")
    .map((task) => ({
      title: String(task.title).trim(),
      due: task.due ? formatDue(task.due) : null,
      notes: task.notes ? String(task.notes).trim() : null,
    }));
}

// Read incomplete tasks from the user's Google Tasks. With no GOOGLE_TASKS_LIST
// set, every task list is included; set it to a list id to read just one.
export async function listOpenTasks(cfg) {
  const tasks = google.tasks({ version: "v1", auth: authedClient(cfg) });
  const lists = cfg.tasksListId
    ? [{ id: cfg.tasksListId }]
    : (await tasks.tasklists.list({ maxResults: 100 })).data.items || [];
  const out = [];
  for (const list of lists) {
    if (!list?.id) continue;
    const res = await tasks.tasks.list({
      tasklist: list.id,
      showCompleted: false,
      showHidden: false,
      maxResults: 100,
    });
    out.push(...tasksToOpenWork(res.data.items));
  }
  return out;
}

// The backlog source: Google Tasks when it's reachable, otherwise the local
// open-work.json file. An empty-but-reachable Tasks account means an empty
// backlog (nothing open) — the file is only used when Tasks errors out.
export async function loadOpenWork(cfg) {
  try {
    return await listOpenTasks(cfg);
  } catch (error) {
    console.log("open work: using open-work.json fallback —", error.message);
    return readOpenWork(cfg.openWorkPath);
  }
}

// Google Tasks due dates are date-only (the time is always midnight UTC), so
// render just the day without shifting it across a timezone boundary.
function formatDue(due) {
  const ymd = String(due).slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return null;
  const weekday = new Date(`${ymd}T12:00:00Z`).toLocaleDateString("en-US", {
    weekday: "long",
    timeZone: "UTC",
  });
  return `${weekday} ${ymd}`;
}
