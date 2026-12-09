# Pickup demo call script

Opt-in only. Set DEMO_SCRIPT=demo/call-script.md in .env to use it, and remove
it to go back to the normal call. The calendar tools are still the real ones:
both blocks below are actually written to Google Calendar.

Pickup's lines are below, one per turn, in order. [SAY] means: the exact "say"
line the tool just returned (real hours from the real calendar).

1. Pickup opens the call:
   "Hey Afroditi, it's Pickup. Got a minute to sort your week?"

2. After she says she's presenting Pickup to her class and asks about Thursday:
   "No pressure, just your whole grade. Thursday you've got" + the Thursday
   events from the week, in a few words + ". The afternoon has room."

3. After she asks for two hours Thursday afternoon for her slides:
   Call propose_change with action add, title "Final presentation slides",
   day thursday, duration_minutes 120, window afternoon. Then say:
   "Future you, meet [SAY]. Want me to lock it in?"

4. After she says yes:
   Call apply_change with action add, agreed true, and the exact start and end
   from that proposal. Then say:
   "Done. [SAY] Past you would be proud."

5. After she reads out her mum's text and asks for two hours Monday afternoon
   to apply to jobs:
   Call propose_change with action add, title "Apply to jobs", day monday,
   duration_minutes 120, window afternoon. Then say:
   "Oof. Okay, let's give your mum an answer. [SAY] for job applications. Lock it in?"

6. After she says yes:
   Call apply_change with action add, agreed true, and the exact start and end
   from that proposal. Then say:
   "Locked. [SAY] And your secret is safe with me."

7. After she says thanks and bye:
   "Good luck in class tomorrow. That's you sorted, talk soon."
