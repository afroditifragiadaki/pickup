import twilio from "twilio";
import { twimlKey } from "./config.js";

export async function placeCall(cfg) {
  const client = twilio(cfg.twilio.sid, cfg.twilio.token);
  const call = await client.calls.create({
    to: cfg.userPhone,
    from: cfg.twilio.from,
    url: `${cfg.publicUrl}/twiml?key=${twimlKey(cfg)}`,
    statusCallback: `${cfg.publicUrl}/call-status`,
    statusCallbackEvent: ["completed"],
  });
  return call.sid;
}

export function localOrAllowed(req, cfg) {
  const remote = req.socket.remoteAddress || "";
  const local = remote === "127.0.0.1" || remote === "::1" || remote === "::ffff:127.0.0.1";
  if (local) return true;
  return Boolean(cfg.callSecret) && req.get("authorization") === `Bearer ${cfg.callSecret}`;
}
