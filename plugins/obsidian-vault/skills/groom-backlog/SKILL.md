---
name: groom-backlog
description: Grooms the vault's open to-dos (Task Board's backlog). Writes a dated review note with one checkbox per suggestion (to-dos that look done, repeated or overdue, bare to-dos to link and tag, checklists that aren't to-dos, old sync copies that double the board); after the user ticks items, applies only those. Run /obsidian-vault:groom-backlog to review, /obsidian-vault:groom-backlog apply to apply.
argument-hint: "[apply [review note]]"
disable-model-invocation: true
---

# Groom the vault's backlog

Load the `vault-upkeep` skill from this plugin first; its ground rules, tag rules and task rules apply. Arguments: $ARGUMENTS

The work is done by a small script, so counts and line edits are exact:

```
node "${CLAUDE_PLUGIN_ROOT}/scripts/backlog-groom.mjs" <inventory|review|apply> --vault "<vault>" [options]
```

It needs Node.js 18 or later. If `node` is missing, say so in one line and stop.

## Settings to pass

Take these from the SessionStart context ("Vault:", "Today's daily note:", "Tag reviews go in:", "Backlog grooms go in:" lines). Quote every path; vault paths often have spaces.

| Option | From |
|---|---|
| `--vault` | the vault path (ask once if there is none) |
| `--review-folder` | the backlog grooms folder (default `00-Inbox/Backlog Grooms`) |
| `--daily-folder` | the folder of today's daily note |
| `--tag-review-folder` | the tag reviews folder; its checkboxes are never counted as backlog |

## With no arguments: write a review note

1. Run `review` with the options above. It reads every note except `Tags/`, `Templates`, `Scheduled Agents` and review notes, collects the open checkboxes (anything not `[x]`, `[X]` or `[-]`, and never inside code), and writes `<review folder>/Backlog Groom YYYY-MM-DD.md`. It prints a JSON summary. Nothing else in the vault is written.
2. Read the new note with the Read tool, then improve it with Edit, keeping every `<!-- backlog:... -->` marker exactly as written. Leave the front matter and the "How this review works" guide as they are.
   - **Bare to-dos.** For each `bareToFill` item in the JSON, replace `Add: _(fill in)_` on its line with the links and tags that place it: a `[[note]]` it plainly belongs to (the `candidates` are notes whose names appear in its words; use one only if it fits), and the facet tags it needs, usually one `area/` tag, plus `project/`, `with/` or `tool/` when they are clear. `noteTags` and `siblingTags` show how the note and its other to-dos are tagged. Only existing tags (look in `Tags/` or reuse tags the vault already uses); never invent one here. Write only `[[links]]` and `#tags` after `Add:`; anything else makes apply skip the line. If nothing clearly fits, leave the placeholder.
   - Add no lines of your own, remove nothing the script wrote, and don't tick anything. If you notice two to-dos that mean the same thing in different words, mention them in your message instead.
3. Tell the user, in a few lines: where the note is, the count of real open to-dos (the "Scanned" line), how many lines each section suggests, and the single most pressing item if one stands out (an overdue to-do with a near date). They tick what they want, editing any `Add:` text, and then run `/obsidian-vault:groom-backlog apply`. Mention once that the review note's own checkboxes show on Task Board unless a scan filter skips notes named `Backlog Groom`.

## `apply`: do the ticked items

1. Find the review note: the path given after `apply`, else the newest `Backlog Groom *.md` in the review folder (the script picks it when `--note` is left out). Read it.
2. Run `apply --note "<note>" --dry-run` with the same options. Show the user the plan in short: to-dos to tick done, to cancel, to link (with what is added), checklists to turn into bullets, copies to move to `.trash`, and anything skipped with why. The ticks are the user's yes, so go straight on unless the plan shows something they could not have expected from the note; then ask first.
3. Run `apply` without `--dry-run`. It edits only the ticked lines in place and stamps each applied review line `(applied YYYY-MM-DD)` so a second run skips it. A to-do that changed since the review is skipped, never guessed at.
4. Report what changed (counts, plus each copy moved and each skipped line with its reason). Then log one Completed bullet in today's daily note, tagged `#tool/obsidian` (plus `#tool/claude-code`), per the vault-upkeep rules.

## Rules

- Nothing in the user's notes changes until they tick a line and run `apply`. Unticked lines are never applied.
- Never delete a to-do line or a note. Done means `[x]` with a ✅ date; dropped means cancelled `[-]`; a checklist box becomes a plain bullet; an old copy moves to `.trash` in the vault, where Obsidian can restore it.
- Never edit `.obsidian/`, `Tags/`, `Scheduled Agents`, `Templates`, a ` (previous)` or ` (1)` copy, or a review note other than stamping its applied lines.
- Never move a copy whose original is missing; the note lists it under "For your information" for the user to decide.
- A note in a synced folder (Google Drive, OneDrive) is edited in place, once per apply, so no second copy appears.
- Suggested cadence: weekly or when the board feels noisy, or when the user asks. Defaults: a checklist is 3 or more open boxes in a row in a note under `30-Resources`, not under a heading like Maintenance, Next ideas, To Do, Tasks or Backlog (`--checklist-min`, `--resources-folder` change them).
