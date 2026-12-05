# Tasks and the Task Board

Every Markdown checkbox in the vault is a task. The Task Board plugin collects them into Kanban boards, so where a task lives decides which note owns it, and its status, tags and dates decide where it shows on the boards.

## Status markers

| Marker | Status | Board column |
|---|---|---|
| `- [ ]` | To do | Backlogs |
| `- [<]` | Ready to start | Ready to start |
| `- [/]` | In progress | In Progress |
| `- [?]` | In review | In Review |
| `- [x]` | Done | Completed |
| `- [X]` | Completed | Completed |
| `- [-]` | Cancelled | Cancelled |

Use `- [ ]` for new tasks. Move a task's marker when the user or the session's work moves it (for example `[/]` while you are building it in this session, `[x]` when done). Never delete a finished task; tick it.

## Tag-based columns

These tags place a task in a column on the tag-based board. Add them only when they are true:

- `#important`: the user said it matters most
- `#wip`: actively being worked on
- `#review`: waiting for the user's review (for example an open pull request)
- `#waiting`: blocked on someone else's reply or action. Keep the task open, say who or what it waits on in the text, and remove the tag when it unblocks.

## Dates, priority and recurrence

Task Board reads Tasks-plugin emoji fields after the text, with dates as `YYYY-MM-DD`:

| Field | Syntax |
|---|---|
| Due | `📅 2026-12-01` |
| Scheduled | `⏳ 2026-12-01` |
| Start | `🛫 2026-12-01` |
| Done | `✅ 2026-12-01` |
| Priority | `⏫` high, `🔼` medium, `🔽` low |
| Recurrence | `🔁 every week when done`, `🔁 every month when done`, `🔁 every 3 months when done` |

A `🔁` to-do is fine for a reminder only you act on. A recurring job with steps, one a teammate might do, or one you want a who-did-it record for, is a chore instead (see [chores](chores.md)).

The time-based board sorts by due date (Overdue, Today, Tomorrow, Future), so add a due date only when there is a real deadline. Put tags before the emoji fields:

```markdown
- [ ] Renew the domain #area/home #tool/example-registrar 📅 2026-12-15
- [/] Wire the Stop hook to the vault plugin #tool/claude-code #wip
- [ ] Ask the vendor for the renewal quote, sent Nov 24 #area/work #with/vendor #waiting
- [ ] Lubricate the deck 🔁 every 3 months when done
```

## Where a task belongs

- Loose, day-scoped to-dos: today's daily note, `### 📋 To Do`.
- Project to-dos: the project's hub note. If the user mentions a project task in passing, add it to the hub note, not the daily note.
- Device or tool upkeep: that device's `## Maintenance` section or that tool note's `## Next ideas`.
- If the same task already exists anywhere in the vault, update that line instead of adding a second one. Search for a few distinctive words of the task before adding it.

## Grooming

Backlogs drift: to-dos get done and ticked in one note but stay open in another, the same to-do lands in a daily note and a hub note, due dates pass, and quick captures go in with no link or tag. `/obsidian-vault:groom-backlog` (the `groom-backlog` skill) finds these, writes a dated review note with a checkbox per suggestion, and applies only the ticked ones with `/obsidian-vault:groom-backlog apply`. Suggest it when the user asks to clean up, triage or groom their to-dos or Task Board; don't run it unasked.
