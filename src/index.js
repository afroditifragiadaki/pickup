import http from "node:http";
import express from "express";
import twilio from "twilio";
import { WebSocketServer } from "ws";
import { calendarConfigured, createEvent, deleteEvent, listWeek, updateEvent } from "./calendar.js";
import { canvasConfigured } from "./canvas.js";
import { bridgeCall } from "./bridge.js";
import { loadDemoScript, withDemoScript } from "./demo.js";
import { config, mediaStreamUrl, missingDialConfig, twimlKey } from "./config.js";
import { pendingOpenWork } from "./open-work.js";
import { loadOpenWork, syncCanvasToTasks } from "./tasks.js";
import { localOrAllowed, placeCall } from "./place-call.js";
import { buildInstructions, buildOnboarding } from "./prompt.js";
import { applyMemory, loadProfile, profileThin, saveProfile } from "./profile.js";
import { startSchedule } from "./schedule.js";
import { createTools } from "./tools.js";
import { diagnosticTwiml, mediaStreamTwiml } from "./twiml.js";

const cfg = config();
let lineBusy = false;
let busyTimer;

const app = express();
app.use(express.urlencoded({ extended: false }));
app.use(express.json());

app.get("/health", (_req, res) => {
  res.json({
    ok: true,
    twilio: Boolean(cfg.twilio.sid && cfg.twilio.token && cfg.twilio.from),
    xai: Boolean(cfg.xaiKey),
    publicUrl: Boolean(cfg.publicUrl),
    calendar: calendarConfigured(cfg),
    canvas: canvasConfigured(cfg),
    schedule: cfg.callAt || null,
    demo: Boolean(cfg.demoScriptPath),
    lineBusy,
  });
});

app.post("/twiml", (req, res) => {
  if (!cfg.publicUrl) {
    res.status(500).type("text/plain").send("PUBLIC_URL is not set");
    return;
  }
  if (!twimlRequestOk(req)) {
    res.status(403).type("text/plain").send("Invalid Twilio signature");
    return;
  }
  if (process.env.TWIML_DIAGNOSTIC === "1") {
    res.type("text/xml").send(diagnosticTwiml());
    return;
  }
  res.type("text/xml").send(mediaStreamTwiml(mediaStreamUrl(cfg), `${cfg.publicUrl}/stream-status`));
});

// Twilio <Stream> status callbacks — including stream-error, which tells us why
// a Media Stream failed to connect. Logged for diagnosis; no signature required.
app.post("/stream-status", (req, res) => {
  console.log("stream-status:", JSON.stringify(req.body));
  res.sendStatus(204);
});

app.post("/call-status", (req, res) => {
  if (!twilioRequestOk(req, "/call-status")) {
    res.status(403).type("text/plain").send("Invalid Twilio signature");
    return;
  }
  const status = req.body?.CallStatus;
  if (["completed", "busy", "failed", "no-answer", "canceled"].includes(status)) markFree();
  res.sendStatus(204);
});

app.post("/call", async (req, res) => {
  if (!localOrAllowed(req, cfg)) {
    res.status(403).json({ error: "Call from this machine, or send the call secret." });
    return;
  }
  try {
    const callSid = await dial();
    res.json({ callSid });
  } catch (error) {
    res.status(error.status || 502).json({ error: error.message });
  }
});

const server = http.createServer(app);
const wss = new WebSocketServer({ noServer: true });

server.on("upgrade", (req, socket, head) => {
  const url = new URL(req.url || "/", "http://localhost");
  if (url.pathname !== "/media") {
    socket.destroy();
    return;
  }
  wss.handleUpgrade(req, socket, head, (ws) => {
    wss.emit("connection", ws, req);
  });
});

wss.on("connection", async (ws) => {
  markBusy();
  let events = [];
  let calendarError = null;
  try {
    events = await listWeek(cfg);
  } catch (error) {
    calendarError = error.message;
  }
  // Backlog comes from Google Tasks + Canvas deadlines (file fallback), minus
  // anything already on the calendar, so Pickup doesn't re-pitch scheduled work.
  const openWork = pendingOpenWork(await loadOpenWork(cfg), events);
  const profile = loadProfile(cfg);
  // First time out, before we know them, run the get-to-know-you call instead of
  // the weekly sort — the agent learns and fills the profile for every call after.
  // Demo mode (DEMO_SCRIPT) always runs the scripted weekly call, never the
  // first-call interview.
  let demoScript = null;
  try {
    demoScript = loadDemoScript(cfg.demoScriptPath);
  } catch (error) {
    console.error(`demo script not loaded: ${error.message}`);
  }
  const onboarding = !demoScript && profileThin(profile);
  const baseInstructions = onboarding
    ? buildOnboarding({ timeZone: cfg.timeZone, now: new Date(), profile })
    : buildInstructions({
        timeZone: cfg.timeZone,
        now: new Date(),
        events,
        openWork,
        profile,
        calendarError,
      });
  const instructions = withDemoScript(baseInstructions, demoScript);
  if (demoScript) console.log(`demo mode: following ${cfg.demoScriptPath}`);
  if (onboarding) console.log("onboarding call (profile is thin)");
  const tools = createTools({
    listEvents: () => listWeek(cfg),
    createEvent: (change) => createEvent(cfg, change),
    updateEvent: (change) => updateEvent(cfg, change),
    deleteEvent: (eventId) => deleteEvent(cfg, eventId),
    listOpenWork: async () => pendingOpenWork(await loadOpenWork(cfg), await listWeek(cfg)),
    saveMemory: (memory) => rememberToProfile(memory),
    // Read fresh each time so rhythm learned earlier in this call counts too.
    getRhythm: () => loadProfile(cfg).rhythm,
    timeZone: cfg.timeZone,
  });
  console.log("call connected");
  bridgeCall({
    twilioWs: ws,
    cfg,
    instructions,
    tools,
    onClose: () => {
      markFree();
      console.log("call ended");
    },
  });
});

startSchedule(cfg, () => dial().then((sid) => console.log(`scheduled call ${sid}`)));

server.listen(cfg.port, cfg.host, () => {
  console.log(`Pickup listening on http://${cfg.host}:${cfg.port}`);
});

async function dial() {
  const missing = missingDialConfig(cfg);
  if (missing.length) {
    const error = new Error(`Missing ${missing.join(", ")}`);
    error.status = 500;
    throw error;
  }
  if (lineBusy) {
    const error = new Error("A call is already on the line.");
    error.status = 409;
    throw error;
  }
  markBusy();
  try {
    await syncBacklog();
    return await placeCall(cfg);
  } catch (error) {
    markFree();
    throw error;
  }
}

// Persist one thing the agent chose to remember mid-call. Re-read from disk each
// time (rather than mutating the snapshot loaded when the call began) so several
// writes in one call build on each other instead of clobbering. Best-effort: a
// write failure is logged, never thrown back into the call.
function rememberToProfile(memory) {
  try {
    const updated = applyMemory(loadProfile(cfg), memory);
    saveProfile(cfg, updated);
    console.log(`remembered ${memory.category}${memory.key ? `.${memory.key}` : ""}`);
    return { ok: true };
  } catch (error) {
    console.error(`remember failed: ${error.message}`);
    return { ok: false };
  }
}

// Pull Canvas deadlines into Google Tasks before the phone rings, so the agent
// picks them up as ordinary tasks. Best-effort: a sync failure (e.g. the write
// scope not yet granted) is logged but never blocks the call.
async function syncBacklog() {
  if (!canvasConfigured(cfg)) return;
  try {
    const result = await syncCanvasToTasks(cfg);
    console.log(`canvas→tasks: +${result.added} new, ${result.skipped} already there, ${result.completed} closed as done (${result.canvas} from Canvas)`);
  } catch (error) {
    console.log("canvas→tasks sync skipped —", error.message);
  }
}

function markBusy() {
  lineBusy = true;
  clearTimeout(busyTimer);
  busyTimer = setTimeout(markFree, 30 * 60 * 1000);
  busyTimer.unref?.();
}

function markFree() {
  lineBusy = false;
  clearTimeout(busyTimer);
}

// The /twiml webhook can't be verified by signature (Twilio doesn't sign the
// initial voice webhook of an API-initiated outbound call), so accept it when
// it carries our secret key, or when a signature does validate, or when the
// dev skip flag is set.
function twimlRequestOk(req) {
  if (cfg.skipTwilioSignature) return true;
  if (req.query?.key && req.query.key === twimlKey(cfg)) return true;
  return twilioRequestOk(req, "/twiml");
}

function twilioRequestOk(req, path) {
  if (cfg.skipTwilioSignature) return true;
  return twilio.validateRequest(
    cfg.twilio.token,
    req.get("x-twilio-signature") || "",
    `${cfg.publicUrl}${path}`,
    req.body || {},
  );
}
