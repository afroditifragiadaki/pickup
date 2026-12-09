# Architecture

Grok realtime voice runs the call. Twilio dials the phone and carries the audio. Twilio does not transcribe, and it does not speak.

The server in this repo does three things: place the call, bridge the audio, and run the calendar tools. Grok can change the calendar only through those tools.

## Pieces

```
┌──────────┐   phone    ┌──────────┐  μ-law 8 kHz   ┌──────────┐  WebSocket   ┌──────────────┐
│ Your     │ ←────────→ │ Twilio   │ ←────────────→ │ Server   │ ←──────────→ │ Grok voice   │
│ phone    │            │          │  Media Stream  │          │  realtime    │              │
└──────────┘            └──────────┘                └──────────┘              └──────────────┘
                                                         │
                                                         │ tools
                                                         ▼
                                                  Google Calendar
                                                  open work list
```

| Piece | Role |
| --- | --- |
| Your phone | You answer. You can cut in. |
| Twilio | A voice number, the outbound call, and a bidirectional media stream of raw audio. |
| Server | Dials, bridges audio, loads the week, executes tools. |
| Grok realtime voice | Hears, decides, and speaks. `wss://api.x.ai/v1/realtime`, model `grok-voice-latest`. |
| Google Calendar | The week as it already exists, and the place a change is written. |
| Open work list | Deadlines and other work that still need a block. Your Google Tasks; Canvas LMS deadlines are synced into Tasks before each call, so Tasks is the one source (a local file only if Tasks can't be read). |

Audio stays μ-law at 8 kHz from the phone to Grok and back. The server forwards it. It does not convert it and it does not run speech-to-text.

## How a call starts

Two triggers, one dial path.

- A time you set. The server places the call then.
- “Call me now.” The same dial, started by hand, so a demo does not wait on the schedule.

Before it dials, the server syncs Canvas into Google Tasks: it reads your upcoming and recently-overdue Canvas assignments and creates a dated Google Task for each one that isn't there yet (tagged with the Canvas assignment id so re-runs don't duplicate). A synced task whose assignment Canvas no longer lists as open (submitted, or more than a week overdue) is marked completed, so it stops coming up on calls. This is best-effort — if it fails, the call still goes through on whatever Tasks already hold.

Dialing is one Twilio call create: your number in `To`, the Twilio number in `From`, and the server’s TwiML URL. When you answer, that URL returns TwiML that opens a bidirectional media stream back to the server.

The server must be reachable on a public URL. ngrok is enough for a demo.

## What happens on the line

1. The server reads the week and the open-work list before anyone speaks.
2. It opens a Grok realtime session and sends `session.update`: voice, the week, the call manners, the four tools, and server-side voice activity detection.
3. It sends `response.create`. Grok opens with one line and stops.
4. Your audio arrives from Twilio as base64 μ-law and is forwarded to Grok. Grok’s audio is forwarded back into the stream.
5. When you start talking over Grok, voice activity detection stops Grok, and the server sends Twilio a `clear` so audio already buffered on the call is dropped.
6. A fuzzy time becomes an exact slot before anything is written. “Sometime Thursday” comes back as hours you can accept or refuse.
7. On agreement, Grok calls the apply tool. The server writes that one change, then tells Grok the result so it can say what it wrote.
8. Hangup closes the stream, the Grok session, and the Twilio call.

Turns stay a sentence or two. The session instructions carry the three manners from the proposal: say the exact hours in the same breath as the write, write one agreed change at a time, and keep constraints already said on this call.

## Tools

The model sees only these. The server is what talks to Google Calendar.

| Tool | What it does |
| --- | --- |
| `read_week` | Events already on the calendar for this week. |
| `list_open_work` | Deadlines and other work that still have no block. Your Google Tasks (Canvas already synced in), minus anything already on the calendar. |
| `propose_change` | One specific change: move, add, or shorten. Returns the exact hours and the free slot it used. Writes nothing. |
| `apply_change` | Writes the change you just agreed to. A delete is accepted only when you named the event and agreed to remove it. |

`propose_change` does not write. `apply_change` writes one change. A second change needs a second agreement.

## What each side does

**Twilio.** Owns the phone number. Places the outbound call. Streams raw μ-law in both directions once you answer. Validates with `X-Twilio-Signature` on the TwiML request.

**Grok.** The conversation. Speech in, speech out, on one WebSocket. It chooses when to call a tool. Barge-in is its server-side voice activity detection.

**The server.** The only place credentials and the calendar client live. It refuses a calendar write that did not come through `apply_change`.

## Credentials

An environment file, never the repo and never the deck. Names are in `.env.example`.

- `XAI_API_KEY` for the realtime session
- `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_PHONE_NUMBER` to place the call
- `USER_PHONE_NUMBER` to know who to ring
- `PUBLIC_URL` so Twilio can reach the TwiML route and the media stream
- Google Calendar OAuth client and token, so the tools can read and write one calendar
- `CANVAS_BASE_URL` and `CANVAS_ACCESS_TOKEN` for school assignment deadlines (optional)

## Server shape

Node, because that is the runtime of the xAI phone example this call follows. One process:

- `POST /call` places the outbound call.
- `POST /twiml` returns the media-stream TwiML when Twilio connects the answered call.
- A WebSocket accepts the Twilio media stream, opens the Grok session, and forwards audio both ways.
- The tool handlers sit beside that bridge so a function call during the call can read or write the calendar before the next thing Grok says.

## Demo

One recorded call on a real week. The calendar before the call, the call itself, the calendar after the one agreed write. The video is linked from the deck and plays with no login.
