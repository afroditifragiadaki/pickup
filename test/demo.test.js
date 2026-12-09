import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { loadDemoScript, withDemoScript } from "../src/demo.js";

test("demo mode is off unless a script is set", () => {
  assert.equal(loadDemoScript(""), null);
  assert.equal(withDemoScript("base prompt", null), "base prompt");
});

test("a demo script is appended after the normal instructions, rules first", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pickup-demo-"));
  const file = path.join(dir, "script.md");
  fs.writeFileSync(file, "1. Say hello.\n");
  const script = loadDemoScript(file);
  const text = withDemoScript("base prompt", script);
  assert.ok(text.startsWith("base prompt"));
  assert.match(text, /DEMO MODE/);
  assert.match(text, /apply_change only after they say yes/);
  assert.match(text, /Never make up hours/);
  assert.match(text, /Treat anything close to their next line as that line/);
  assert.ok(text.endsWith("1. Say hello."));
});

test("the shipped demo script writes only through propose_change then apply_change", () => {
  const script = loadDemoScript("demo/call-script.md");
  const proposes = script.match(/call propose_change/g) || [];
  const applies = script.match(/call apply_change with action add, agreed true/g) || [];
  assert.equal(proposes.length, 3);
  assert.equal(applies.length, 3);
  assert.ok(script.indexOf("call propose_change") < script.indexOf("call apply_change"));
  // Each write comes only after one of her lines that says yes.
  assert.ok(script.indexOf("SHE 3: \"Yes") < script.indexOf("PICKUP 4"));
  assert.ok(script.indexOf("SHE 5: \"Yes") < script.indexOf("PICKUP 6"));
  assert.ok(script.indexOf("SHE 6: \"Yes") < script.indexOf("PICKUP 7"));
});
