// School deadlines from Canvas LMS. Auth is a personal access token plus the
// school host. Assignments still open (upcoming or overdue, not submitted)
// become the same { title, due, notes } shape Google Tasks already uses.

export function canvasConfigured(cfg) {
  return Boolean(cfg.canvasBaseUrl && cfg.canvasToken);
}

export function assignmentsToOpenWork(assignments, courseName, timeZone = "UTC") {
  return (assignments || [])
    .filter((item) => item && item.name && keepAssignment(item))
    .map((item) => ({
      title: courseName ? `${courseName}: ${String(item.name).trim()}` : String(item.name).trim(),
      due: item.due_at ? formatDueAt(item.due_at, timeZone) : null,
      notes: buildNotes(item, courseName),
      source: "canvas",
    }));
}

export async function listCanvasDeadlines(cfg, fetchImpl = fetch) {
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
        out.push(...assignmentsToOpenWork([assignment], courseName, cfg.timeZone));
      }
    }
  }
  return out;
}

function keepAssignment(item) {
  if (item.locked_for_user && !item.due_at) return false;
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
