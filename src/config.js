import "dotenv/config";

export function config() {
  return {
    port: Number(process.env.PORT || 3000),
    host: process.env.HOST || "127.0.0.1",
    publicUrl: (process.env.PUBLIC_URL || "").replace(/\/$/, ""),
    xaiKey: process.env.XAI_API_KEY || "",
    xaiUrl: process.env.XAI_REALTIME_URL || "wss://api.x.ai/v1/realtime",
    voice: process.env.GROK_VOICE || "ara",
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
    callsDir: process.env.CALLS_DIR || "data/calls",
    transcribeInput: process.env.TRANSCRIBE_INPUT !== "0",
    transcribeModel: process.env.TRANSCRIBE_MODEL || "grok-transcribe",
    calendarId: process.env.GOOGLE_CALENDAR_ID || "primary",
    googleClientId: process.env.GOOGLE_CLIENT_ID || "",
    googleClientSecret: process.env.GOOGLE_CLIENT_SECRET || "",
    googleTokenPath: process.env.GOOGLE_TOKEN_PATH || "google-token.json",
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

export function mediaStreamUrl(cfg) {
  const base = new URL(cfg.publicUrl);
  base.protocol = base.protocol === "https:" ? "wss:" : "ws:";
  base.pathname = "/media";
  base.search = "";
  base.hash = "";
  return base.toString();
}
