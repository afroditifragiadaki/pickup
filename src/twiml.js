export function mediaStreamTwiml(wsUrl) {
  const safe = String(wsUrl)
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;");
  return `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Connect>
    <Stream url="${safe}" />
  </Connect>
</Response>`;
}
