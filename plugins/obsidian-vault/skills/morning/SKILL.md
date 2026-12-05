---
name: morning
description: The start-of-day routine. Walks the user's personal chores first, then the team's chores and the team to-do list, and offers what is open, due, unblocked and fits the time they have, one at a time. Use when the user runs /obsidian-vault:morning, says yes to the morning routine the SessionStart context offered, or asks what chores they should do today.
argument-hint: "[minutes available, e.g. 45 or 1h]"
---

# Morning routine

Load the `vault-upkeep` and `chores` skills from this plugin first; their rules apply, and the chores skill says how to claim, run, log and finish a chore. Arguments: $ARGUMENTS

1. **Time available.** If the arguments give a time (`45`, `45m`, `1h 30m`), use it in minutes. Otherwise ask once: "How much time do you have for chores this morning?" A shrug or "not sure" means no limit: list everything that is due, and still ask the time question before each claim.
2. **Survey.** Run the chores script's `list` with the Chores options from the SessionStart context and `--minutes <n>` when you have a number. If neither chores folder exists and there is no team vault, say in one line that there are no chores yet, offer to write the first one (the chores skill's "Writing a new chore"), and stop.
3. **Report, briefly.** In this order, a few lines each, skipping empty groups:
   - **Already yours.** Chores with `state: yours` (a run the user claimed earlier and hasn't finished); offer to pick them up first.
   - **Personal chores** that are offered, each with its estimate and how often it comes round.
   - **Team chores** that are offered, each with its estimate; for a `stale` one say whose claim went quiet.
   - **Team to-do list:** the open to-dos with `offer: true`.
   - **For your information**, one line each: team chores in progress (who has them and the last log line), blocked ones (what they wait for), ones that need a plugin (and the install commands), and definitions with `warnings`.
   Say how much of the time the offered chores fill, and which due chores don't fit.
4. **Offer one at a time.** Start with the first chore in `offers` (personal ones come first). For each, ask whether they want to do it now. On yes, follow the chores skill from its time-commitment question through claim, steps, logging and finish. On no or "not today", move on without writing anything; it stays open for the next person. After each finished chore, take its estimate off the time left and offer the next one that still fits.
5. **Team to-dos.** When the chores are done or declined, offer the open team to-dos. On yes, take it with `take-todo --ref <ref>` as the chores skill says, and help with it.
6. **Wrap up** in two or three lines: what was finished, what was passed on, what's still due. Each finished chore already has its Completed bullet in today's daily note (the chores skill writes it); don't write another summary there.

Keep it moving: one question at a time, no tables of JSON, no lecture on how chores work. If the user says "just tell me what's due", stop after step 3.

## Rules

- Never claim, start or finish anything without the user's yes in this session.
- Personal chores before team chores, then the team to-do list.
- Only chores with `offer: true` are offered. A blocked, in-progress, done or needs-plugins chore is mentioned once, never offered.
- If the team vault isn't reachable (the SessionStart context says its folder is missing), say so in one line and do the personal chores.
