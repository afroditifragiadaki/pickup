#!/usr/bin/env node
// npm run eval [-- <dir or files...>] [--json]
// Scores every call log in data/calls (or CALLS_DIR) and prints quotable numbers.
import fs from "node:fs";
import path from "node:path";
import { formatReport, scoreCall, summarize } from "./score.js";

const args = process.argv.slice(2);
const json = args.includes("--json");
const targets = args.filter((a) => a !== "--json");
if (!targets.length) targets.push(process.env.CALLS_DIR || "data/calls");

const files = targets.flatMap((target) => {
  if (!fs.existsSync(target)) return [];
  if (fs.statSync(target).isDirectory()) {
    return fs.readdirSync(target).filter((f) => f.endsWith(".json")).sort().map((f) => path.join(target, f));
  }
  return [target];
});

if (!files.length) {
  console.error(`No call logs found in ${targets.join(", ")}. Try: npm run eval -- eval/fixtures`);
  process.exit(1);
}

const scores = files.map((file) => ({ file, ...scoreCall(JSON.parse(fs.readFileSync(file, "utf8"))) }));
if (json) console.log(JSON.stringify({ summary: summarize(scores), calls: scores }, null, 2));
else console.log(formatReport(scores));
