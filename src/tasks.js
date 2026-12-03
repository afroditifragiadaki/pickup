import { google } from "googleapis";
import { canvasConfigured, listCanvasDeadlines } from "./canvas.js";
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
      source: "tasks",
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

// The backlog: Google Tasks when reachable, Canvas school deadlines when
// configured, otherwise the local open-work.json file. An empty-but-reachable
// Tasks account means no Tasks items — the file is only used when Tasks errors
// out and Canvas is not configured.
export async function loadOpenWork(cfg) {
  const fromCanvas = await loadCanvas(cfg);
  try {
    return mergeOpenWork(await listOpenTasks(cfg), fromCanvas);
  } catch (error) {
    if (fromCanvas.length) {
      console.log("open work: Tasks unavailable, using Canvas —", error.message);
      return fromCanvas;
    }
    console.log("open work: using open-work.json fallback —", error.message);
    return readOpenWork(cfg.openWorkPath);
  }
}

export function mergeOpenWork(...lists) {
  const out = [];
  const seen = new Set();
  for (const list of lists) {
    for (const item of list || []) {
      if (!item?.title) continue;
      const key = String(item.title)
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, " ")
        .trim();
      if (!key || seen.has(key)) continue;
      seen.add(key);
      out.push(item);
    }
  }
  return out;
}

async function loadCanvas(cfg) {
  if (!canvasConfigured(cfg)) return [];
  try {
    return await listCanvasDeadlines(cfg);
  } catch (error) {
    console.log("open work: Canvas skipped —", error.message);
    return [];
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
