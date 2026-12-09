import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { mediaStreamUrl, twimlKey } from "../src/config.js";
import { createTranscript } from "../src/transcript.js";
import { checkApply, shouldFire } from "../src/guard.js";
import { assignmentsToOpenWork, listCanvasDeadlines, shortCourse } from "../src/canvas.js";
import { formatOpenWork, pendingOpenWork } from "../src/open-work.js";
import { syncCanvasToTasks, tasksToOpenWork } from "../src/tasks.js";
import { interpretTwilio, interpretXai } from "../src/relay.js";
import { findFreeSlot } from "../src/slots.js";
import { createTools } from "../src/tools.js";
import { mediaStreamTwiml } from "../src/twiml.js";
import { formatRange, resolveDay, zonedDateTime } from "../src/time.js";
import { buildInstructions, buildOnboarding } from "../src/prompt.js";
import { parseLooseClock, rhythmWindows } from "../src/rhythm.js";
import { applyMemory, emptyProfile, formatProfile, loadProfile, profileThin, saveProfile } from "../src/profile.js";

const zone = "America/New_York";
const now = new Date("2026-12-02T15:00:00.000Z");

test("wall time in New York is five hours behind UTC in December", () => {
  const morning = zonedDateTime("2026-12-03", "09:00", zone);
  assert.equal(morning.toISOString(), "2026-12-03T14:00:00.000Z");
});

test("ranges are spoken in 12-hour time, never military", () => {
  const sixPm = formatRange(
    zonedDateTime("2026-12-03", "18:00", zone),
    zonedDateTime("2026-12-03", "19:30", zone),
    zone,
  );
  assert.equal(sixPm, "Thursday 6 PM to 7:30 PM");
  assert.doesNotMatch(sixPm, /18|1800|eighteen/);

  const morning = formatRange(
    zonedDateTime("2026-12-03", "08:00", zone),
    zonedDateTime("2026-12-03", "10:00", zone),
    zone,
  );
  assert.equal(morning, "Thursday 8 AM to 10 AM");
});

test("a weekday name resolves inside the coming week", () => {
  assert.equal(resolveDay("thursday", now, zone), "2026-12-03");
  assert.equal(resolveDay("wednesday", now, zone), "2026-12-02");
});

test("a busy hour moves the proposal to the next free hour", () => {
  const slot = findFreeSlot({
    events: [
      {
        start: zonedDateTime("2026-12-03", "09:00", zone),
        end: zonedDateTime("2026-12-03", "10:00", zone),
      },
    ],
    rangeStart: zonedDateTime("2026-12-03", "08:00", zone),
    rangeEnd: zonedDateTime("2026-12-03", "12:00", zone),
    durationMs: 60 * 60 * 1000,
    preferredStart: zonedDateTime("2026-12-03", "09:00", zone),
    preferredEnd: zonedDateTime("2026-12-03", "10:00", zone),
  });
  assert.equal(slot.moved, true);
  assert.equal(slot.start.toISOString(), zonedDateTime("2026-12-03", "10:00", zone).toISOString());
});

test("an open requested slot is kept", () => {
  const start = zonedDateTime("2026-12-03", "11:00", zone);
  const end = zonedDateTime("2026-12-03", "12:00", zone);
  const slot = findFreeSlot({
    events: [],
    rangeStart: zonedDateTime("2026-12-03", "08:00", zone),
    rangeEnd: zonedDateTime("2026-12-03", "12:00", zone),
    durationMs: 60 * 60 * 1000,
    preferredStart: start,
    preferredEnd: end,
  });
  assert.equal(slot.moved, false);
  assert.equal(slot.start.toISOString(), start.toISOString());
});

test("apply refuses a write that was not agreed or not proposed", () => {
  assert.equal(checkApply(null, { action: "add", agreed: true }).ok, false);
  assert.equal(
    checkApply(
      { action: "add", start: "a", end: "b", event_id: null },
      { action: "add", agreed: false, start: "a", end: "b" },
    ).ok,
    false,
  );
  assert.equal(
    checkApply(
      { action: "add", start: "a", end: "b", event_id: null },
      { action: "add", agreed: true, start: "a", end: "b" },
    ).ok,
    true,
  );
  assert.equal(checkApply(null, { action: "delete", agreed: true, title: "Studio" }).ok, true);
  assert.equal(checkApply(null, { action: "delete", agreed: true }).ok, false);
});

test("the schedule fires once per local day", () => {
  assert.equal(shouldFire("09:00", "09:00", "", "2026-12-03"), true);
  assert.equal(shouldFire("09:00", "09:00", "2026-12-03", "2026-12-03"), false);
  assert.equal(shouldFire("09:01", "09:00", "", "2026-12-03"), false);
});

test("audio is forwarded only after the session is ready, and barge-in clears Twilio", () => {
  const ctx = { streamSid: undefined, sessionReady: false, handled: new Set() };
  interpretTwilio({ event: "start", start: { streamSid: "MZ1" } }, ctx);
  const early = interpretTwilio({ event: "media", media: { track: "inbound", payload: "abc" } }, ctx);
  assert.equal(early.toXai.length, 0);

  const ready = interpretXai({ type: "session.updated" }, ctx);
  assert.deepEqual(ready.toXai, [{ type: "response.create" }]);
  const again = interpretXai({ type: "session.updated" }, ctx);
  assert.equal(again.toXai.length, 0);

  const audio = interpretTwilio({ event: "media", media: { track: "inbound", payload: "abc" } }, ctx);
  assert.equal(audio.toXai[0].audio, "abc");

  const spoken = interpretXai({ type: "response.output_audio.delta", delta: "xyz" }, ctx);
  assert.equal(spoken.toTwilio[0].media.payload, "xyz");
  const barge = interpretXai({ type: "input_audio_buffer.speech_started" }, ctx);
  assert.equal(barge.toTwilio[0].event, "clear");
});

test("streamSid is captured from the top level even if the start event was missed", () => {
  const ctx = { streamSid: undefined, sessionReady: true, handled: new Set() };
  // No start event (it was dropped); the first media frame still carries streamSid.
  interpretTwilio({ event: "media", streamSid: "MZ9", media: { track: "inbound", payload: "abc" } }, ctx);
  assert.equal(ctx.streamSid, "MZ9");
  // And outbound audio now addresses that stream.
  const spoken = interpretXai({ type: "response.output_audio.delta", delta: "xyz" }, ctx);
  assert.equal(spoken.toTwilio[0]?.streamSid, "MZ9");
});

test("open Google Tasks map to backlog items and completed ones are dropped", () => {
  const items = [
    { title: "Write essay", status: "needsAction", due: "2026-12-04T00:00:00.000Z", notes: "two pages" },
    { title: "Old thing", status: "completed" },
    { title: "  Email the prof  ", status: "needsAction" },
    { title: "", status: "needsAction" },
  ];
  const work = tasksToOpenWork(items);
  assert.deepEqual(
    work.map((w) => w.title),
    ["Write essay", "Email the prof"],
  );
  assert.match(work[0].due, /2026-12-04/);
  assert.equal(work[0].notes, "two pages");
  assert.equal(work[1].due, null);
});

test("the backlog drops items already scheduled on the calendar", () => {
  const openWork = [{ title: "Problem set", due: "Friday" }, { title: "Read the paper" }];
  const events = [{ title: "Problem set", start: now, end: now }];
  const pending = pendingOpenWork(openWork, events);
  assert.deepEqual(
    pending.map((i) => i.title),
    ["Read the paper"],
  );
  // Nothing scheduled yet -> the whole backlog stands.
  assert.equal(pendingOpenWork(openWork, []).length, 2);
});

test("Canvas assignments become open work, skipping submitted ones", () => {
  const work = assignmentsToOpenWork(
    [
      { id: 1, name: "Problem set 3", due_at: "2026-12-05T23:59:00Z", points_possible: 20, submission: { workflow_state: "unsubmitted" } },
      { id: 2, name: "Already in", due_at: "2026-12-04T23:59:00Z", submission: { workflow_state: "submitted", submitted_at: "2026-12-01T12:00:00Z" } },
      { id: 3, name: "", due_at: "2026-12-06T23:59:00Z" },
    ],
    "GenAI",
    "UTC",
    new Date("2026-12-03T12:00:00Z"),
  );
  assert.equal(work.length, 1);
  assert.equal(work[0].title, "GenAI: Problem set 3");
  assert.equal(work[0].source, "canvas");
  assert.match(work[0].notes, /20 pts/);
  assert.match(work[0].due, /2026/);
});

test("Canvas due times render in the given local timezone, not UTC", () => {
  // 2026-12-05T23:59Z is 6:59 PM EST the same day in America/New_York.
  const [work] = assignmentsToOpenWork(
    [{ id: 1, name: "Problem set", due_at: "2026-12-05T23:59:00Z", submission: { workflow_state: "unsubmitted" } }],
    "GenAI",
    "America/New_York",
    new Date("2026-12-03T12:00:00Z"),
  );
  assert.match(work.due, /EST/);
  assert.match(work.due, /6:59\s*PM/);
});

test("Canvas deadlines are fetched from active courses for upcoming and overdue buckets", async () => {
  const calls = [];
  const fetchImpl = async (url) => {
    const href = String(url);
    calls.push(href);
    if (href.includes("/api/v1/courses?") || href.endsWith("/api/v1/courses")) {
      return jsonResponse([{ id: 9, name: "GenAI" }]);
    }
    if (href.includes("/assignments") && href.includes("bucket=upcoming")) {
      return jsonResponse([
        { id: 1, name: "Problem set", due_at: "2026-12-05T23:59:00Z", submission: { workflow_state: "unsubmitted" } },
      ]);
    }
    if (href.includes("/assignments") && href.includes("bucket=overdue")) {
      return jsonResponse([
        { id: 1, name: "Problem set", due_at: "2026-12-05T23:59:00Z", submission: { workflow_state: "unsubmitted" } },
        { id: 2, name: "Quiz 1", due_at: "2026-11-30T23:59:00Z", submission: { workflow_state: "unsubmitted" } },
      ]);
    }
    throw new Error(`unexpected fetch ${href}`);
  };
  const items = await listCanvasDeadlines(
    { canvasBaseUrl: "https://school.instructure.com", canvasToken: "tok" },
    fetchImpl,
    new Date("2026-12-03T12:00:00Z"),
  );
  assert.deepEqual(
    items.map((i) => i.title),
    ["GenAI: Problem set", "GenAI: Quiz 1"],
  );
  assert.ok(calls.some((c) => c.includes("bucket=upcoming")));
  assert.ok(calls.some((c) => c.includes("bucket=overdue")));
});

test("syncing Canvas creates a dated task for each new deadline and skips ones already synced", async () => {
  const inserted = [];
  const tasksApi = {
    tasks: {
      list: async () => ({ data: { items: [{ id: "t1", notes: "old note\n[canvas#1]" }] } }),
      insert: async ({ tasklist, requestBody }) => {
        inserted.push({ tasklist, requestBody });
        return { data: {} };
      },
    },
  };
  const listDeadlines = async () => [
    { title: "GenAI: Quiz 1", due: "Friday, Dec 5, 2026, 6:59 PM EST", dueAt: "2026-12-05T23:59:00Z", notes: "GenAI. 20 pts", canvasId: 1, source: "canvas" },
    { title: "GenAI: Problem set", due: "Wednesday, Dec 9, 2026, 9:30 AM EST", dueAt: "2026-12-09T14:30:00Z", notes: "GenAI. 35 pts", canvasId: 2, source: "canvas" },
  ];

  const result = await syncCanvasToTasks(
    { canvasBaseUrl: "https://school.instructure.com", canvasToken: "tok", timeZone: "America/New_York" },
    { tasksApi, listDeadlines },
  );

  assert.deepEqual(result, { added: 1, skipped: 1, completed: 0, canvas: 2 });
  assert.equal(inserted.length, 1);
  assert.equal(inserted[0].tasklist, "@default");
  assert.equal(inserted[0].requestBody.title, "GenAI: Problem set");
  // The deadline date is on the task, pinned to the local calendar day.
  assert.equal(inserted[0].requestBody.due, "2026-12-09T00:00:00.000Z");
  assert.match(inserted[0].requestBody.notes, /\[canvas#2\]/);
  assert.match(inserted[0].requestBody.notes, /Due Wednesday, Dec 9/);
});

test("syncing Canvas pins a late-night deadline to its local day, not the next UTC day", async () => {
  const inserted = [];
  const tasksApi = {
    tasks: {
      list: async () => ({ data: { items: [] } }),
      insert: async ({ requestBody }) => {
        inserted.push(requestBody);
        return { data: {} };
      },
    },
  };
  // 2026-12-02T23:59 EST is 2026-12-03T04:59Z — the task must still read Dec 2.
  const listDeadlines = async () => [
    { title: "HW 4", dueAt: "2026-12-03T04:59:00Z", notes: "x", canvasId: 7 },
  ];
  await syncCanvasToTasks(
    { canvasBaseUrl: "https://s.instructure.com", canvasToken: "t", timeZone: "America/New_York" },
    { tasksApi, listDeadlines },
  );
  assert.equal(inserted[0].due, "2026-12-02T00:00:00.000Z");
});

test("syncing Canvas does nothing when Canvas is not configured", async () => {
  const result = await syncCanvasToTasks({ canvasBaseUrl: "", canvasToken: "" }, { tasksApi: null });
  assert.deepEqual(result, { added: 0, skipped: 0, completed: 0, canvas: 0 });
});

test("Canvas drops long-overdue leftovers but keeps recently due work", () => {
  const now = new Date("2026-12-03T12:00:00Z");
  const work = assignmentsToOpenWork(
    [
      { id: 1, name: "Stale quiz", due_at: "2026-10-01T23:59:00Z", submission: { workflow_state: "unsubmitted" } },
      { id: 2, name: "Too old quiz", due_at: "2026-11-25T23:59:00Z", submission: { workflow_state: "unsubmitted" } },
      { id: 3, name: "Recent quiz", due_at: "2026-11-30T23:59:00Z", submission: { workflow_state: "unsubmitted" } },
      { id: 4, name: "Future quiz", due_at: "2026-12-10T23:59:00Z", submission: { workflow_state: "unsubmitted" } },
    ],
    "GenAI",
    "UTC",
    now,
  );
  // 7-day window: Nov 25 (8 days) is dropped, Nov 30 (3 days) is kept.
  assert.deepEqual(
    work.map((i) => i.title),
    ["GenAI: Recent quiz", "GenAI: Future quiz"],
  );
});

test("the open-work list flags past-due items and lists them first", () => {
  const text = formatOpenWork(
    [
      { title: "Essay", due: "Friday 2026-12-05", notes: null },
      { title: "Homework 4", due: "Wednesday 2026-12-02", notes: "35 pts" },
    ],
    "2026-12-03",
  );
  const lines = text.split("\n");
  assert.match(lines[0], /Homework 4/);
  assert.match(lines[0], /OVERDUE/);
  assert.match(lines[1], /Essay/);
  assert.doesNotMatch(lines[1], /OVERDUE/);
});

test("shortCourse trims course codes, instructors, and term tags for speaking", () => {
  assert.equal(shortCourse("Applied Regression Analysis (Paul Glasserman) FA2026"), "Applied Regression Analysis");
  assert.equal(shortCourse("IEORE4004_AllStudents - Opt Models and Methods"), "Opt Models and Methods");
  assert.equal(shortCourse("IEORE4523_001_2025_3 - Data Analytics and Machine Learning"), "Data Analytics and Machine Learning");
  assert.equal(
    shortCourse("MS Business Experiments: Analytics for Causal Insight (Laura Boudreau) FA2026"),
    "MS Business Experiments: Analytics for Causal Insight",
  );
});

function jsonResponse(body, link = null) {
  return {
    ok: true,
    headers: {
      get(name) {
        if (String(name).toLowerCase() === "link") return link;
        return null;
      },
    },
    async json() {
      return body;
    },
    async text() {
      return JSON.stringify(body);
    },
  };
}

test("a function call is handed to the server once", () => {
  const ctx = { streamSid: "MZ1", sessionReady: true, handled: new Set() };
  const first = interpretXai(
    {
      type: "response.function_call_arguments.done",
      name: "apply_change",
      call_id: "call_1",
      arguments: "{}",
    },
    ctx,
  );
  const second = interpretXai(
    { type: "response.output_item.done", item: { type: "function_call", name: "apply_change", call_id: "call_1", arguments: "{}" } },
    ctx,
  );
  assert.equal(first.tool.name, "apply_change");
  assert.equal(second.tool, null);
});

test("propose writes nothing, and apply writes only the agreed slot", async () => {
  const events = [
    {
      id: "evt_studio",
      title: "Studio",
      start: zonedDateTime("2026-12-03", "09:00", zone),
      end: zonedDateTime("2026-12-03", "10:00", zone),
      allDay: false,
    },
  ];
  const writes = [];
  const tools = createTools({
    listEvents: async () => events,
    createEvent: async (change) => {
      writes.push(change);
      return { id: "evt_new", title: change.title, start: new Date(change.start), end: new Date(change.end), allDay: false };
    },
    updateEvent: async () => {
      throw new Error("update should not run");
    },
    deleteEvent: async (id) => writes.push({ deleted: id }),
    listOpenWork: async () => [],
    timeZone: zone,
    now: () => now,
  });
  const state = { proposals: [] };
  const proposed = await tools.execute(
    "propose_change",
    { action: "add", title: "Problem set", day: "thursday", window: "morning", duration_minutes: 60 },
    state,
  );
  assert.equal(proposed.writes, false);
  assert.equal(writes.length, 0);
  assert.match(proposed.say, /Thursday 8 AM to 9 AM/);

  const refused = await tools.execute(
    "apply_change",
    { action: "add", agreed: true, start: proposed.start, end: "nope" },
    state,
  );
  assert.match(refused.error, /not the slot/);
  assert.equal(writes.length, 0);

  const written = await tools.execute(
    "apply_change",
    { action: "add", agreed: true, start: proposed.start, end: proposed.end },
    state,
  );
  assert.equal(written.wrote, true);
  assert.equal(writes[0].title, "Problem set");

  const deleted = await tools.execute(
    "apply_change",
    { action: "delete", agreed: true, event_id: "evt_studio" },
    state,
  );
  assert.equal(deleted.wrote, true);
  assert.deepEqual(writes[1], { deleted: "evt_studio" });
});

test("the transcript records both sides, tool calls, and each write, and saves to a file", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pickup-calls-"));
  try {
    const t = createTranscript("CA_test", dir);
    t.pickupSaid("Where do you want to start?");
    t.userSaid("Put the problem set Thursday morning.");
    t.toolCall("propose_change", { action: "add", title: "Problem set" });
    t.toolResult("propose_change", { writes: false, say: "Thursday 8:00 to 9:00" });
    t.toolCall("apply_change", { action: "add", agreed: true });
    t.toolResult("apply_change", {
      wrote: true,
      action: "add",
      title: "Problem set",
      event_id: "evt_new",
      say: "Thursday 8:00 to 9:00 is on the calendar.",
    });
    t.note("barge-in");

    const file = t.save();
    const saved = JSON.parse(fs.readFileSync(file, "utf8"));
    assert.deepEqual(
      saved.entries.map((e) => e.kind),
      ["pickup", "user", "tool_call", "tool_result", "tool_call", "tool_result", "mutation", "note"],
    );
    const mutation = saved.entries.find((e) => e.kind === "mutation");
    assert.equal(mutation.title, "Problem set");
    assert.equal(mutation.say, "Thursday 8:00 to 9:00 is on the calendar.");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("several proposals can be applied in one batch, and a re-apply is refused", async () => {
  const writes = [];
  const tools = createTools({
    listEvents: async () => [],
    createEvent: async (change) => {
      writes.push(change.title);
      return { id: `e${writes.length}`, title: change.title, start: new Date(change.start), end: new Date(change.end), allDay: false };
    },
    updateEvent: async () => {
      throw new Error("update should not run");
    },
    deleteEvent: async () => {},
    listOpenWork: async () => [],
    timeZone: zone,
    now: () => now,
  });
  const state = { proposals: [] };
  const a = await tools.execute("propose_change", { action: "add", title: "A", day: "thursday", window: "morning", duration_minutes: 60 }, state);
  const b = await tools.execute("propose_change", { action: "add", title: "B", day: "friday", window: "morning", duration_minutes: 60 }, state);

  // Apply the first proposal even though B was proposed last — the old single-slot
  // guard would have refused this.
  const wroteA = await tools.execute("apply_change", { action: "add", agreed: true, start: a.start, end: a.end }, state);
  const wroteB = await tools.execute("apply_change", { action: "add", agreed: true, start: b.start, end: b.end }, state);
  assert.equal(wroteA.wrote, true);
  assert.equal(wroteB.wrote, true);
  assert.deepEqual(writes, ["A", "B"]);

  // Re-applying an already-written proposal is refused, so a retry does not duplicate.
  const again = await tools.execute("apply_change", { action: "add", agreed: true, start: a.start, end: a.end }, state);
  assert.ok(again.error);
  assert.equal(writes.length, 2);
});

test("the twiml key is stable per auth token, differs across tokens, and hides the token", () => {
  const a = twimlKey({ twilio: { token: "tokenA" } });
  const b = twimlKey({ twilio: { token: "tokenA" } });
  const c = twimlKey({ twilio: { token: "tokenB" } });
  assert.equal(a, b); // same token -> same key, so place-call and /twiml agree
  assert.notEqual(a, c); // different token -> different key
  assert.doesNotMatch(a, /tokenA/); // the raw token never appears in the key
  assert.equal(a.length, 32);
});

test("the media stream url is the public host over websockets", () => {
  const xml = mediaStreamTwiml(mediaStreamUrl({ publicUrl: "https://pickup.example" }));
  assert.match(xml, /wss:\/\/pickup\.example\/media/);
  assert.match(xml, /<Connect>/);
});

test("applyMemory sets flat attributes and appends list items, skipping duplicates", () => {
  let p = emptyProfile();
  p = applyMemory(p, { category: "identity", key: "name", value: "Afroditi" });
  p = applyMemory(p, { category: "rhythm", key: "wakeTime", value: "7 AM" });
  p = applyMemory(p, { category: "preference", key: "tone", value: "blunt" });
  p = applyMemory(p, { category: "goal", value: "finish the thesis" });
  p = applyMemory(p, { category: "fact", value: "has a dog named Rex" });
  // Same goal said again (different casing/spacing) is not stored twice.
  p = applyMemory(p, { category: "goal", value: "Finish the   thesis" });

  assert.equal(p.identity.name, "Afroditi");
  assert.equal(p.rhythm.wakeTime, "7 AM");
  assert.equal(p.preferences.tone, "blunt");
  assert.equal(p.goals.length, 1);
  assert.equal(p.goals[0].text, "finish the thesis");
  assert.equal(p.facts[0].text, "has a dog named Rex");
  // An empty value, or a flat category with no key, changes nothing.
  assert.deepEqual(applyMemory(p, { category: "identity", key: "name", value: "  " }).identity, p.identity);
  assert.deepEqual(applyMemory(p, { category: "rhythm", value: "no key" }).rhythm, p.rhythm);
});

test("a topic key makes a refined fact or goal replace the earlier one instead of duplicating", () => {
  let p = emptyProfile();
  // The onboarding bug: the work schedule corrected three times.
  p = applyMemory(p, { category: "fact", key: "work-schedule", value: "Mon/Tue 12-8, Saturday TBD" });
  p = applyMemory(p, { category: "fact", key: "work-schedule", value: "Mon/Tue 12-8, no Saturdays" });
  p = applyMemory(p, { category: "fact", key: "work-schedule", value: "Mon/Tue 12-8, Fri 9-1, no Saturdays" });
  assert.equal(p.facts.length, 1); // one topic -> one entry
  assert.equal(p.facts[0].text, "Mon/Tue 12-8, Fri 9-1, no Saturdays");
  assert.equal(p.facts[0].topic, "work-schedule");

  // A different topic is its own entry; a keyless fact still appends alongside.
  p = applyMemory(p, { category: "fact", key: "pets", value: "has a dog, Rex" });
  p = applyMemory(p, { category: "fact", value: "allergic to peanuts" });
  assert.equal(p.facts.length, 3);

  // Goals upsert by topic too.
  let g = applyMemory(emptyProfile(), { category: "goal", key: "thesis", value: "start the thesis" });
  g = applyMemory(g, { category: "goal", key: "thesis", value: "finish the thesis draft" });
  assert.equal(g.goals.length, 1);
  assert.equal(g.goals[0].text, "finish the thesis draft");
});

test("profileThin is true until we know who they are plus a rhythm or a goal", () => {
  assert.equal(profileThin(emptyProfile()), true);
  const nameOnly = applyMemory(emptyProfile(), { category: "identity", key: "name", value: "Afroditi" });
  assert.equal(profileThin(nameOnly), true); // a bare name isn't enough
  const withGoal = applyMemory(nameOnly, { category: "goal", value: "ship Pickup" });
  assert.equal(profileThin(withGoal), false);
  const withRhythm = applyMemory(nameOnly, { category: "rhythm", key: "wakeTime", value: "7 AM" });
  assert.equal(profileThin(withRhythm), false);
});

test("formatProfile renders known fields and says so when nothing is known", () => {
  assert.match(formatProfile(emptyProfile()), /haven't learned/i);
  let p = applyMemory(emptyProfile(), { category: "identity", key: "name", value: "Afroditi" });
  p = applyMemory(p, { category: "rhythm", key: "wakeTime", value: "7 AM" });
  p = applyMemory(p, { category: "rhythm", key: "fadesAfter", value: "9 PM" });
  p = applyMemory(p, { category: "goal", value: "finish the thesis" });
  const text = formatProfile(p);
  assert.match(text, /Name: Afroditi/);
  assert.match(text, /wakes around 7 AM/);
  assert.match(text, /fades after 9 PM/);
  assert.match(text, /Goals: finish the thesis/);
});

test("the profile round-trips to disk and normalizes a partial file", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pickup-profile-"));
  try {
    const cfg = { profilePath: path.join(dir, "profile.json") };
    assert.deepEqual(loadProfile(cfg), emptyProfile()); // missing file -> empty
    const p = applyMemory(emptyProfile(), { category: "identity", key: "name", value: "Afroditi" });
    saveProfile(cfg, p);
    const back = loadProfile(cfg);
    assert.equal(back.identity.name, "Afroditi");
    assert.ok(Array.isArray(back.goals) && Array.isArray(back.facts));
    // A hand-written partial file still loads into the full shape.
    fs.writeFileSync(cfg.profilePath, JSON.stringify({ identity: { name: "Partial" } }));
    const normalized = loadProfile(cfg);
    assert.equal(normalized.identity.name, "Partial");
    assert.deepEqual(normalized.goals, []);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("the remember tool saves through its dep and refuses an empty value", async () => {
  const saved = [];
  const tools = createTools({
    listEvents: async () => [],
    createEvent: async () => ({}),
    updateEvent: async () => ({}),
    deleteEvent: async () => {},
    listOpenWork: async () => [],
    saveMemory: async (memory) => {
      saved.push(memory);
      return { ok: true };
    },
    timeZone: zone,
  });
  const ok = await tools.execute("remember", { category: "rhythm", key: "wakeTime", value: "7 AM" }, {});
  assert.equal(ok.saved, true);
  assert.deepEqual(saved[0], { category: "rhythm", key: "wakeTime", value: "7 AM" });

  const empty = await tools.execute("remember", { category: "fact", value: "   " }, {});
  assert.ok(empty.error);
  assert.equal(saved.length, 1); // nothing saved for the empty value
});

test("buildInstructions folds the profile in and tells the agent to remember lasting facts", () => {
  let profile = applyMemory(emptyProfile(), { category: "identity", key: "name", value: "Afroditi" });
  profile = applyMemory(profile, { category: "rhythm", key: "wakeTime", value: "7 AM" });
  const text = buildInstructions({
    timeZone: zone,
    now,
    events: [],
    openWork: [],
    profile,
  });
  assert.match(text, /What you know about them:/);
  assert.match(text, /Name: Afroditi/);
  assert.match(text, /wakes around 7 AM/);
  assert.match(text, /call remember/i);
});

test("both prompts tell the agent not to recap everything at the end", () => {
  const weekly = buildInstructions({ timeZone: zone, now, events: [], openWork: [], profile: emptyProfile() });
  assert.match(weekly, /Don't recap at the end/);
  assert.match(weekly, /short, warm sign-off/i);

  const onboarding = buildOnboarding({ timeZone: zone, now, profile: emptyProfile() });
  assert.match(onboarding, /Don't recap what you learned|no summary of their answers/i);
});

test("buildOnboarding runs a get-to-know-you interview and does not schedule", () => {
  const text = buildOnboarding({ timeZone: zone, now, profile: emptyProfile() });
  // It covers the essentials the cold-start call is for.
  assert.match(text, /name/i);
  assert.match(text, /goal/i);
  assert.match(text, /wake/i);
  assert.match(text, /remember/i);
  // It is explicitly a meet-you call, not a scheduling one.
  assert.match(text, /first (real )?call/i);
  assert.match(text, /don't schedule|not .*schedul/i);
  // No weekly-sort sections leak in.
  assert.doesNotMatch(text, /Open work:/);
  assert.doesNotMatch(text, /Week:/);
});

test("onboarding routing: a thin profile gets the interview, a filled one gets the weekly sort", () => {
  // Mirrors index.js: profileThin() picks the prompt.
  const pick = (profile) =>
    profileThin(profile)
      ? buildOnboarding({ timeZone: zone, now, profile })
      : buildInstructions({ timeZone: zone, now, events: [], openWork: [], profile });

  assert.match(pick(emptyProfile()), /first (real )?call/i);

  let filled = applyMemory(emptyProfile(), { category: "identity", key: "name", value: "Afroditi" });
  filled = applyMemory(filled, { category: "goal", value: "ship Pickup" });
  const weekly = pick(filled);
  assert.match(weekly, /sort out their week/i);
  assert.doesNotMatch(weekly, /first real call/i);
});

test("rhythm windows read loose spoken times and fall back to the defaults", () => {
  assert.deepEqual(rhythmWindows({}), {
    morning: ["08:00", "12:00"],
    afternoon: ["12:00", "17:00"],
    evening: ["17:00", "21:00"],
    any: ["08:00", "21:00"],
    focus: null,
  });
  assert.deepEqual(rhythmWindows({ wakeTime: "no idea", fadesAfter: "depends" }).any, ["08:00", "21:00"]);

  const w = rhythmWindows({ wakeTime: "around 9:30", fadesAfter: "8pm", deepWork: "late mornings, 10 to noon" });
  assert.deepEqual(w.any, ["10:30", "20:00"]);
  assert.deepEqual(w.morning, ["10:30", "12:00"]);
  assert.deepEqual(w.evening, ["17:00", "20:00"]);
  assert.deepEqual(w.focus, ["10:30", "12:00"]);

  // Bare hours: wake reads as AM, bedtime as PM; bed caps the day an hour early.
  assert.deepEqual(rhythmWindows({ wakeTime: "6", bedtime: "10" }).any, ["07:00", "21:00"]);
  // A bedtime after midnight doesn't cut the evening short.
  assert.deepEqual(rhythmWindows({ bedtime: "1am" }).any, ["08:00", "21:00"]);
  assert.deepEqual(rhythmWindows({ bedtime: "midnight" }).any, ["08:00", "21:00"]);
  assert.deepEqual(rhythmWindows({ deepWork: "2-5pm" }).focus, ["14:00", "17:00"]);
  assert.deepEqual(rhythmWindows({ deepWork: "mornings" }).focus, ["08:00", "12:00"]);
  assert.equal(parseLooseClock("7:15 a.m."), "07:15");
  assert.equal(parseLooseClock("noon"), "12:00");
  // A late riser has no morning at all.
  assert.equal(rhythmWindows({ wakeTime: "noon" }).morning, null);
});

test("propose searches inside the person's rhythm, and the defaults without one", async () => {
  const toolsWith = (getRhythm) =>
    createTools({
      listEvents: async () => [],
      createEvent: async () => {},
      updateEvent: async () => {},
      deleteEvent: async () => {},
      listOpenWork: async () => [],
      getRhythm,
      timeZone: zone,
      now: () => now,
    });
  const ask = (tools, args) =>
    tools.execute("propose_change", { action: "add", title: "Essay", day: "thursday", duration_minutes: 60, ...args }, { proposals: [] });

  // No profile: unchanged 8 AM start.
  assert.match((await ask(toolsWith(undefined), {})).say, /Thursday 8 AM to 9 AM/);
  // Unreadable profile: still the defaults, not an error.
  const broken = toolsWith(() => {
    throw new Error("bad json");
  });
  assert.match((await ask(broken, {})).say, /Thursday 8 AM to 9 AM/);

  const lateRiser = toolsWith(() => ({ wakeTime: "10am", fadesAfter: "7pm", deepWork: "2 to 5pm" }));
  assert.match((await ask(lateRiser, {})).say, /Thursday 11 AM to 12 PM/);
  assert.match((await ask(lateRiser, { window: "focus" })).say, /Thursday 2 PM to 3 PM/);
  // Evening ends when they fade, not at 9 PM.
  const tooLate = await ask(lateRiser, { window: "evening", duration_minutes: 180 });
  assert.match(tooLate.error, /No free time evening/);

  // Focus with no known best-work hours: anywhere in their day.
  const noFocus = toolsWith(() => ({ wakeTime: "6:30" }));
  assert.match((await ask(noFocus, { window: "focus" })).say, /Thursday 7:30 AM to 8:30 AM/);
});

function slotTools(events) {
  return createTools({
    listEvents: async () => events,
    createEvent: async () => ({}),
    updateEvent: async () => ({}),
    deleteEvent: async () => {},
    listOpenWork: async () => [],
    timeZone: zone,
    now: () => now,
  });
}

test("moving an event keeps its length unless a new duration is given", async () => {
  const events = [
    {
      id: "evt_study",
      title: "Study block",
      start: zonedDateTime("2026-12-03", "09:00", zone),
      end: zonedDateTime("2026-12-03", "12:00", zone),
      allDay: false,
    },
  ];
  const tools = slotTools(events);
  const moved = await tools.execute(
    "propose_change",
    { action: "move", title: "Study block", event_id: "evt_study", day: "friday", window: "afternoon" },
    { proposals: [] },
  );
  assert.equal(moved.say, "Friday 12 PM to 3 PM");

  const shorter = await tools.execute(
    "propose_change",
    { action: "move", title: "Study block", event_id: "evt_study", day: "friday", window: "afternoon", duration_minutes: 90 },
    { proposals: [] },
  );
  assert.equal(shorter.say, "Friday 12 PM to 1:30 PM");

  const missing = await tools.execute(
    "propose_change",
    { action: "move", title: "Ghost", event_id: "nope", day: "friday" },
    { proposals: [] },
  );
  assert.match(missing.error, /Name the event/);
});

test("all-day and free events don't block a slot, but timed busy events still do", async () => {
  const events = [
    {
      id: "evt_bday",
      title: "Birthday",
      start: zonedDateTime("2026-12-04", "00:00", zone),
      end: zonedDateTime("2026-12-05", "00:00", zone),
      allDay: true,
    },
    {
      id: "evt_free",
      title: "Office hours (optional)",
      start: zonedDateTime("2026-12-04", "08:00", zone),
      end: zonedDateTime("2026-12-04", "09:00", zone),
      allDay: false,
      transparent: true,
    },
    {
      id: "evt_class",
      title: "Class",
      start: zonedDateTime("2026-12-04", "09:00", zone),
      end: zonedDateTime("2026-12-04", "10:00", zone),
      allDay: false,
    },
  ];
  const tools = slotTools(events);
  const first = await tools.execute(
    "propose_change",
    { action: "add", title: "Gym", day: "friday", window: "morning", duration_minutes: 60 },
    { proposals: [] },
  );
  assert.equal(first.say, "Friday 8 AM to 9 AM");

  const longer = await tools.execute(
    "propose_change",
    { action: "add", title: "Problem set", day: "friday", window: "morning", duration_minutes: 120 },
    { proposals: [] },
  );
  assert.equal(longer.say, "Friday 10 AM to 12 PM");
});

test("a short event title doesn't hide a task that merely contains it", () => {
  const openWork = [
    { title: "Read for class" },
    { title: "ML: Homework 3" },
    { title: "Gym" },
    { title: "Homework 1" },
  ];
  const events = [
    { title: "Class" },
    { title: "ML" },
    { title: "ML: Homework 3 (work block)" },
    { title: "Gymnastics" },
    { title: "Homework 10" },
  ];
  assert.deepEqual(
    pendingOpenWork(openWork, events).map((i) => i.title),
    ["Read for class", "Gym", "Homework 1"],
  );
});

test("syncing Canvas closes open tasks whose assignment was submitted", async () => {
  const patched = [];
  const tasksApi = {
    tasks: {
      list: async () => ({
        data: {
          items: [
            { id: "t1", notes: "[canvas#1]", status: "needsAction" },
            { id: "t2", notes: "[canvas#2]", status: "needsAction" },
            { id: "t3", notes: "[canvas#3]", status: "completed" },
            { id: "t4", notes: "my own task", status: "needsAction" },
          ],
        },
      }),
      insert: async () => ({ data: {} }),
      patch: async (req) => {
        patched.push(req);
        return { data: {} };
      },
    },
  };
  // Only #1 is still open in Canvas; #2 was submitted.
  const listDeadlines = async () => [{ title: "Quiz", dueAt: "2026-12-05T23:59:00Z", canvasId: 1 }];
  const result = await syncCanvasToTasks(
    { canvasBaseUrl: "https://s.instructure.com", canvasToken: "t", timeZone: zone },
    { tasksApi, listDeadlines },
  );
  assert.equal(result.completed, 1);
  assert.deepEqual(patched, [{ tasklist: "@default", task: "t2", requestBody: { status: "completed" } }]);
});

test("syncing Canvas reads every page of tasks, so an old marker isn't duplicated", async () => {
  const inserted = [];
  const pages = {
    "": { items: [{ id: "t1", notes: "[canvas#1]", status: "completed" }], nextPageToken: "p2" },
    p2: { items: [{ id: "t2", notes: "[canvas#2]", status: "needsAction" }] },
  };
  const tasksApi = {
    tasks: {
      list: async ({ pageToken }) => ({ data: pages[pageToken || ""] }),
      insert: async ({ requestBody }) => {
        inserted.push(requestBody);
        return { data: {} };
      },
      patch: async () => ({ data: {} }),
    },
  };
  const listDeadlines = async () => [{ title: "HW", dueAt: "2026-12-05T23:59:00Z", canvasId: 2 }];
  const result = await syncCanvasToTasks(
    { canvasBaseUrl: "https://s.instructure.com", canvasToken: "t", timeZone: zone },
    { tasksApi, listDeadlines },
  );
  assert.equal(inserted.length, 0);
  assert.equal(result.skipped, 1);
});

test("syncing Canvas changes no tasks when Canvas can't be read", async () => {
  const tasksApi = {
    tasks: {
      list: async () => ({ data: { items: [{ id: "t1", notes: "[canvas#1]", status: "needsAction" }] } }),
      insert: async () => assert.fail("no insert"),
      patch: async () => assert.fail("no patch"),
    },
  };
  await assert.rejects(
    syncCanvasToTasks(
      { canvasBaseUrl: "https://s.instructure.com", canvasToken: "t", timeZone: zone },
      { tasksApi, listDeadlines: async () => { throw new Error("Canvas 401"); } },
    ),
    /Canvas 401/,
  );
});
