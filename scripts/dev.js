// One command to go live locally:
//   1. start ngrok on the server port (or reuse one already running),
//   2. read the public https URL from ngrok's local API,
//   3. write it into .env as PUBLIC_URL,
//   4. start the server, which now boots with that URL.
//
// Run with: npm run dev   (Ctrl+C stops both ngrok and the server.)
//
// Requires ngrok installed and authed once:
//   brew install ngrok  &&  ngrok config add-authtoken <your token>

import { spawn } from "node:child_process";
import fs from "node:fs";
import process from "node:process";

const PORT = Number(process.env.PORT || 3000);
const ENV_PATH = ".env";
const NGROK_API = "http://127.0.0.1:4040/api/tunnels";

const children = [];
function cleanup() {
  for (const child of children) {
    try {
      child.kill("SIGTERM");
    } catch {
      /* already gone */
    }
  }
}
process.on("SIGINT", () => {
  cleanup();
  process.exit(0);
});
process.on("SIGTERM", () => {
  cleanup();
  process.exit(0);
});

function setEnvVar(key, value) {
  let text = fs.existsSync(ENV_PATH) ? fs.readFileSync(ENV_PATH, "utf8") : "";
  const line = `${key}=${value}`;
  const re = new RegExp(`^${key}=.*$`, "m");
  if (re.test(text)) text = text.replace(re, line);
  else text += (text && !text.endsWith("\n") ? "\n" : "") + line + "\n";
  fs.writeFileSync(ENV_PATH, text);
}

async function httpsTunnel() {
  try {
    const res = await fetch(NGROK_API);
    if (!res.ok) return null;
    const data = await res.json();
    return (data.tunnels || []).find((t) => t.public_url?.startsWith("https://"))?.public_url || null;
  } catch {
    return null; // ngrok API not up yet
  }
}

async function waitForTunnel(timeoutMs = 20000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const url = await httpsTunnel();
    if (url) return url;
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(
    "ngrok did not expose an https URL within 20s. Is it installed and authed? " +
      "(brew install ngrok; ngrok config add-authtoken <token>)",
  );
}

// 1 + 2: reuse a running ngrok if there is one, else start it.
let url = await httpsTunnel();
if (url) {
  console.log(`Reusing the ngrok tunnel already running: ${url}`);
} else {
  console.log(`Starting ngrok on port ${PORT}...`);
  const ngrok = spawn("ngrok", ["http", String(PORT)], { stdio: ["ignore", "ignore", "inherit"] });
  children.push(ngrok);
  ngrok.on("error", (err) => {
    console.error(
      `Could not start ngrok: ${err.message}\n` +
        "Install it with: brew install ngrok, then: ngrok config add-authtoken <token>",
    );
    cleanup();
    process.exit(1);
  });
  try {
    url = await waitForTunnel();
  } catch (err) {
    console.error(err.message);
    cleanup();
    process.exit(1);
  }
  console.log(`ngrok URL: ${url}`);
}

// 3: write PUBLIC_URL so the server boots knowing where Twilio can reach it.
setEnvVar("PUBLIC_URL", url);
console.log(`Wrote PUBLIC_URL=${url} to .env`);

// 4: start the server (inherits stdio so you see its logs here).
console.log("Starting the server (npm start)...\n");
const server = spawn("npm", ["start"], { stdio: "inherit" });
children.push(server);
server.on("exit", (code) => {
  cleanup();
  process.exit(code ?? 0);
});
