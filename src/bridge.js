import WebSocket from "ws";
import { functionResultMessage, interpretTwilio, interpretXai } from "./relay.js";
import { createTranscript } from "./transcript.js";

export function bridgeCall({ twilioWs, cfg, instructions, tools, onClose }) {
  const xai = new WebSocket(`${cfg.xaiUrl}?model=grok-voice-latest&reasoning.effort=none`, {
    headers: { Authorization: `Bearer ${cfg.xaiKey}` },
  });
  const ctx = { streamSid: undefined, sessionReady: false, handled: new Set() };
  const state = { proposals: [] };
  let toolChain = Promise.resolve();
  let closed = false;
  let transcript = null;

  // Every way a call can end goes through here with a reason, so a dropped
  // call's log says which side hung up and why.
  const finish = (reason = "unknown") => {
    if (closed) return;
    closed = true;
    console.log(`call ended: ${reason}`);
    transcript?.ended(reason);
    if (xai.readyState === WebSocket.OPEN || xai.readyState === WebSocket.CONNECTING) xai.close();
    if (twilioWs.readyState === WebSocket.OPEN) twilioWs.close();
    if (transcript) {
      try {
        console.log(`saved ${transcript.save()}`);
      } catch (error) {
        console.error(`transcript save failed: ${error.message}`);
      }
    }
    onClose?.();
  };

  const recordXai = (message) => {
    if (!transcript) return;
    if (message.type === "response.output_audio_transcript.done" && message.transcript) {
      transcript.pickupSaid(message.transcript);
    } else if (message.type === "conversation.item.input_audio_transcription.completed" && message.transcript) {
      transcript.userSaid(message.transcript);
    } else if (message.type === "input_audio_buffer.speech_started") {
      transcript.note("barge-in");
    } else if (message.type === "error") {
      transcript.error(message.error?.message || "xai error");
    }
  };

  const sendXai = (message) => {
    if (xai.readyState === WebSocket.OPEN) xai.send(JSON.stringify(message));
  };
  const sendTwilio = (frame) => {
    if (twilioWs.readyState === WebSocket.OPEN) twilioWs.send(JSON.stringify(frame));
  };

  const runTool = async (tool) => {
    const args = parseArgs(tool.arguments);
    console.log(`tool ${tool.name}`);
    transcript?.toolCall(tool.name, args);
    const result = await tools.execute(tool.name, args, state);
    transcript?.toolResult(tool.name, result);
    sendXai(functionResultMessage(tool.call_id, JSON.stringify(result)));
    sendXai({ type: "response.create" });
  };

  xai.on("message", (data) => {
    let message;
    try {
      message = JSON.parse(data.toString());
    } catch {
      return;
    }
    if (message.type === "conversation.created") {
      sendXai({
        type: "session.update",
        session: {
          instructions,
          voice: cfg.voice,
          audio: {
            input: {
              format: { type: "audio/pcmu" },
              ...(cfg.transcribeInput ? { transcription: { model: cfg.transcribeModel } } : {}),
            },
            output: { format: { type: "audio/pcmu" } },
          },
          turn_detection: { type: "server_vad" },
          tools: tools.definitions,
        },
      });
    }
    const effect = interpretXai(message, ctx);
    recordXai(message);
    if (effect.log) console.log(effect.log);
    else if (message.type !== "response.output_audio.delta") console.log(message.type);
    for (const frame of effect.toTwilio) sendTwilio(frame);
    for (const frame of effect.toXai) sendXai(frame);
    if (!effect.tool) return;
    toolChain = toolChain.then(() => runTool(effect.tool)).catch((error) => console.error(error.message));
  });

  twilioWs.on("message", (data) => {
    let message;
    try {
      message = JSON.parse(data.toString());
    } catch {
      return;
    }
    const effect = interpretTwilio(message, ctx);
    // Create the transcript as soon as the stream id is known. The start event
    // (which carries callSid) can be missed, so fall back to streamSid, which
    // every media frame carries — otherwise nothing is logged.
    if (!transcript && ctx.streamSid) {
      transcript = createTranscript(message.start?.callSid || ctx.streamSid, cfg.callsDir);
      transcript.note("call-started");
    }
    if (effect.close) {
      finish("twilio sent stop (caller hung up or call ended)");
      return;
    }
    for (const frame of effect.toXai) sendXai(frame);
  });

  xai.on("error", (error) => {
    console.error(error.message);
    finish(`xai socket error: ${error.message}`);
  });
  xai.on("close", (code, reason) => finish(`xai closed the session (${code}${reason?.length ? ` ${reason}` : ""})`));
  twilioWs.on("close", (code) => finish(`twilio stream closed (${code})`));
  twilioWs.on("error", (error) => finish(`twilio stream error: ${error.message}`));
}

function parseArgs(raw) {
  if (!raw) return {};
  if (typeof raw === "object") return raw;
  try {
    return JSON.parse(raw);
  } catch {
    return {};
  }
}
