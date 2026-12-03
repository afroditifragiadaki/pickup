// A durable record of who the person is, so Pickup starts each call already
// knowing them instead of re-asking. It is filled in two ways: the agent calls
// the `remember` tool when it hears something lasting, and (later) a post-call
// reflection pass. Stored locally at data/profile.json — personal, gitignored,
// never committed.
//
// Shape:
//   identity    flat map  (name, role, pronouns, ...)
//   rhythm      flat map  (wakeTime, bedtime, deepWork, fadesAfter, ...)
//   preferences flat map  (tone, scheduling, avoid, ...)
//   goals       list of   { text, learnedAt, source }
//   facts       list of   { text, learnedAt, source }
//   observations list of  { text, confidence, ... }   (reflection fills this)

import fs from "node:fs";
import path from "node:path";

export function emptyProfile() {
  return { identity: {}, rhythm: {}, preferences: {}, goals: [], facts: [], observations: [] };
}

function profilePath(cfg) {
  return cfg?.profilePath || "data/profile.json";
}

export function loadProfile(cfg) {
  try {
    const parsed = JSON.parse(fs.readFileSync(profilePath(cfg), "utf8"));
    return normalize(parsed);
  } catch (error) {
    if (error.code === "ENOENT") return emptyProfile();
    throw error;
  }
}

export function saveProfile(cfg, profile) {
  const file = profilePath(cfg);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const body = JSON.stringify({ ...normalize(profile), updatedAt: new Date().toISOString() }, null, 2);
  // Write-then-rename so a crash mid-write can't leave a half-written profile.
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, body);
  fs.renameSync(tmp, file);
  return file;
}

// Fold whatever is on disk into the known shape so callers never hit a missing
// bucket, whatever an older or hand-edited file looks like.
function normalize(raw) {
  const base = emptyProfile();
  if (!raw || typeof raw !== "object") return base;
  return {
    identity: { ...base.identity, ...(raw.identity || {}) },
    rhythm: { ...base.rhythm, ...(raw.rhythm || {}) },
    preferences: { ...base.preferences, ...(raw.preferences || {}) },
    goals: Array.isArray(raw.goals) ? raw.goals.slice() : [],
    facts: Array.isArray(raw.facts) ? raw.facts.slice() : [],
    observations: Array.isArray(raw.observations) ? raw.observations.slice() : [],
    ...(raw.updatedAt ? { updatedAt: raw.updatedAt } : {}),
  };
}

// Apply one thing the agent chose to remember, returning a new profile. Flat
// buckets (identity/rhythm/preference) set a keyed attribute. goal/fact append
// to a list; a topic key makes a later memory *replace* the earlier one on that
// topic (e.g. correcting a work schedule mid-call) instead of piling up near-
// duplicates, and with no key it still skips an exact repeat.
export function applyMemory(profile, memory = {}) {
  const next = normalize(profile);
  const value = String(memory.value ?? "").trim();
  if (!value) return next;
  const at = (memory.now instanceof Date ? memory.now : new Date()).toISOString();
  const source = memory.source || null;
  const topic = String(memory.key || "").trim();

  switch (memory.category) {
    case "identity":
    case "rhythm":
    case "preference": {
      const bucket = memory.category === "preference" ? "preferences" : memory.category;
      if (!topic) return next;
      next[bucket] = { ...next[bucket], [topic]: value };
      return next;
    }
    case "goal":
      next.goals = upsert(next.goals, { text: value, learnedAt: at, source, topic });
      return next;
    case "fact":
      next.facts = upsert(next.facts, { text: value, learnedAt: at, source, topic });
      return next;
    default:
      return next;
  }
}

// Add an entry to a goal/fact list. With a topic, replace any existing entry on
// that same topic (an update, not a duplicate); with no topic, skip only an
// exact text repeat. The topic is stored so a later update can find it again.
function upsert(list, { text, learnedAt, source, topic }) {
  const entry = { text, learnedAt, source, ...(topic ? { topic } : {}) };
  if (topic) {
    const without = (list || []).filter((item) => item.topic !== topic);
    return [...without, entry];
  }
  const key = norm(text);
  if (!key) return list;
  if ((list || []).some((item) => norm(item.text) === key)) return list;
  return [...list, entry];
}

function norm(text) {
  return String(text || "").toLowerCase().replace(/\s+/g, " ").trim();
}

// Too little known to personalize a real call — this is what flips the next
// call into the get-to-know-you interview. We need to know who they are plus at
// least one of their rhythm or their goals; a bare name isn't enough.
export function profileThin(profile) {
  const p = normalize(profile);
  const hasName = Boolean(p.identity.name);
  const hasRhythm = Boolean(p.rhythm.wakeTime || p.rhythm.bedtime || p.rhythm.deepWork || p.rhythm.fadesAfter);
  const hasGoals = p.goals.length > 0;
  return !(hasName && (hasRhythm || hasGoals));
}

// Render the profile for the prompt: short labeled lines, nothing empty. The
// agent reads this as "what you already know," so it stops re-asking.
export function formatProfile(profile) {
  const p = normalize(profile);
  const lines = [];
  if (p.identity.name) lines.push(`Name: ${p.identity.name}`);
  const about = [p.identity.role, p.identity.pronouns].filter(Boolean).join(", ");
  if (about) lines.push(`About: ${about}`);

  const rhythm = [];
  if (p.rhythm.wakeTime) rhythm.push(`wakes around ${p.rhythm.wakeTime}`);
  if (p.rhythm.bedtime) rhythm.push(`sleeps around ${p.rhythm.bedtime}`);
  if (p.rhythm.deepWork) rhythm.push(`best work ${p.rhythm.deepWork}`);
  if (p.rhythm.fadesAfter) rhythm.push(`fades after ${p.rhythm.fadesAfter}`);
  if (rhythm.length) lines.push(`Rhythm: ${rhythm.join("; ")}`);

  const prefs = Object.entries(p.preferences)
    .filter(([, v]) => v)
    .map(([k, v]) => `${k}: ${v}`);
  if (prefs.length) lines.push(`Preferences: ${prefs.join("; ")}`);

  if (p.goals.length) lines.push(`Goals: ${p.goals.map((g) => g.text).join("; ")}`);
  if (p.facts.length) lines.push(`Also: ${p.facts.map((f) => f.text).join("; ")}`);

  if (!lines.length) return "You haven't learned anything about them yet.";
  return lines.join("\n");
}
