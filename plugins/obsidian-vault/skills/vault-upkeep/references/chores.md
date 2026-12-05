# Chores

A chore is a to-do that comes back on a schedule and that someone has to take on each time: water the plants, check last night's backups, write the weekly report. Chores live in two places:

| Where | Setting | Default |
|---|---|---|
| Your vault | `chores_folder` | `20-Areas/Chores` |
| The team vault (for example on a shared drive) | `team_vault_path`, `team_chores_folder` | `Chores` |

The SessionStart context names both, and gives the "Chores options:" line the chores script takes. The `chores` skill finds, claims, runs, logs and finishes them; `/obsidian-vault:morning` walks them at the start of the day.

A plain recurring reminder that only you ever do, with no steps and nothing to coordinate, can stay a Task Board to-do with `🔁` (see [tasks](tasks.md)). Make it a chore when it has steps worth writing down, when a teammate might do it, when it depends on another chore or needs a plugin, or when you want a record of who did it and when.

## A chore definition

One note per chore, named for the chore (`Check the backups.md`). The note name is the chore's name. Write it for a teammate who has never done it: good instructions matter more than exact fields. Claude reads the fields below from the front matter, or from a body line such as `Recurrence: weekly`, `Depends on: [[Check the backups]]` or the words "usually takes 20 minutes".

```markdown
---
recurrence: every week on friday
duration: 45 minutes
depends_on: ["[[Check the backups]]"]
plugins: ["report-kit@team-tools"]
tags: [area/work, with/team]
---
# Weekly report

Usually takes 45 minutes. Pulls the week's numbers into the status report and sends it to the team channel.

## Steps
1. Open last week's report and copy it.
2. Run the report-kit summary for this week.
3. Fill in the three highlights and anything blocked.
4. Post the link in the team channel.

## Done when
The report is posted and linked from the team home note.

## Notes
Ask the team lead if a number looks wrong; don't guess.
```

| Field | Values | What it does |
|---|---|---|
| `recurrence` | `daily`, `weekdays`, `every 3 days`, `weekly` (Mondays), `every week on friday`, `every friday`, `every 2 weeks on tuesday`, `monthly` (the 1st), `every month on the 15th`, `every 3 months`, `yearly` | The chore is due once per cycle. A cycle that wasn't finished stays due until the next one starts. Without it the chore is never offered (`needs-attention`). |
| `duration` | `15`, `20 minutes`, `1h 30m` | How long it usually takes. Used to fit chores into the time you have, to ask whether you can stay online that long, and to tell when a claim went stale. Without it, 30 minutes. |
| `depends_on` | `["[[Other chore]]"]` | Offered only once each of these chores has a finished run in its current cycle. A chore in the other vault can be named too. |
| `plugins` | `["name@marketplace"]` | Claude Code plugins the chore needs, usually from the team's plugin marketplace (`team_marketplace`). Not offered to someone who doesn't have them; they're told how to install them. |
| `start` | `2026-01-05` | Where `every N days/weeks/months` and `yearly` cycles count from. |
| `tags` | facet tags | As on any note (see [tags](tags.md)); a chore's tags go on the daily note bullet when it's finished. A team chore can carry its team's tag (`team/<name>`); the team's tag page names its organization, so no `org/` tag is needed. Chores work on plain tags alone; nothing about claiming or offering depends on the team or org. |
| `description` | one line | Optional; otherwise the first paragraph is the description. |

Write steps as a numbered list, never as checkboxes: every checkbox in a vault is a Task Board card, and a chore's steps would show on everyone's board. An `About chores.md` note with `type: chores-guide` in the folder (the chores script's `init` writes one) explains all this to teammates and isn't a chore.

## Runs

A chore definition never records whether it was done. Each time someone takes a chore, the chores script writes a **run note**:

```
<chores folder>/Runs/<chore>/<date>-<who>.md
```

```markdown
---
chore: "[[Chores/Check the backups|Check the backups]]"
cycle: 2026-12-05
claimed_by: dave
claimed_at: 2026-12-05T09:05:12-05:00
estimate_minutes: 15
online_until: 09:20
---
# Check the backups, 2026-12-05 (dave)

A run of [[Chores/Check the backups|Check the backups]] for the cycle that started 2026-12-05. Only dave writes in this note, ...

## Log
- 2026-12-05 09:05 claimed: usually takes 15 minutes; online until 09:20
- 2026-12-05 09:12 step: report opened, two jobs amber
- 2026-12-05 09:19 finished: re-ran the two amber jobs, all green
```

- **One writer.** Only the person who claimed the run writes in it, and only by adding log lines at the end. Nobody edits a shared file to take or finish a chore, so a team vault on a shared drive or a synced folder doesn't get locks or conflicted copies.
- **Log events:** `claimed`, `step`, `note`, `finished`, `released` (passed on before finishing), `superseded` (lost a claim collision). The last of `finished`, `released` and `superseded` decides the run's status; with none, it's open.
- **Claiming** re-reads the runs folder first and doesn't claim if the cycle is finished or someone else's claim is live. After writing the run note it reads the runs again: if two claims crossed, the earliest `claimed_at` wins and the later claimant's run gets a `superseded` line. The same check runs before every log line, since a teammate's note can arrive late through sync.
- **Stale claims.** An open run with no log line for longer than its estimate plus the stale margin (`chore_stale_minutes`, default 30) is stale: the chore is offered to the team again. A step logged in time keeps a claim live. If someone claims a stale chore, the earlier run is taken over: its owner can still record `finished` if they did it, but writes nothing else there.
- **History.** Finished runs are the record of who did what and when. Leave run notes where they are; never edit or delete one, yours or a teammate's.

## Team to-do list

The team's to-do list is one note in the team vault (`team_todo_note`, default `Team To Do.md`), with Task Board checkboxes like any other to-do. Taking one marks it `[/]` with your name and the date, in one line edit, and only if the line hasn't changed since it was read. Tick it when it's done, as [tasks](tasks.md) says.
