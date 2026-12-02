function esc(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;");
}

// Diagnostic-only: speak a line and hold the line, with no media stream, to
// prove the call and audio path independent of the WebSocket. Gated by the
// TWIML_DIAGNOSTIC env flag in the /twiml handler; off in normal operation.
export function diagnosticTwiml() {
  return `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Say>Pickup here. If you can hear this, the call path works. I'll stay on the line for ten seconds.</Say>
  <Pause length="10"/>
</Response>`;
}

export function mediaStreamTwiml(wsUrl, statusUrl) {
  const stream = statusUrl
    ? `<Stream url="${esc(wsUrl)}" statusCallback="${esc(statusUrl)}" statusCallbackMethod="POST" />`
    : `<Stream url="${esc(wsUrl)}" />`;
  return `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Connect>
    ${stream}
  </Connect>
</Response>`;
}
