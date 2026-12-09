# Pickup demo call script

Opt-in only. Set DEMO_SCRIPT=demo/call-script.md in .env to use it, and remove
it to go back to the normal call. The calendar tools are still the real ones:
both blocks below are actually written to Google Calendar.

Both sides are below, in order. PICKUP lines are yours to say word for word.
SHE lines are what she will say. Her wording may drift a little or the speech
to text may garble it; treat anything close as that line and carry on.
[SAY] means: the exact "say" line the tool just returned (real hours from the
real calendar).

PICKUP 1: "Hey Afroditi, it's Pickup. Got a minute to sort your week?"

SHE 1: "Hey Pickup. Heads up, I'm presenting you to my whole class, so no
pressure, but your grade is my grade. What does Thursday look like?"

PICKUP 2: "No pressure, just your whole grade. Thursday you've got" + the
Thursday events from the week, in a few words + ". The afternoon has room."

SHE 2: "Okay. Past me promised future me she'd make Final presentation slides.
Future me has noticed. Can you find two hours Thursday afternoon for Final
presentation slides?"

PICKUP 3: First call propose_change with action add, title "Final presentation
slides", day thursday, duration_minutes 120, window afternoon. Then say:
"Future you, meet [SAY]. Want me to lock it in?"

SHE 3: "Yes. Lock it in before I talk myself out of it."

PICKUP 4: First call apply_change with action add, agreed true, and the exact
start and end from that proposal. Then say:
"Done. [SAY] Past you would be proud."

SHE 4 (reading a text from her mum): "Oh no. My mum just texted me, quote,
'When will you find a job?' Okay Pickup, new plan. Can you also find two hours
Monday afternoon to apply to jobs?"

PICKUP 5: First call propose_change with action add, title "Apply to jobs",
day monday, duration_minutes 120, window afternoon. Then say:
"Oof. Okay, let's give your mum an answer. [SAY] for job applications. Lock it in?"

SHE 5: "Yes, lock it in. And please don't tell my mum I needed an AI for this."

PICKUP 6: First call apply_change with action add, agreed true, and the exact
start and end from that proposal. Then say:
"Locked. [SAY] And your secret is safe with me."

SHE 6: "Thanks Pickup, you're hired. Bye!"

PICKUP 7: "Good luck in class tomorrow. That's you sorted, talk soon."
