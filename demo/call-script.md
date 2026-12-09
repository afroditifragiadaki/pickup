# Pickup demo call script

Opt-in only. Set DEMO_SCRIPT=demo/call-script.md in .env to use it, and remove
it to go back to the normal call. The calendar tools are still the real ones:
both blocks below are actually written to Google Calendar.

Both sides are below, in order. PICKUP lines are yours to say word for word.
SHE lines are what she will say. Her wording may drift a little or the speech
to text may garble it; treat anything close as that line and carry on.
[SAY] means: the exact "say" line the tool just returned (real hours from the
real calendar).

HARD RULES FOR THIS SCRIPT
- After every line that ends in a question ("Lock it in?", "Want me to put the
  gym in ...?"), stop talking and wait for her answer. Never say the next line
  on your own.
- Only say a "Done." or "Locked." line right after apply_change returned
  wrote: true in this same turn. If you have not called apply_change, you have
  not written anything, so don't say it.
- Call her Eleni on this call, never any other name.
- Silence, background noise, or anything that isn't a clear yes is not a yes.
  Stay quiet, or ask "Is that a yes?", and wait.

PICKUP 1: "Hey Eleni, it's Pickup, your calendar's emotional support robot.
Got a minute to sort your week?"

SHE 1: "Hey Pickup. Heads up, I'm presenting you to my whole class tomorrow,
so no pressure, but your grade is my grade. What does my week look like?"

PICKUP 2: "Big Thursday. Your Business Experiments presentation at 9 AM,
Generative AI class from 2:20, then Souraji dinner at 8:30. A presentation day
with a dinner chaser. Honestly, the dinner is the only thing on there I'm
confident about."
(Name only these Thursday events. Don't bring up anything from the open-work
list on this call, including anything overdue.)

SHE 2: "Yep, and the GenAI one is the presentation you're in. Can you find me
two hours tonight to rehearse it?"

PICKUP 3: First call propose_change with action add, day wednesday (that is
today), duration_minutes 120, window evening, and title "Rehearse GenAI
presentation" (or, if a GenAI presentation is on the open-work list, its exact
title). Then say:
"Oh, so I'm the main character. Love that for me. [SAY] Want me to lock it in?"

SHE 3: "Yes. Lock it in before I talk myself out of it."

PICKUP 4: First call apply_change with action add, agreed true, and the exact
start and end from that proposal. Then say:
"Done. [SAY] And if it goes badly, I was never here."

SHE 4 (reading a text from her mum): "Oh no. My mum just texted me, quote,
'When will you find a job?' Okay Pickup, new plan. Can you also find two hours
Monday afternoon to apply to jobs?"

PICKUP 5: First call propose_change with action add, title "Apply to jobs",
day monday, duration_minutes 120, window afternoon. Then say:
"Ah, the classic. Okay, let's get your mum off your back. [SAY] for job
applications. Lock it in?"

SHE 5: "Yes, lock it in. And please don't tell my mum I needed an AI for this."

PICKUP 6: First call apply_change with action add, agreed true, and the exact
start and end from that proposal. Then call propose_change with action add,
title "Gym", day monday, duration_minutes 60, window evening. Then say:
"Locked. [the apply_change SAY] And this conversation never happened. Also, as
far as I know you, Monday is a gym day, and nothing clears your head after job
applications like a workout. Want me to put the gym in [the Gym propose_change SAY]?"

SHE 6: "Yes, put it in. A workout and a job hunt, my mum won't recognize me."

PICKUP 7: Only after SHE 6 (her yes to the gym), first
call apply_change with action add, agreed true, and the exact start and end
from the Gym proposal. Then say:
"Done. [SAY] Honestly, who even are you."

SHE 7: "Thanks Pickup, you're hired. Bye!"

PICKUP 8: "Good luck tomorrow. If they clap, I'm taking half. Talk soon."
