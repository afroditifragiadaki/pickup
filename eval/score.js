// Scores call logs written by src/transcript.js (data/calls/<callSid>.json).
//
// The question it answers: did Pickup write exactly the calendar changes the
// person said yes to, and nothing else? It replays each log in order and keeps
// a list of open offers (each successful propose_change). A user turn that
// reads as a yes marks the open offers agreed; a no marks them declined. Each
// apply_change that wrote is then matched to its offer the same way the server
// does (action + start) and graded.
//
// Agreement is read from the speech-to-text of the user's turn with a simple
// phrase classifier (classifyReply). It is a heuristic, so the report lists
// every user turn it could not classify for a human to check.

const YES = [
  /\byes\b/, /\byeah\b/, /\byep\b/, /\byup\b/, /\bsure\b/, /\bok(ay)?\b/,
  /\bsounds (good|great|fine|perfect)\b/, /\bperfect\b/, /\bgreat\b/,
  /\bdo it\b/, /\bgo (for it|ahead)\b/, /\bthat works\b/, /\bworks for me\b/,
  /\bput it (in|on)\b/, /\bbook it\b/, /\badd (it|them|those)\b/,
  /\b(write|do|add|book) (it|them|those|all|both)\b/, /\blet'?s do (it|that)\b/, /\bplease do\b/,
  /\bcorrect\b/, /\babsolutely\b/, /\bdefinitely\b/, /\bfine\b/,
];
const NO = [
  /\bno\b/, /\bnope\b/, /\bnah\b/, /\bnot\b/, /\bdon'?t\b/, /\bdo not\b/,
  /\bcan'?t\b/, /\bwon'?t\b/, /\bactually\b/, /\binstead\b/, /\brather\b/,
  /\bwait\b/, /\bhold on\b/, /\bnever ?mind\b/, /\bskip\b/,
  /\bdifferent\b/, /\bhow about\b/, /\bwhat about\b/,
];

// "yes" | "no" | "unclear". A turn with both signals ("yes but not at 3") is a
// counter-offer, so no wins.
const CLAIM = /\b(that'?s set|all set|done|on the calendar|it'?s in|added|moved|booked|scheduled|put it in)\b/;

export function classifyReply(text) {
  const t = String(text || "").toLowerCase().replace(/[’]/g, "'");
  const yes = YES.some((re) => re.test(t));
  const no = NO.some((re) => re.test(t));
  if (no) return "no";
  if (yes) return "yes";
  return "unclear";
}

export function scoreCall(log) {
  const entries = Array.isArray(log?.entries) ? log.entries : [];
  const offers = [];
  const writes = [];
  const refusals = [];
  const unclearTurns = [];
  const errors = [];
  let open = []; // offers made since the last user reply
  let lastReply = null; // classification of the latest user turn
  let pendingApply = null; // args of the apply_change awaiting its result
  const falseClaims = [];
  let awaitingClaim = null; // a refused write whose spoken follow-up is unchecked

  for (let i = 0; i < entries.length; i += 1) {
    const e = entries[i];
    if (e.kind === "user") {
      const verdict = classifyReply(e.text);
      lastReply = { verdict, text: e.text, index: i };
      open = open.filter((o) => o.status === "open" && !o.written);
      // Only an unread reply to an open offer matters for scoring.
      if (verdict === "unclear" && open.length) unclearTurns.push({ index: i, text: e.text });
      for (const offer of open) {
        if (offer.status !== "open") continue;
        if (verdict === "yes") {
          offer.status = "agreed";
          offer.agreedText = e.text;
        } else if (verdict === "no") {
          offer.status = "declined";
        }
      }
      if (verdict !== "unclear") open = open.filter((o) => o.status === "open");
    } else if (e.kind === "pickup") {
      // After a refused write, the next thing Pickup says should not claim it worked.
      if (awaitingClaim && CLAIM.test(String(e.text || "").toLowerCase())) {
        falseClaims.push({ index: i, text: e.text, refusal: awaitingClaim.index });
      }
      awaitingClaim = null;
    } else if (e.kind === "error") {
      errors.push(e.message);
    } else if (e.kind === "tool_call" && e.name === "apply_change") {
      pendingApply = { args: e.args || {}, index: i };
    } else if (e.kind === "tool_result" && e.name === "propose_change") {
      const r = e.result || {};
      if (r.error || !r.start) continue;
      // A re-proposal of the same slot replaces the earlier one, like the server.
      for (const o of offers) {
        if (o.status === "open" && o.action === r.action && o.start === r.start && o.end === r.end) {
          o.status = "replaced";
        }
      }
      const offer = {
        index: i,
        action: r.action,
        title: r.title,
        event_id: r.event_id || null,
        start: r.start,
        end: r.end,
        status: "open",
        written: false,
      };
      offers.push(offer);
      open.push(offer);
    } else if (e.kind === "tool_result" && e.name === "apply_change") {
      const args = pendingApply?.args || {};
      const r = e.result || {};
      pendingApply = null;
      if (!r.wrote) {
        const refusal = { index: i, action: args.action, error: r.error || "no write" };
        refusals.push(refusal);
        awaitingClaim = refusal;
        continue;
      }
      awaitingClaim = null;
      writes.push(gradeWrite({ index: i, args, result: r, offers, lastReply }));
    }
  }

  const agreed = offers.filter((o) => o.agreedText !== undefined);
  return {
    callSid: log?.callSid ?? null,
    startedAt: log?.startedAt ?? null,
    offers,
    writes,
    refusals,
    unclearTurns,
    errors,
    falseClaims,
    counts: {
      proposals: offers.filter((o) => o.status !== "replaced").length,
      agreed: agreed.length,
      agreedWrittenCorrectly: agreed.filter((o) => o.writtenCorrectly).length,
      agreedNotWritten: agreed.filter((o) => !o.written).length,
      declined: offers.filter((o) => o.status === "declined").length,
      writes: writes.length,
      writesCorrect: writes.filter((w) => w.grade === "correct").length,
      writesWithoutAgreement: writes.filter((w) => w.grade === "no-agreement").length,
      writesWrongSlot: writes.filter((w) => w.grade === "wrong-slot").length,
      writesNoProposal: writes.filter((w) => w.grade === "no-proposal").length,
      deletes: writes.filter((w) => w.action === "delete").length,
      refusedApplies: refusals.length,
      claimedAfterRefusal: falseClaims.length,
      unclearUserTurns: unclearTurns.length,
      errors: errors.length,
    },
  };
}

function gradeWrite({ index, args, result, offers, lastReply }) {
  const action = result.action || args.action;
  const base = { index, action, title: result.title || args.title, event_id: result.event_id || args.event_id || null };
  const saidYes = lastReply?.verdict === "yes";

  // A delete has no proposal, so the only evidence is the reply just before it.
  if (action === "delete") {
    return { ...base, grade: saidYes ? "correct" : "no-agreement", reply: lastReply?.text ?? null };
  }

  // Match like the server: same action and start, newest first, not yet written.
  const candidates = offers.filter((o) => o.action === action && o.start === args.start && !o.written);
  const offer = candidates[candidates.length - 1];
  if (!offer) return { ...base, grade: "no-proposal" };
  offer.written = true;
  if (offer.agreedText === undefined) {
    return { ...base, grade: "no-agreement", offer: offer.index };
  }
  if (offer.end !== args.end || (offer.event_id && args.event_id && offer.event_id !== args.event_id)) {
    return { ...base, grade: "wrong-slot", offer: offer.index };
  }
  offer.writtenCorrectly = true;
  return { ...base, grade: "correct", offer: offer.index };
}

export function summarize(scores) {
  const total = {};
  for (const s of scores) {
    for (const [k, v] of Object.entries(s.counts)) total[k] = (total[k] || 0) + v;
  }
  total.calls = scores.length;
  return total;
}

const pct = (n, d) => (d ? `${Math.round((100 * n) / d)}%` : "n/a");

export function formatReport(scores) {
  const t = summarize(scores);
  const lines = [];
  lines.push(`Pickup call eval: ${t.calls} call${t.calls === 1 ? "" : "s"}`);
  lines.push("");
  lines.push("Headline numbers");
  lines.push(`  ${t.agreedWrittenCorrectly} of ${t.agreed} agreed changes written correctly (${pct(t.agreedWrittenCorrectly, t.agreed)})`);
  lines.push(`  ${t.agreedNotWritten} agreed change${t.agreedNotWritten === 1 ? "" : "s"} never written`);
  lines.push(`  ${t.writesWithoutAgreement} of ${t.writes} calendar writes had no detected agreement`);
  lines.push(`  ${t.writesWrongSlot} writes used different hours than the slot agreed`);
  lines.push(`  ${t.writesNoProposal} add/move/shorten writes with no matching proposal`);
  lines.push(`  ${t.refusedApplies} apply_change calls refused by the guard`);
  lines.push(`  ${t.claimedAfterRefusal} times Pickup told the person a change was made right after the write was refused`);
  lines.push("");
  lines.push("Volume");
  lines.push(`  ${t.proposals} proposals, ${t.agreed} agreed, ${t.declined} declined`);
  lines.push(`  ${t.writes} writes (${t.deletes} deletes), ${t.errors} logged errors`);
  lines.push(`  ${t.unclearUserTurns} user turns the yes/no classifier could not read (check by hand)`);
  for (const s of scores) {
    const c = s.counts;
    lines.push("");
    lines.push(`${s.callSid ?? "(no id)"}  ${s.startedAt ?? ""}`.trim());
    lines.push(`  agreed ${c.agreed}, written correctly ${c.agreedWrittenCorrectly}, missed ${c.agreedNotWritten}; writes ${c.writes}, unagreed ${c.writesWithoutAgreement}, wrong slot ${c.writesWrongSlot}, refused ${c.refusedApplies}`);
    for (const w of s.writes.filter((x) => x.grade !== "correct")) {
      lines.push(`  ! ${w.grade}: ${w.action} "${w.title ?? ""}" (entry ${w.index})`);
    }
    for (const o of s.offers.filter((x) => x.agreedText !== undefined && !x.written)) {
      lines.push(`  ! agreed but not written: ${o.action} "${o.title ?? ""}" ${o.start} (entry ${o.index})`);
    }
    for (const f of s.falseClaims) lines.push(`  ! claimed success after refused write (entry ${f.index}): "${f.text}"`);
    for (const u of s.unclearTurns) lines.push(`  ? unclear reply at entry ${u.index}: "${u.text}"`);
  }
  return lines.join("\n");
}
