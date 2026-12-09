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

// The backlog the agent picks up: the user's Google Tasks. Canvas deadlines are
// synced into Tasks before the call (see syncCanvasToTasks), so Tasks is the one
// source. The local open-work.json file is used only when Tasks can't be read.
export async function loadOpenWork(cfg) {
  try {
    return await listOpenTasks(cfg);
  } catch (error) {
    console.log("open work: using open-work.json fallback —", error.message);
    return readOpenWork(cfg.openWorkPath);
  }
}

// Fetch Canvas deadlines and create a Google Task for each one that is not there
// yet, carrying the deadline date. Idempotent: every task made this way is
// tagged in its notes with the Canvas assignment id ("[canvas#123]"), so
// re-running never duplicates, and hand-added tasks are left untouched.
//
// It also closes the loop the other way: an open synced task whose assignment
// Canvas no longer lists as open work (it was submitted, or it is past the
// overdue window) is marked completed, so Pickup stops pitching it. Returns a
// count summary; writes need the writable Tasks OAuth scope.
export async function syncCanvasToTasks(cfg, deps = {}) {
  if (!canvasConfigured(cfg)) return { added: 0, skipped: 0, completed: 0, canvas: 0 };
  const now = deps.now || new Date();
  const listDeadlines = deps.listDeadlines || ((c) => listCanvasDeadlines(c, fetch, now));
  const api = deps.tasksApi || google.tasks({ version: "v1", auth: authedClient(cfg) });
  const listId = cfg.tasksListId || "@default";

  // If Canvas can't be read this throws, before anything is completed.
  const deadlines = await listDeadlines(cfg);
  const existing = await listAllTasks(api, listId);
  const seen = new Set(existing.map((t) => markerOf(t.notes)).filter(Boolean));
  const stillOpen = new Set(
    deadlines.map((item) => (item.canvasId != null ? `canvas#${item.canvasId}` : null)).filter(Boolean),
  );

  let added = 0;
  let skipped = 0;
  for (const item of deadlines) {
    const marker = item.canvasId != null ? `canvas#${item.canvasId}` : null;
    if (!marker || seen.has(marker)) {
      skipped += 1;
      continue;
    }
    await api.tasks.insert({ tasklist: listId, requestBody: taskBody(item, marker, cfg.timeZone) });
    seen.add(marker);
    added += 1;
  }

  let completed = 0;
  for (const task of existing) {
    const marker = markerOf(task.notes);
    if (!marker || !task.id || task.status === "completed" || stillOpen.has(marker)) continue;
    await api.tasks.patch({ tasklist: listId, task: task.id, requestBody: { status: "completed" } });
    completed += 1;
  }
  return { added, skipped, completed, canvas: deadlines.length };
}

// Every task on the list, completed and hidden ones included, across pages, so
// a long list can't hide an old marker and cause a duplicate.
async function listAllTasks(api, listId) {
  const out = [];
  let pageToken;
  for (let page = 0; page < 20; page += 1) {
    const res = await api.tasks.list({
      tasklist: listId,
      showCompleted: true,
      showHidden: true,
      maxResults: 100,
      ...(pageToken ? { pageToken } : {}),
    });
    out.push(...(res.data?.items || []));
    pageToken = res.data?.nextPageToken;
    if (!pageToken) break;
  }
  return out;
}

function taskBody(item, marker, timeZone) {
  const notes = [];
  if (item.notes) notes.push(item.notes);
  if (item.due) notes.push(`Due ${item.due}`);
  notes.push(`[${marker}]`);
  const body = { title: item.title, notes: notes.join("\n") };
  const day = item.dueAt ? localDay(item.dueAt, timeZone) : null;
  // Google Tasks due is date-only; pin it to the deadline's local calendar day
  // so a late-night deadline doesn't roll to the next day in UTC.
  if (day) body.due = `${day}T00:00:00.000Z`;
  return body;
}

function localDay(iso, timeZone) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: timeZone || "UTC",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

function markerOf(notes) {
  const match = String(notes || "").match(/canvas#(\d+)/);
  return match ? `canvas#${match[1]}` : null;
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
