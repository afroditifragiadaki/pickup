import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { createTranscript } from "../src/transcript.js";

test("a call log records why the call ended", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pickup-end-"));
  const t = createTranscript("CAtest", dir);
  t.ended("xai closed the session (1000)");
  const saved = JSON.parse(fs.readFileSync(t.save(), "utf8"));
  assert.deepEqual(
    saved.entries.map((e) => [e.type, e.reason]),
    [["call-ended", "xai closed the session (1000)"]],
  );
});
