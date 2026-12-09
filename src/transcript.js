// A full record of one call, written to data/calls/<callSid>.json when the
// call ends. It captures both sides of the conversation, every tool call with
// its arguments and result, and a clean "mutation" line for each calendar write
// — the material the critique needs to show the call worked and what changed.

import fs from "node:fs";
import path from "node:path";

export function createTranscript(callSid, dir = "data/calls") {
  const startedAt = new Date().toISOString();
  const entries = [];
  const add = (kind, data) => {
    entries.push({ at: new Date().toISOString(), kind, ...data });
  };

  return {
    callSid,
    pickupSaid(text) {
      if (text) add("pickup", { text });
    },
    userSaid(text) {
      if (text) add("user", { text });
    },
    toolCall(name, args) {
      add("tool_call", { name, args });
    },
    toolResult(name, result) {
      add("tool_result", { name, result });
      // A write is worth pulling out on its own so the calendar changes are
      // trivial to list for the demo.
      if (result && result.wrote) {
        add("mutation", {
          action: result.action,
          title: result.title,
          event_id: result.event_id,
          say: result.say,
        });
      }
    },
    note(type) {
      add("note", { type });
    },
    ended(reason) {
      add("note", { type: "call-ended", reason: String(reason) });
    },
    error(message) {
      add("error", { message });
    },
    all() {
      return entries.slice();
    },
    save() {
      fs.mkdirSync(dir, { recursive: true });
      const file = path.join(dir, `${callSid}.json`);
      fs.writeFileSync(
        file,
        JSON.stringify({ callSid, startedAt, endedAt: new Date().toISOString(), entries }, null, 2),
      );
      return file;
    },
  };
}
