# Pickup

Pickup is an agent that phones you with your week already in mind, talks through what has to get done, and updates the calendar itself until it matches what you decided.

Track 4 project for Generative AI. The working proposal is in [PROPOSAL.md](PROPOSAL.md). How the call is built is in [ARCHITECTURE.md](ARCHITECTURE.md).

The server places the call, bridges the audio, and runs the calendar tools. Grok speaks. Twilio carries the audio. The backlog is your Google Tasks — and before each call the server syncs your Canvas LMS deadlines into Tasks, so the agent picks everything up from one place. The live calendar is Google Calendar.

## Setup (once)

1. `npm install`
2. Copy `.env.example` to `.env` and fill it in: the xAI key, the Twilio SID/token, a Twilio **voice number you own** (trial numbers do not work — the account must be upgraded and the Trust Hub profile approved), your own number, and the Google OAuth client id/secret. For school deadlines, set `CANVAS_BASE_URL` to your school host and `CANVAS_ACCESS_TOKEN` to a personal access token from Canvas Account → Settings. `PUBLIC_URL` is filled in for you by `npm run dev`.
3. In Google Cloud (one project): create an OAuth client with the redirect `http://127.0.0.1:42813/callback`, and **enable both the Calendar API and the Tasks API**. Then `npm run auth` and approve Calendar + Tasks. Pickup needs **write** access to Tasks so it can add Canvas deadlines, so re-run `npm run auth` if you only granted read access before. The token is written to `google-token.json`, which stays out of the repo.
4. Authorize ngrok once: `ngrok config add-authtoken <your-token>`.

## Demo day (every time)

1. `npm run dev` — starts ngrok, writes `PUBLIC_URL` into `.env`, and starts the server. Leave it running.
2. (optional) `curl -s http://127.0.0.1:3000/health` — confirms xAI, Twilio, calendar, and `PUBLIC_URL` are all set, without printing secrets.
3. Have upcoming Canvas assignments and/or a few incomplete Google Tasks — that is the backlog Pickup pitches.
4. Ring yourself: `curl -X POST http://127.0.0.1:3000/call`. The server first syncs your Canvas deadlines into Google Tasks (each as a dated task), then your phone rings; talk through the week and Pickup updates the calendar as you agree to each change.
5. Each call is logged to `data/calls/<id>.json` — both sides of the transcript, every tool call, and every calendar write.

## Demo mode (for a recorded call)

Set `DEMO_SCRIPT=demo/call-script.md` in `.env` and restart the server. Pickup then follows the lines in that file in order instead of improvising, and always runs the weekly call (never the first-call interview). The tools stay real: `propose_change` picks real free hours and `apply_change` writes to Google Calendar, still only after a yes. Edit the file to change the script. `/health` shows `demo: true` while it is on. Remove the line from `.env` to go back to normal calls.

## Evaluating calls

`npm run eval` replays every log in `data/calls/` and prints numbers you can quote: how many changes the person agreed to were written with the exact agreed hours, agreed changes that were never written, writes with no detected "yes" before them, writes whose hours differ from the agreed slot, guard refusals, and times Pickup said a change was made right after the write was refused. Add `--json` for machine-readable output, or point it elsewhere (`npm run eval -- eval/fixtures` runs on two sample calls). Agreement is read from the speech-to-text with a phrase matcher, so the report lists every reply to an open offer that it could not classify; check those by hand before quoting the numbers.

`CALL_AT` is a local `HH:MM` that uses the same dial on a schedule. `npm test` covers the slot picker, the write guard, the audio bridge, the Canvas→Tasks sync, and the backlog filter — it does not place a call.
