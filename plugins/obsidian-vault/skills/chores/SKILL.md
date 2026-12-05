---
name: chores
description: Finds, claims, runs, logs and finishes chores, the recurring to-dos kept as notes in the personal and team chores folders. One skill for every chore. Each run gets its own run note that only its claimant writes, so teammates sharing a vault never edit the same file. Use when the user asks what chores are due, wants to do, claim, pass on or finish a chore, asks who did a chore, or wants a new chore written up.
when_to_use: The user mentions chores, recurring duties, rota or "whose turn"; accepts a chore offered by /obsidian-vault:morning; asks to write up a recurring task for the team; or the SessionStart context lists chores folders and the user asks what needs doing.
argument-hint: "[chore name | list | finish | pass | new <name>]"
---

# Chores

Load the `vault-upkeep` skill from this plugin first; its ground rules, tag rules and task rules apply. Arguments: $ARGUMENTS

A **chore** is a to-do that comes back on a schedule. Its **definition** is a plain note in a chores folder: what it is, how often (`recurrence`), how long it usually takes (`duration`), which chores must be done first (`depends_on`) and which Claude Code plugins it needs (`plugins`). The format is in [chores](../vault-upkeep/references/chores.md). There are two chores folders: the personal one in the user's vault and the team one in the shared team vault.

**A definition note is never edited to record progress.** Each time someone takes a chore, a **run note** is written at `<chores folder>/Runs/<chore>/<date>-<who>.md`. Only the person who claimed it writes in it, and only by adding lines to the end of its log (claimed, steps, finished). Finished runs are the team's record of who did what.

The bookkeeping is done by a script so claims, collisions and staleness are exact:

```
node "${CLAUDE_PLUGIN_ROOT}/scripts/chores.mjs" <list|claim|check|log|finish|release|take-todo|init> <chores options> [options]
```

It needs Node.js 18 or later. If `node` is missing, say so in one line and stop.

**Chores options:** copy them from the SessionStart context's "Chores options:" line exactly (vault, chores folder, member name, stale margin, team vault, team chores folder, team to-do note, team marketplace). Quote every path. If there is no such line, ask once for the vault and use `--vault "<vault>"`. Never write run notes by hand, and never edit someone else's run note.

## Finding chores: `list`

Run `list` (add `--minutes <n>` when the user said how much time they have). The JSON has every chore with:

| Field | Meaning |
|---|---|
| `state` | `open` (offer it), `stale` (someone claimed it but went quiet past its estimate plus the margin; offer it again), `yours` (your claim, `yourRun` is its note), `in-progress` (someone else has a live claim), `done` (finished this cycle), `blocked` (a chore it depends on isn't finished this cycle), `needs-plugins` (a plugin it needs isn't installed), `needs-attention` (the note doesn't say how often it recurs) |
| `offer`, `fits` | Whether to offer it, and whether it fits the minutes given (personal chores are counted first) |
| `reasons` | Why it is blocked, in progress or stale, in plain words |
| `plugins` | Each plugin with `installed`, `missing` (with `install` commands) or `unknown` |
| `runs` | This cycle's run notes with who, status and the last log line, so you can say where a chore stands |
| `warnings` | What the definition is missing; mention them, and offer to fill them in |

`offers` lists the chores to offer, in order. Tell the user in a few lines; never dump the JSON.

## Doing a chore

1. **Pick.** The user names a chore or accepts one you offered (`personal:<name>` or `team:<name>` when the name is in both vaults). Read its definition note so you know the steps.
2. **Plugins.** If `plugins` shows one as `missing`, don't claim it. Tell the user which plugin and give the `install` commands (they add the team marketplace once, then install the plugin; a new session picks it up). If one is `unknown`, run `claude plugin list` (or ask the user) and claim with `--plugins-confirmed` only once each is there.
3. **Commit to the time.** Ask, in one line: "*<chore>* usually takes *n* minutes. Can you stay online until *HH:MM*?" (now plus the estimate). If they can't, don't claim it: say it stays open for the next person, and move on. Nothing is written.
4. **Claim.** Run `claim --chore "<name>" --until <HH:MM>`. The script re-reads the runs folder first and refuses if the cycle is already done, someone else's claim is live, a dependency isn't finished or a plugin is missing (say why, from `reason`). Otherwise it writes the run note, reads the runs again, and returns:
   - `claimed`: it's theirs; `run` / `runFile` is the run note. If `takesOverFrom` names someone, say their claim had gone stale.
   - `superseded`: someone else's claim turned up with an earlier time. The script has already marked this run superseded. Tell the user who has it; don't do the chore.
   - `already-yours`: they claimed it earlier; carry on in that run note.
5. **Do it.** Walk the user through the definition's steps. Do a step yourself only when the user asks you to and it is something this session can do; otherwise the user does it and tells you. After each step that matters, run `log --run "<runFile>" --text "<step, in a few words>"` so teammates see progress (use `--event note` for a remark that isn't a step). A step logged also keeps the claim from going stale, so on a long chore log at least once per estimate.
6. **Check as you go.** `log` and `finish` check for a collision first (a teammate's earlier claim can arrive late through sync). If either returns `superseded`, `done-by-other` or `taken-over` with `written: false`, stop, tell the user who has it, and don't log more.
7. **Finish.** Run `finish --run "<runFile>"` (add `--text` for anything worth recording, such as what was found). Then log one Completed bullet in today's daily note per the vault-upkeep rules, linking the chore and carrying its tags, for example `- Checked the backups, all green [[Check the backups]] #area/work #with/team`.
8. **Can't finish?** Run `release --run "<runFile>" --text "<why>"`. The chore is offered to the next person straight away, and the run note keeps what was done.

A run whose claim went stale (`check` says `stale`) is still the user's until someone else claims it: log a step to keep it. If `check` says `taken-over`, someone else has it now; the user can still `finish` if they did complete it, and that is recorded, but nothing else is written in that run.

## Team to-do list

`list` also returns `teamTodos`: the open to-dos in the team's to-do note (`offer: false` for ones in progress `[/]` or `#waiting`). When the user takes one, run `take-todo --ref <ref>`: it marks the line `[/]` with their name and the date, and only if the line hasn't changed since the list (`changed` means list again). When they finish it, tick it where it lives as the vault-upkeep task rules say, reading the note first.

## Writing a new chore

When the user wants a new chore (or to fill in one with `warnings`): write or edit the definition note in the right chores folder (personal for theirs, team for the team's), in the format in [chores](../vault-upkeep/references/chores.md). Ask for what you can't infer: how often, how long it usually takes, what must be done first, which plugins it needs. Write the steps as a numbered list, never checkboxes (a checkbox would land on everyone's Task Board), and give it the facet tags it needs. Write it for a teammate who has never done it. If the chores folder doesn't exist yet, run `init --vault "<vault>" --chores-folder "<folder>"` first (for the team folder, `--vault` is the team vault); it creates the folder, its `Runs` folder and an `About chores.md` guide, and never overwrites anything.

## Rules

- Never write in a chore definition to record state, and never write in a run note someone else claimed.
- Never claim a chore without the user saying yes in this session and answering the time question. Never claim on a teammate's behalf; `--member` is always the user's own name from the Chores options.
- Never delete or move run notes; they are the history. A wrong run is released or left as it is.
- Personal chores come before team chores whenever you list or offer them.
- On a synced or shared drive, a run note can take a while to reach teammates. That is why every claim is checked again after it is written, and again before each log line. If the team vault folder is missing (a drive not connected), say so and carry on with personal chores.
