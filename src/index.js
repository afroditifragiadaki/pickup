import http from "node:http";
import express from "express";
import twilio from "twilio";
import { WebSocketServer } from "ws";
import { calendarConfigured, createEvent, deleteEvent, listWeek, updateEvent } from "./calendar.js";
import { bridgeCall } from "./bridge.js";
import { config, mediaStreamUrl, missingDialConfig } from "./config.js";
import { readOpenWork } from "./open-work.js";
import { localOrAllowed, placeCall } from "./place-call.js";
import { buildInstructions } from "./prompt.js";
import { startSchedule } from "./schedule.js";
import { createTools } from "./tools.js";
import { mediaStreamTwiml } from "./twiml.js";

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
    schedule: cfg.callAt || null,
    lineBusy,
  });
});

app.post("/twiml", (req, res) => {
  if (!cfg.publicUrl) {
    res.status(500).type("text/plain").send("PUBLIC_URL is not set");
    return;
  }
  if (!twilioRequestOk(req, "/twiml")) {
    res.status(403).type("text/plain").send("Invalid Twilio signature");
    return;
  }
  res.type("text/xml").send(mediaStreamTwiml(mediaStreamUrl(cfg)));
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
  const openWork = readOpenWork(cfg.openWorkPath);
  const instructions = buildInstructions({
    timeZone: cfg.timeZone,
    now: new Date(),
    events,
    openWork,
    calendarError,
  });
  const tools = createTools({
    listEvents: () => listWeek(cfg),
    createEvent: (change) => createEvent(cfg, change),
    updateEvent: (change) => updateEvent(cfg, change),
    deleteEvent: (eventId) => deleteEvent(cfg, eventId),
    listOpenWork: async () => readOpenWork(cfg.openWorkPath),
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
    return await placeCall(cfg);
  } catch (error) {
    markFree();
    throw error;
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

function twilioRequestOk(req, path) {
  if (cfg.skipTwilioSignature) return true;
  return twilio.validateRequest(
    cfg.twilio.token,
    req.get("x-twilio-signature") || "",
    `${cfg.publicUrl}${path}`,
    req.body || {},
  );
}
