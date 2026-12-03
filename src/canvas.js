// School deadlines from Canvas LMS. Auth is a personal access token plus the
// school host. Assignments still open (upcoming or overdue, not submitted)
// become the same { title, due, notes } shape Google Tasks already uses.

export function canvasConfigured(cfg) {
  return Boolean(cfg.canvasBaseUrl && cfg.canvasToken);
}

// How far past its due date an unsubmitted assignment still counts as open
// work. Beyond this it is a leftover from an old term, not this week's work.
export const MAX_OVERDUE_DAYS = 14;

export function assignmentsToOpenWork(assignments, courseName, timeZone = "UTC", now = new Date()) {
  const course = shortCourse(courseName);
  return (assignments || [])
    .filter((item) => item && item.name && keepAssignment(item, now))
    .map((item) => ({
      title: course ? `${course}: ${String(item.name).trim()}` : String(item.name).trim(),
      due: item.due_at ? formatDueAt(item.due_at, timeZone) : null,
      dueAt: item.due_at || null,
      notes: buildNotes(item, course),
      canvasId: item.id ?? null,
      source: "canvas",
    }));
}

// Trim a Canvas course name down to what is worth saying out loud: drop a
// leading course-code segment ("IEORE4523_001_2025_3 - "), the instructor in
// parentheses ("(Paul Glasserman)"), and a trailing term tag ("FA2026").
export function shortCourse(name) {
  let s = String(name || "").trim();
  s = s.replace(/^[^\s-]*\d[^\s-]*\s*-\s*/, "");
  s = s.replace(/\s*\([^)]*\)/g, "");
  s = s.replace(/\s*(?:FA|SP|SU|FALL|SPRING|SUMMER|WI|WINTER)\s?\d{2,4}\s*$/i, "");
  s = s.replace(/\s*_\d{4}_\d+\s*$/, "");
  return s.replace(/\s+/g, " ").replace(/[\s:–-]+$/, "").trim();
}

export async function listCanvasDeadlines(cfg, fetchImpl = fetch, now = new Date()) {
  if (!canvasConfigured(cfg)) return [];
  const courses = await canvasGet(cfg, "/api/v1/courses", {
    enrollment_state: "active",
    per_page: "100",
  }, fetchImpl);
  const out = [];
  for (const course of courses) {
    if (!course?.id || course.access_restricted_by_date) continue;
    const courseName = String(course.name || course.course_code || `Course ${course.id}`).trim();
    const seen = new Set();
    for (const bucket of ["upcoming", "overdue"]) {
      const page = await canvasGet(
        cfg,
        `/api/v1/courses/${course.id}/assignments`,
        {
          bucket,
          order_by: "due_at",
          per_page: "100",
          "include[]": "submission",
        },
        fetchImpl,
      );
      for (const assignment of page) {
        if (!assignment?.id || seen.has(assignment.id)) continue;
        seen.add(assignment.id);
        out.push(...assignmentsToOpenWork([assignment], courseName, cfg.timeZone, now));
      }
    }
  }
  return out;
}

function keepAssignment(item, now = new Date()) {
  if (item.locked_for_user && !item.due_at) return false;
  // Skip long-overdue leftovers from past terms; keep upcoming and recently due.
  if (item.due_at) {
    const due = new Date(item.due_at);
    if (!Number.isNaN(due.getTime()) && now.getTime() - due.getTime() > MAX_OVERDUE_DAYS * 24 * 60 * 60 * 1000) {
      return false;
    }
  }
  const submission = item.submission;
  if (!submission) return true;
  const state = String(submission.workflow_state || "").toLowerCase();
  if (["submitted", "graded", "pending_review"].includes(state)) return false;
  if (submission.submitted_at) return false;
  return true;
}

function buildNotes(item, courseName) {
  const bits = [];
  if (courseName) bits.push(courseName);
  if (item.points_possible != null && item.points_possible !== "") {
    bits.push(`${item.points_possible} pts`);
  }
  bits.push("Canvas assignment");
  return bits.join(". ");
}

function formatDueAt(dueAt, timeZone = "UTC") {
  const date = new Date(dueAt);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleString("en-US", {
    weekday: "long",
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone,
    timeZoneName: "short",
  });
}

async function canvasGet(cfg, path, query, fetchImpl) {
  const out = [];
  let url = new URL(path, `${cfg.canvasBaseUrl}/`);
  for (const [key, value] of Object.entries(query || {})) {
    if (value == null) continue;
    url.searchParams.set(key, String(value));
  }

  for (let page = 0; page < 10; page += 1) {
    const response = await fetchImpl(url, {
      headers: {
        Authorization: `Bearer ${cfg.canvasToken}`,
        Accept: "application/json",
      },
    });
    if (!response.ok) {
      const body = await response.text().catch(() => "");
      throw new Error(`Canvas ${response.status} on ${url.pathname}${body ? `: ${body.slice(0, 160)}` : ""}`);
    }
    const data = await response.json();
    if (Array.isArray(data)) out.push(...data);
    const next = nextLink(response.headers.get("link") || response.headers.get("Link"));
    if (!next) break;
    url = new URL(next);
  }
  return out;
}

function nextLink(header) {
  if (!header) return null;
  for (const part of header.split(",")) {
    const match = part.trim().match(/^<([^>]+)>;\s*rel="next"$/i);
    if (match) return match[1];
  }
  return null;
}
