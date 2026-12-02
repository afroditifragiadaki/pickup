# Pickup

Pickup is an agent that phones you with your week already in mind, talks through what has to get done, and updates the calendar itself until it matches what you decided.

Track 4 project for Generative AI. The working proposal is in [PROPOSAL.md](PROPOSAL.md). How the call is built is in [ARCHITECTURE.md](ARCHITECTURE.md).

## Run

The server places the call, bridges the audio, and runs the calendar tools. Grok speaks. Twilio carries the audio.

1. `npm install`
2. Copy `.env.example` to `.env` and fill it in. The xAI key, the Twilio voice number, and your own number are required before a call. Leave the Google fields until you connect the calendar.
3. In Google Cloud, create an OAuth client and add the redirect `http://127.0.0.1:42813/callback`. Then `npm run auth` and approve calendar access. The token is written to `google-token.json`, which stays out of the repo.
4. Edit `data/open-work.json` with the work that still needs a block.
5. `npm start`
6. Point a public tunnel at the server, for example `ngrok http 3000`, and set `PUBLIC_URL` to that origin with no path.
7. Ring yourself with `curl -X POST http://127.0.0.1:3000/call`

`CALL_AT` is a local `HH:MM` that uses the same dial. `GET /health` reports which pieces are configured, without the secret values.

`npm test` covers the slot picker, the write guard, and the audio bridge. It does not place a call.
