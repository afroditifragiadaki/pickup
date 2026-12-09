import "dotenv/config";
import crypto from "node:crypto";

export function config() {
  return {
    port: Number(process.env.PORT || 3000),
    host: process.env.HOST || "127.0.0.1",
    publicUrl: (process.env.PUBLIC_URL || "").replace(/\/$/, ""),
    xaiKey: process.env.XAI_API_KEY || "",
    xaiUrl: process.env.XAI_REALTIME_URL || "wss://api.x.ai/v1/realtime",
    voice: process.env.GROK_VOICE || "leo",
    twilio: {
      sid: process.env.TWILIO_ACCOUNT_SID || "",
      token: process.env.TWILIO_AUTH_TOKEN || "",
      from: process.env.TWILIO_PHONE_NUMBER || "",
    },
    userPhone: process.env.USER_PHONE_NUMBER || "",
    timeZone: process.env.CALL_TIMEZONE || "America/New_York",
    callAt: process.env.CALL_AT || "",
    callSecret: process.env.CALL_SECRET || "",
    openWorkPath: process.env.OPEN_WORK_PATH || "data/open-work.json",
    profilePath: process.env.PROFILE_PATH || "data/profile.json",
    tasksListId: process.env.GOOGLE_TASKS_LIST || null,
    canvasBaseUrl: (process.env.CANVAS_BASE_URL || "").replace(/\/$/, ""),
    canvasToken: process.env.CANVAS_ACCESS_TOKEN || "",
    callsDir: process.env.CALLS_DIR || "data/calls",
    transcribeInput: process.env.TRANSCRIBE_INPUT !== "0",
    transcribeModel: process.env.TRANSCRIBE_MODEL || "grok-transcribe",
    calendarId: process.env.GOOGLE_CALENDAR_ID || "primary",
    googleClientId: process.env.GOOGLE_CLIENT_ID || "",
    googleClientSecret: process.env.GOOGLE_CLIENT_SECRET || "",
    googleTokenPath: process.env.GOOGLE_TOKEN_PATH || "google-token.json",
    demoScriptPath: process.env.DEMO_SCRIPT || "",
    skipTwilioSignature: process.env.SKIP_TWILIO_SIGNATURE === "1",
  };
}

export function missingDialConfig(cfg) {
  const missing = [];
  if (!cfg.xaiKey) missing.push("XAI_API_KEY");
  if (!cfg.publicUrl) missing.push("PUBLIC_URL");
  if (!cfg.twilio.sid) missing.push("TWILIO_ACCOUNT_SID");
  if (!cfg.twilio.token) missing.push("TWILIO_AUTH_TOKEN");
  if (!cfg.twilio.from) missing.push("TWILIO_PHONE_NUMBER");
  if (!cfg.userPhone) missing.push("USER_PHONE_NUMBER");
  return missing;
}

// A secret for the /twiml webhook. Twilio does not sign the initial voice
// webhook for an API-initiated outbound call, so we can't verify it by
// signature. Instead we put this key in the URL we hand Twilio; only Twilio
// gets that URL back, so a request carrying the key is from our own call.
// Derived from the auth token (never the token itself) so no extra env is
// needed and the raw token never appears in a URL or a log.
export function twimlKey(cfg) {
  return crypto.createHash("sha256").update(`pickup-twiml:${cfg.twilio.token}`).digest("hex").slice(0, 32);
}

export function mediaStreamUrl(cfg) {
  const base = new URL(cfg.publicUrl);
  base.protocol = base.protocol === "https:" ? "wss:" : "ws:";
  base.pathname = "/media";
  base.search = "";
  base.hash = "";
  return base.toString();
}
