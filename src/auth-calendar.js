import fs from "node:fs";
import http from "node:http";
import { config } from "./config.js";
import { REDIRECT, oauthClient } from "./calendar.js";

const cfg = config();
if (!cfg.googleClientId || !cfg.googleClientSecret) {
  console.error("Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in .env.");
  process.exit(1);
}

const auth = oauthClient(cfg);
const url = auth.generateAuthUrl({
  access_type: "offline",
  prompt: "consent",
  scope: [
    "https://www.googleapis.com/auth/calendar",
    "https://www.googleapis.com/auth/tasks.readonly",
  ],
});

console.log("Open this URL and approve Calendar and Tasks access:");
console.log(url);
console.log(`Waiting for the redirect on ${REDIRECT}`);

const server = http.createServer(async (req, res) => {
  const requestUrl = new URL(req.url || "/", REDIRECT);
  if (requestUrl.pathname !== "/callback") {
    res.writeHead(404).end();
    return;
  }
  const code = requestUrl.searchParams.get("code");
  if (!code) {
    res.writeHead(400, { "content-type": "text/plain" }).end("Missing code.");
    return;
  }
  try {
    const { tokens } = await auth.getToken(code);
    fs.writeFileSync(cfg.googleTokenPath, JSON.stringify(tokens, null, 2), { mode: 0o600 });
    res.writeHead(200, { "content-type": "text/plain" }).end("Pickup is connected to Google Calendar and Tasks. You can close this tab.");
    console.log(`Saved ${cfg.googleTokenPath}`);
    server.close();
    process.exit(0);
  } catch (error) {
    res.writeHead(500, { "content-type": "text/plain" }).end(error.message);
    console.error(error.message);
    server.close();
    process.exit(1);
  }
});

server.listen(42813, "127.0.0.1");
