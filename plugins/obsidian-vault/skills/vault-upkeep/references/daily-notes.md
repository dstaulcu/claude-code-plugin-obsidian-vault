# Daily notes

One note per day at `<vault>/<daily folder>/YYYY-MM-DD.md` (default folder `Daily Notes`). The note is a log of what happened plus the day's loose to-dos.

## Format

```markdown
---
tags:
date: 2026-11-27
week: "[[2026-W48]]"
---
### ✅ Completed
- Shipped the export fix and tagged v1.4.2. #tool/github #project/example-project
- Decided to keep the on-prem build on the old proxy until the audit lands. #area/work
- Asleep around 10 PM. #area/health
### 📋 To Do
- [ ] Write release notes for v1.4.2 #project/example-project
- [ ] Ask the vendor for the renewal quote #area/work #with/vendor #waiting
```

Exact rules:

- Frontmatter keys in this order: `tags` (left empty; tags go inline on bullets), `date` (YYYY-MM-DD), `week` (ISO week as a quoted wikilink, `"[[GGGG-Www]]"`, e.g. `"[[2026-W01]]"`; the ISO year can differ from the calendar year around New Year).
- Exactly two sections, level-3 headings, with their emoji: `### ✅ Completed` then `### 📋 To Do`. No blank line is required between a heading and its bullets.
- **Completed**: plain `- ` bullets, past tense, one outcome or decision per bullet, each ending with one or more facet tags. Sub-bullets (indented `  - `) are fine for detail under one item.
- **To Do**: Task Board checkboxes (`- [ ]`, see [tasks](tasks.md)), each ending with tags. Only loose, day-scoped to-dos go here; project to-dos live in the project's hub note.
- The template puts `- TBD` under each heading. Replace it with the first real entry; leave it if you add nothing to that section.
- Append new bullets at the end of their section. Don't reorder or reword what is already there.

## Creating today's note

If the note doesn't exist, create it with the frontmatter above and both headings, each followed by `- TBD`, then replace the placeholder you are filling. Use the user's local date, not UTC.

Carry-over: when creating a new note, don't copy yesterday's open to-dos unless the user asks; they still show on the Task Board from yesterday's note.

## What to log

Log:
- features built, bugs fixed, releases, merged or opened pull requests (name the repo and what changed for a user)
- decisions and their one-line reason
- things learned that change what the user will do next
- setup changes to tools the user relies on
- bedtime, wake time and a sleep score when the user tells you (as `Asleep around 10 PM. #area/health`)

Don't log:
- routine reads, searches, failed attempts that led nowhere, or "ran the tests"
- anything already logged today
- secrets, internal hostnames, customer or colleague private details

Good bullet: `- Added a Stop hook to the vault plugin that nudges sessions to log unlogged work. #tool/claude-code #tool/obsidian`
Too much: `- Edited stop-nudge.ps1 lines 40-80, ran claude plugin validate, it passed, then pushed.`
