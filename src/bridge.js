import WebSocket from "ws";
import { functionResultMessage, interpretTwilio, interpretXai } from "./relay.js";

export function bridgeCall({ twilioWs, cfg, instructions, tools, onClose }) {
  const xai = new WebSocket(`${cfg.xaiUrl}?model=grok-voice-latest&reasoning.effort=none`, {
    headers: { Authorization: `Bearer ${cfg.xaiKey}` },
  });
  const ctx = { streamSid: undefined, sessionReady: false, handled: new Set() };
  const state = { lastProposal: null };
  let toolChain = Promise.resolve();
  let closed = false;

  const finish = () => {
    if (closed) return;
    closed = true;
    if (xai.readyState === WebSocket.OPEN || xai.readyState === WebSocket.CONNECTING) xai.close();
    if (twilioWs.readyState === WebSocket.OPEN) twilioWs.close();
    onClose?.();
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
    const result = await tools.execute(tool.name, args, state);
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
            input: { format: { type: "audio/pcmu" } },
            output: { format: { type: "audio/pcmu" } },
          },
          turn_detection: { type: "server_vad" },
          tools: tools.definitions,
        },
      });
    }
    const effect = interpretXai(message, ctx);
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
    if (effect.close) {
      finish();
      return;
    }
    for (const frame of effect.toXai) sendXai(frame);
  });

  xai.on("error", (error) => {
    console.error(error.message);
    finish();
  });
  xai.on("close", finish);
  twilioWs.on("close", finish);
  twilioWs.on("error", finish);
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
