export function interpretTwilio(message, ctx) {
  if (message.event === "start") {
    ctx.streamSid = message.start?.streamSid;
    return { toXai: [], close: false };
  }
  if (message.event === "stop") {
    return { toXai: [], close: true };
  }
  if (message.event === "media") {
    const track = message.media?.track;
    if (track && track !== "inbound") return { toXai: [], close: false };
    if (!ctx.sessionReady || !message.media?.payload) return { toXai: [], close: false };
    return {
      toXai: [{ type: "input_audio_buffer.append", audio: message.media.payload }],
      close: false,
    };
  }
  return { toXai: [], close: false };
}

export function interpretXai(message, ctx) {
  const out = { toTwilio: [], toXai: [], tool: null, log: null };
  if (message.type === "response.output_audio.delta" && message.delta && ctx.streamSid) {
    out.toTwilio.push({
      event: "media",
      streamSid: ctx.streamSid,
      media: { payload: message.delta },
    });
    return out;
  }
  if (message.type === "input_audio_buffer.speech_started" && ctx.streamSid) {
    out.toTwilio.push({ event: "clear", streamSid: ctx.streamSid });
    out.log = "barge-in";
    return out;
  }
  if (message.type === "session.updated") {
    if (!ctx.sessionReady) {
      ctx.sessionReady = true;
      out.toXai.push({ type: "response.create" });
    }
    return out;
  }
  const call = functionCallFrom(message);
  if (call && call.call_id && !ctx.handled.has(call.call_id)) {
    ctx.handled.add(call.call_id);
    out.tool = call;
    return out;
  }
  if (message.type === "response.output_audio_transcript.done" && message.transcript) {
    out.log = `pickup: ${message.transcript}`;
  } else if (message.type === "error") {
    out.log = message.error?.message || "xai error";
  }
  return out;
}

function functionCallFrom(message) {
  if (message.type === "response.output_item.done" && message.item?.type === "function_call") {
    return message.item;
  }
  if (message.type === "response.function_call_arguments.done" && message.name) {
    return {
      name: message.name,
      call_id: message.call_id,
      arguments: message.arguments,
    };
  }
  return null;
}

export function functionResultMessage(callId, output) {
  return {
    type: "conversation.item.create",
    item: {
      type: "function_call_output",
      call_id: callId,
      output,
    },
  };
}
