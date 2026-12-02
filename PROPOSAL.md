# Pickup

**Track 4. Build It for Yourself.**

Pickup is an agent that phones you with your week already in mind, talks through what has to get done, and updates the calendar itself until it matches what you decided.

## The problem

The week gets settled by scrolling a calendar and negotiating with yourself in your head. Planning loses because it requires sitting down. A phone call you can answer is the version of planning that actually happens.

Other people with a fragmented week have the same gap. The first thing to build is the live call: short turns, the week already loaded, and one agreed change written to the calendar before you hang up.

## The call

It phones you at a time you set. You can also trigger “call me now,” so a demo never depends on a schedule firing.

The call is a conversation with someone who already looked at your week. It opens with one line and stops. You can follow that thread or take the call somewhere else. It follows you.

Turns stay to a sentence or two, so you can cut in. If you say “sometime Thursday,” it picks a free slot and says the exact hours before it writes. If you say “leave it,” it leaves it.

Three manners keep the calendar safe:

- It decides with you in the same breath. “Wednesday 9 to 11. Putting that in.” You can say wait.
- It writes one change as soon as you have agreed to that change.
- It keeps what you said earlier in the call. “Mornings free” applies to the next suggestion without you repeating it.

## What the agent can do

It acts during the call. It reads the week, proposes a specific change, and writes that change to Google Calendar once you have agreed.

It may move an event, add a block, or shorten one. It asks when a time is fuzzy. It deletes an event only when you name it and agree.

## What it already knows

- **Google Calendar** is the week as it already exists.
- **Deadlines and open work** are the things that still need a block. School deadlines are one input. So is a short list of anything else you owe that has no time yet.
- **The call itself.** Constraints you say out loud become part of how it plans the rest of the week.

## Parked

Wellhub has a Booking API for gyms, not for members. There is no member token and no endpoint that books a class on a personal account. A workout can still go on the calendar as a block. Booking the spot stays in the Wellhub app.

## How it gets built

Details are in [ARCHITECTURE.md](ARCHITECTURE.md).

A small Node server holds the tools and the audio bridge: read the week, list what still needs time, propose a change, apply a change. Twilio places the call and streams the raw audio. Grok realtime voice runs the conversation, with barge-in, and can touch the calendar only through those tools. Twilio does not transcribe.

Credentials stay in an environment file. They never go in the deck or the repo.

## What the class needs

The final deliverable is a slide deck. The live slot is about five minutes: the problem, a demo, and a critique.

The demo is one video of the working call on a real week, linked in the deck, playable with no login. Show the calendar before the call and after it.

The critique is the grade. It should say how you know the call works, what broke, and what you would change. Likely points: the call only knows what is already written down or said out loud, voice is a shaky way to name a time, and each call costs phone minutes plus the model.

## Next week

1. Scaffold the server in this folder.
2. Read a real week from Google Calendar and produce the facts the call will know.
3. Place one live call and write one agreed change to the calendar before hanging up.
