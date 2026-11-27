# claude-code-plugin-obsidian-vault

A Claude Code plugin that teaches every session how your Obsidian vault is organized and how you like it kept, so the work a session does ends up in your daily note, your to-dos land in the right notes, and repo notes stay current, without you retyping anything.

It is built for a PARA-style vault with daily notes, project hub notes, a tool note per code repo, a shared tag registry (facet tags such as `area/`, `project/`, `tool/`) and the Task Board plugin. Install it once at user scope and it works in every project.

## What's inside

```
.claude-plugin/marketplace.json          this repo is its own marketplace: obsidian-vault-tools
plugins/obsidian-vault/
  .claude-plugin/plugin.json             manifest and settings (vault path, folders, nudge on/off)
  skills/vault-upkeep/SKILL.md           the vault's rules: what to write, where, and when
  skills/vault-upkeep/references/        layout, daily notes, note formats, tags, tasks
  skills/log-session/SKILL.md            /obsidian-vault:log-session, log this session on demand
  hooks/hooks.json                       SessionStart and Stop hooks
  hooks/scripts/*.ps1                    the hook scripts (Windows PowerShell 5.1)
tests/Test-Hooks.ps1                     self-test for the hooks
scripts/validate.ps1, validate.sh        claude plugin validate --strict
```

- **`vault-upkeep` skill.** Claude loads it whenever it is about to read or write the vault, log work, or add a to-do. It describes the folders, the exact daily note format (`### ✅ Completed` / `### 📋 To Do`, ISO week link), project hub and tool note formats, tag facets and how to propose a new tag, and Task Board statuses, dates and `#waiting`.
- **`/obsidian-vault:log-session`.** Run it to log the current session right away. With no arguments it skips a session that did nothing worth logging. Any argument logs the session regardless and is used as its gist, for example `/obsidian-vault:log-session tried the new vault plugin` or `/obsidian-vault:log-session log this anyway`.
- **SessionStart hook.** Tells each session where the vault is and which file is today's daily note, and points it at the skill. It prints nothing when no vault is set.
- **Stop hook (the nudge).** When a session has edited files outside the vault or made commits, and nothing has been written to a daily note since, Claude is asked once to log the work before it stops. It stays quiet for small changes (under 3 points: an edit is 1, a commit is 3), never fires twice in a row, waits 90 minutes before asking again in the same session, and can be switched off. If the work isn't worth logging, Claude just finishes.

The plugin only describes the vault's structure. Nothing personal is stored in this repo; your vault path lives in your own Claude Code settings.

## Install (user scope, all projects)

The repo is private, so Claude Code needs git access to it (for example `gh auth login`), or install from your local clone.

From your local clone (simplest):

```powershell
claude plugin marketplace add C:\code\claude-code-plugin-obsidian-vault
claude plugin install obsidian-vault@obsidian-vault-tools --scope user
```

From GitHub:

```powershell
claude plugin marketplace add dstaulcu/claude-code-plugin-obsidian-vault
claude plugin install obsidian-vault@obsidian-vault-tools --scope user
```

Claude Code asks for the plugin's settings when the plugin is enabled. To change them later, open `/plugin` in a session, pick **obsidian-vault**, and configure it.

| Setting | Default | What it does |
|---|---|---|
| `vault_path` | empty | Full path to the vault folder (the one holding `.obsidian`). Empty turns both hooks off; the skills still work if you tell Claude where the vault is. |
| `daily_notes_folder` | `Daily Notes` | Folder in the vault for `YYYY-MM-DD.md` notes. |
| `proposed_tags_folder` | `Tags/example-org/example-component` | Where a session writes a proposed tag page (`<folder>/<facet>/<name>.md`, `status: proposed`). |
| `end_of_session_nudge` | on | The Stop hook's nudge to log unlogged work. |

To update after a new commit: `claude plugin marketplace update obsidian-vault-tools`, then `claude plugin update obsidian-vault@obsidian-vault-tools`. The version in `plugin.json` must change for an update to reach you.

To turn it off for a while: `claude plugin disable obsidian-vault@obsidian-vault-tools`.

## Requirements

- Claude Code with plugin `userConfig` support (2.1.x).
- Windows with Windows PowerShell 5.1 (`powershell.exe`) for the hooks. The hooks run it directly, so Git Bash is not needed. On macOS or Linux the skills work, but the hooks need porting.
- The vault as plain files on disk (a Google Drive, OneDrive or Obsidian Sync folder is fine).

## Check it

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File tests\Test-Hooks.ps1   # hook self-test in a throwaway vault under %TEMP%
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\validate.ps1   # claude plugin validate --strict
```

Set `OBSIDIAN_VAULT_PLUGIN_DEBUG=1` to have the Stop hook write a one-line decision log to its data folder (`~\.claude\plugins\data\...\debug.log`).

## How sessions write to the vault

The skill's rules, in short:

- Read before writing, edit in place, never rewrite or reorder your own lines.
- One past-tense bullet per outcome or decision, each ending in facet tags; no command output or narration.
- Loose to-dos go in today's daily note; project to-dos go in the project's hub note; finished ones get ticked where they live.
- A repo change worth noticing updates `30-Resources/Tools/<repo>/readme.md`; a new repo also gets a line in the Code Projects Index.
- Never invent a tag silently: reuse one, or write a proposed tag page and say so.
- No secrets, no deleting or moving notes, no `.obsidian/` changes unless asked.
