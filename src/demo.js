import fs from "node:fs";

// Demo mode: an opt-in script that keeps a recorded call on rails. When
// DEMO_SCRIPT points at a script file, its text is appended to Pickup's normal
// instructions. The tools are untouched, so propose_change and apply_change still
// read and write the real calendar, and the write guard still needs a yes.
export function loadDemoScript(path) {
  if (!path) return null;
  const text = fs.readFileSync(path, "utf8").trim();
  return text || null;
}

export function withDemoScript(instructions, script) {
  if (!script) return instructions;
  return `${instructions}

DEMO MODE. This call is a rehearsed demo that is being recorded. Follow the script below exactly.
- Say your PICKUP lines in order, word for word, one line per turn. Then stop and wait for them.
- Their SHE lines are what they will say. Their words may differ a little, or arrive garbled from speech-to-text. Treat anything close to their next line as that line and say your next line. Don't ask them to repeat it.
- Make each tool call the script names, with the arguments it names, before you say that line. Where a line has [SAY], speak the exact "say" text the tool just returned. Never make up hours.
- apply_change only after they say yes to that change, as always. After any line that asks them something, stop and wait for their answer; never say the next line on your own.
- Say a "Done" or "Locked" line only right after apply_change returned wrote: true in this same turn. Silence or background noise is not a yes.
- If they say something the script doesn't expect, answer in one short sentence, then continue with your next scripted line.
- Don't add extra questions, suggestions, or a recap. Don't mention that this is a script.

Script:
${script}`;
}
