---
name: vault-upkeep
description: Knows the user's Obsidian vault (PARA folders, daily notes, project hub notes, tool and repo notes, tag pages, Task Board to-dos, personal and team chores) and how to keep it. Use before reading or writing anything in the vault, when logging what a session did or decided to today's daily note, when adding, moving or closing a to-do, when a session works in a git repo whose Tools page is missing or out of date, when a repo changes and its tool note should too, or when a note needs tags.
when_to_use: The user mentions their vault, Obsidian, daily note, to-do list, Kanban or Task Board; a session finishes meaningful work or reaches a decision worth recording; a Stop hook asks you to log work; a new project, repo or tag appears; the SessionStart or Stop hook says a repo's Tools page is missing or out of date.
argument-hint: "[what to log or update]"
---

# Keeping the Obsidian vault

The vault is the user's visual control plane: daily notes show what happened, project hub notes hold project plans and their to-dos, and the Task Board plugin turns every `- [ ]` line in the vault into a Kanban card. Sessions contribute so the user never has to retype what Claude Code already did.

The vault's location comes from the plugin settings and the SessionStart context ("Vault: ..."). If neither gives a path, ask the user once where their vault is and suggest they set `vault_path` in the plugin's settings (`/plugin`, then configure obsidian-vault). If they have no vault yet, or the SessionStart context says the vault folder is missing or empty, offer `/obsidian-vault:setup-vault`, which creates one with this layout (see [setting up a vault](#setting-up-a-vault)).

## Ground rules

1. **Read before you write.** Read every vault file with the Read tool in this session before you Edit or Write it, including today's daily note and a note you created a moment ago; Claude Code refuses an edit to a file it hasn't read. If an edit fails because the file changed (Obsidian or sync may have saved it), read it again and redo the edit. Edit the note in place. Never rewrite a whole note to change a line, never reorder or reword the user's own lines, and keep frontmatter keys you didn't add.
2. **Keep the formats exactly.** Follow [note formats](references/note-formats.md) and [daily notes](references/daily-notes.md) to the character: headings, emoji, frontmatter keys, wikilinks.
3. **Tag every entry** with facet tags from the registry (see [tags](references/tags.md)). Never invent a tag silently: reuse an existing one, or propose a new one as a tag page with `status: proposed` and tell the user.
4. **Write outcomes, not transcripts.** One past-tense bullet per thing done or decided, in plain words a person would write. No command output, file diffs, tool names of your own, or step-by-step narration.
5. **Keep secrets and other people's private details out.** No tokens, passwords, internal hostnames or customer data. Work happening on a work network stays at the level the user would put in a home note.
6. **Ask before destructive changes.** Don't delete, move or rename notes or folders, archive daily notes, or change Obsidian settings and plugin data (`.obsidian/`) unless the user asked.
7. **Plain Markdown files only.** Don't create notes outside the folders described here; use `00-Inbox` when nothing fits.

## When to write, and where

| What happened | Where it goes |
|---|---|
| Work finished or a decision made in this session | Bullet under `### ✅ Completed` in **today's** daily note |
| A loose to-do that belongs to no project | `- [ ]` under `### 📋 To Do` in today's daily note |
| A to-do for a project | The `## Steps` (or the note's existing to-do section) of that project's hub note in `10-Projects/` |
| A to-do tied to a device or tool | That device or tool note (devices use a `## Maintenance` section) |
| A to-do you finished | Tick it where it already lives (`- [x]`); don't copy it into the daily note's To Do |
| A to-do waiting on someone else | Keep it open, add `#waiting` (see [tasks](references/tasks.md)) |
| A repo gained a feature, release, or changed direction | That repo's tool note in `30-Resources/Tools/<repo>/readme.md`, and a Completed bullet in the daily note |
| The session works in a git repo with no Tools page, or the README changed since the page was updated | Create or refresh `30-Resources/Tools/<repo>/readme.md` from the README, once per session (see [repo pages](references/repo-notes.md)) |
| A new repo | A new tool note per [repo pages](references/repo-notes.md#creating-a-page) plus a line in `Code Projects Index.md` under the right theme |
| A new project | A folder and hub note in `10-Projects/` and a proposed `project/<name>` tag page |
| The user wants tag pages created, tags cleaned up, or tags shared with a team | Suggest `/obsidian-vault:groom-tags` (see [tags](references/tags.md#grooming)) |
| The user wants their to-dos or Task Board cleaned up, triaged or groomed | Suggest `/obsidian-vault:groom-backlog` (see [tasks](references/tasks.md#grooming)) |
| A recurring to-do with steps, shared with a team, or worth a who-did-it record | A chore note in the personal or team chores folder, run with the `chores` skill (see [chores](references/chores.md)); progress goes in a run note, never in the chore note |
| The user starts the day, or asks what chores are due | Suggest `/obsidian-vault:morning` |
| Sleep or wake details the user tells you | A Completed bullet in today's daily note, tagged `#area/health` |

Log at natural milestones (a commit, a finished feature, a decision, the end of the session), not after every edit. If several bullets would say the same thing, write one. When the session spans midnight, log to the note for the day the work happened.

## Logging a session (the usual flow)

1. Work out today's date in the user's local time and the note path `<vault>/<daily folder>/YYYY-MM-DD.md`.
2. If the note doesn't exist, create it from the [daily note format](references/daily-notes.md#creating-todays-note).
3. Read it with the Read tool before any edit, even if you just created it. Skip anything already logged (another session may have written it).
4. Add Completed bullets at the end of the Completed section, each ending in its tags. Replace a lone `- TBD` placeholder rather than writing under it.
5. Add or update to-dos where the table above says.
6. Update tool or project notes if the work changed them, then mention in one line what you logged.

For anything you are unsure about (which project, which tag, whether to log at all), prefer asking in one short question over guessing, and prefer not logging over logging noise.

## Setting up a vault

`/obsidian-vault:setup-vault` (the `setup-vault` skill) creates a new vault with the layout in [vault layout](references/vault-layout.md): the PARA folders, the daily notes folder and its template, the Tools folder with an empty Code Projects Index, the proposed tags folder, a `Start Here` note, and Obsidian's daily note and template settings. It confirms the folder with the user first and only writes to a folder that doesn't exist or is empty. Offer it when the user has no vault; when they say yes, load that skill and follow it. Never create vault folders by hand.

## References

- [Vault layout](references/vault-layout.md): folders and what lives where
- [Daily notes](references/daily-notes.md): format, placement, examples
- [Note formats](references/note-formats.md): project hub, tool and repo notes, device notes, tag pages
- [Repo pages](references/repo-notes.md): a Tools page for every git repo, created and refreshed from its README
- [Tags](references/tags.md): facets, registry, proposing a tag, grooming
- [Tasks](references/tasks.md): Task Board statuses, dates, recurrence, `#waiting`
- [Chores](references/chores.md): recurring to-dos in the personal and team chores folders, their run notes, claims and the team to-do list
