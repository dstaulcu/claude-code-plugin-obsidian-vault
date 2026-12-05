# claude-code-plugin-obsidian-vault

A Claude Code plugin that teaches every session how your Obsidian vault is organized and how you like it kept, so the work a session does ends up in your daily note, your to-dos land in the right notes, and every git repo you work in has a current page in your Tools folder, without you retyping anything.

It is built for a PARA-style vault with daily notes, project hub notes, a tool note per code repo, a shared tag registry (facet tags such as `area/`, `project/`, `tool/`) and the Task Board plugin, plus, if your team shares one, a team vault for team chores and a team to-do list. Install it once at user scope and it works in every project. No vault yet? [`/obsidian-vault:setup-vault`](#no-vault-yet) creates one with that layout.

## What's inside

```
.claude-plugin/marketplace.json          this repo is its own marketplace: obsidian-vault-tools
plugins/obsidian-vault/
  .claude-plugin/plugin.json             manifest and settings (vault path, folders, nudge on/off)
  skills/vault-upkeep/SKILL.md           the vault's rules: what to write, where, and when
  skills/vault-upkeep/references/        layout, daily notes, note formats, repo pages, tags, tasks
  skills/log-session/SKILL.md            /obsidian-vault:log-session, log this session on demand
  skills/groom-tags/SKILL.md             /obsidian-vault:groom-tags, reconcile your tags with tag pages and the registry
  skills/groom-backlog/SKILL.md          /obsidian-vault:groom-backlog, clean up the to-dos on your Task Board
  skills/setup-vault/SKILL.md            /obsidian-vault:setup-vault, create a new vault with this layout
  skills/chores/SKILL.md                 /obsidian-vault:chores, find, claim, run, log and finish a chore
  skills/morning/SKILL.md                /obsidian-vault:morning, walk today's personal and team chores and the team to-do list
  scripts/tag-groom.mjs                  the tag grooming script (Node.js 18+, no dependencies)
  scripts/backlog-groom.mjs              the backlog grooming script (Node.js 18+, uses tag-groom.mjs)
  scripts/vault-setup.mjs                the vault setup script (Node.js 18+, uses tag-groom.mjs)
  scripts/chores.mjs                     the chores script: cycles, run notes, claims, collisions, staleness (Node.js 18+)
  data/recommended-plugins.json          community plugins vault setup suggests and can install
  hooks/hooks.json                       SessionStart and Stop hooks
  hooks/scripts/*.ps1                    the hook scripts (Windows PowerShell 5.1)
tests/Test-Hooks.ps1                     self-test for the hooks
tests/tag-groom.test.mjs                 tests for the tag grooming script (node --test)
tests/backlog-groom.test.mjs             tests for the backlog grooming script (node --test)
tests/vault-setup.test.mjs               tests for the vault setup script (node --test)
tests/chores.test.mjs                    tests for the chores script (node --test)
scripts/validate.ps1, validate.sh        claude plugin validate --strict
```

- **`vault-upkeep` skill.** Claude loads it whenever it is about to read or write the vault, log work, or add a to-do. It describes the folders, the exact daily note format (`### ✅ Completed` / `### 📋 To Do`, ISO week link), project hub and tool note formats, tag facets and how to propose a new tag, and Task Board statuses, dates and `#waiting`.
- **`/obsidian-vault:log-session`.** Run it to log the current session right away. With no arguments it skips a session that did nothing worth logging. Any argument logs the session regardless and is used as its gist, for example `/obsidian-vault:log-session tried the new vault plugin` or `/obsidian-vault:log-session log this anyway`.
- **`/obsidian-vault:groom-tags`.** Tag reconciliation with a review step. See [Tag grooming](#tag-grooming).
- **`/obsidian-vault:groom-backlog`.** To-do clean-up with a review step. See [Backlog grooming](#backlog-grooming).
- **`/obsidian-vault:setup-vault`.** Creates a new vault with the layout the plugin expects, for someone who doesn't have one. See [No vault yet?](#no-vault-yet).
- **`/obsidian-vault:chores` and `/obsidian-vault:morning`.** Recurring to-dos kept as plain notes in your vault and in a shared team vault, claimed and run one at a time, with a run note per time a chore is done so teammates never edit the same file. `/obsidian-vault:morning` walks your chores, then the team's chores and to-do list. See [Chores](#chores).
- **SessionStart hook.** Tells each session where the vault is and which file is today's daily note, and points it at the skill. It also names the chores folders and, in the first session of the day, offers `/obsidian-vault:morning` once. When the session runs in a git repo, it also names the repo's Tools page and says whether it is missing or out of date (see below). When there is no vault to work with, it points the session at `/obsidian-vault:setup-vault` instead (see [No vault yet?](#no-vault-yet)).
- **Stop hook (the nudge).** When a session has edited files outside the vault or made commits, and nothing has been written to a daily note since, Claude is asked once to log the work before it stops. It stays quiet for small changes (under 3 points: an edit is 1, a commit is 3), never fires twice in a row, waits 90 minutes before asking again in the same session, and can be switched off. If the work isn't worth logging, Claude just finishes. The same hook asks once per session about the repo's Tools page (see below).
- **Repo pages.** Every git repo your sessions work in gets a README-style page in the vault's Tools folder (`30-Resources/Tools/<repo>/readme.md`): what it is, what it does, how to install and use it, where it lives, plus your own ideas and history. The hooks find the page by its `repo:` frontmatter (or the folder name), and the session creates it from the repo's README if it is missing, or refreshes its summary if the README changed after the page's `updated:` date, adding a dated `## Log` line when something meaningful changed. Your own sections are never rewritten. It happens once per session, and you can opt out per repo or entirely (see [Repo pages](#repo-pages)).

The plugin only describes the vault's structure. Nothing personal is stored in this repo; your vault path lives in your own Claude Code settings.

## Install (user scope, all projects)

The repo is public, so you can install straight from GitHub, or from your local clone.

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
| `vault_path` | empty | Full path to the vault folder (the one holding `.obsidian`). Empty turns both hooks off (after a one-time pointer to `/obsidian-vault:setup-vault`); the skills still work if you tell Claude where the vault is. |
| `daily_notes_folder` | `Daily Notes` | Folder in the vault for `YYYY-MM-DD.md` notes. |
| `proposed_tags_folder` | `Tags/_local` | Where a session or tag grooming writes a proposed tag page (`<folder>/<facet>/<name>.md`, `status: proposed`, `owner: local`). Kept apart from the folders Tag Registry Client imports into. |
| `tools_folder` | `30-Resources/Tools` | Folder in the vault with one page per repo and `Code Projects Index.md`. |
| `tag_review_folder` | `00-Inbox/Tag Reviews` | Where `/obsidian-vault:groom-tags` writes its dated review notes. |
| `backlog_review_folder` | `00-Inbox/Backlog Grooms` | Where `/obsidian-vault:groom-backlog` writes its dated review notes. Before 0.7.1 the default was `00-Inbox`. |
| `plugin_list` | empty | Full path to your own copy of `data/recommended-plugins.json`, for example one with your internal GitHub's addresses. `/obsidian-vault:setup-vault` suggests and installs the plugins it lists. Empty uses the built-in list. See [Obsidian plugins in a new vault](#obsidian-plugins-in-a-new-vault). |
| `tag_registry` | empty | Registry repo URL (`https://github.com/<owner>/<repo>`), a `registry.json` URL, or a local folder holding `registry.json`. Empty uses the Tag Registry Client plugin's https sources, then the registry pages already imported into the vault. |
| `tag_registry_clone` | empty | A local git clone of the registry. Tag grooming writes team proposals into it; empty turns proposals off. |
| `chores_folder` | `20-Areas/Chores` | Folder in your vault with your personal chore notes, and their run notes in `Runs`. See [Chores](#chores). |
| `team_vault_path` | empty | Full path to a vault your team shares, for example on a shared drive, for team chores and the team to-do list. Empty means no team chores. |
| `team_chores_folder` | `Chores` | Folder in the team vault with the team's chore notes and run notes. |
| `team_todo_note` | `Team To Do.md` | The team's to-do list in the team vault, which `/obsidian-vault:morning` walks after the team chores. Empty skips it. |
| `team_marketplace` | empty | Your team's Claude Code plugin marketplace (`owner/repo`, git URL or folder). A teammate missing a plugin a chore needs is told to add it and install the plugin from it. |
| `chore_member_name` | empty | Your name in chore run notes, so the team sees who did what. Empty uses your Windows user name. |
| `chore_stale_minutes` | 30 | Minutes past a chore's usual duration, with no update in its run note, before a claim counts as stale and the chore is offered again. |
| `end_of_session_nudge` | on | The Stop hook's nudge to log unlogged work. |
| `repo_tool_pages` | on | Report the session's git repo and its Tools page, and ask once per session to create or refresh it. |

To update after a new commit: `claude plugin marketplace update obsidian-vault-tools`, then `claude plugin update obsidian-vault@obsidian-vault-tools`. The version in `plugin.json` must change for an update to reach you. If you installed from your local clone, `git pull` in the clone first. After updating to 0.8.0, open `/plugin`, pick **obsidian-vault**, and set the chore settings you want (all optional; a team vault needs `team_vault_path`), then start a new session. After updating to 0.7.2, nothing needs changing; new vaults also offer Tag Registry Client. After updating to 0.7.1, new backlog grooms go in `00-Inbox/Backlog Grooms` unless you set `backlog_review_folder`; a groom already waiting in `00-Inbox` can still be applied, and older ones can stay where they are or be moved by hand. Nothing needs changing after updating to 0.7.0 unless you want plugins from an internal GitHub (see [Obsidian plugins in a new vault](#obsidian-plugins-in-a-new-vault)). Nothing needs changing after updating to 0.6.0. After updating to 0.5.0, start a new session so the SessionStart context names the backlog review folder. After updating to 0.3.0, open `/plugin`, pick **obsidian-vault**, and fill in the new tag settings if you want them (all are optional). If `proposed_tags_folder` still shows the old placeholder `Tags/example-org/example-component`, change it to `Tags/_local` (the new default). Then start a new session so the SessionStart context picks them up.

To turn it off for a while: `claude plugin disable obsidian-vault@obsidian-vault-tools`.

## Requirements

- Claude Code with plugin `userConfig` support (2.1.x).
- Node.js 18 or later on `PATH` for `/obsidian-vault:groom-tags`, `/obsidian-vault:groom-backlog`, `/obsidian-vault:setup-vault`, `/obsidian-vault:chores` and `/obsidian-vault:morning` (nothing else needs it).
- Windows with Windows PowerShell 5.1 (`powershell.exe`) for the hooks. The hooks run it directly, so Git Bash is not needed. On macOS or Linux the skills work, but the hooks need porting.
- The vault as plain files on disk (a Google Drive, OneDrive or Obsidian Sync folder is fine).

## Check it

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File tests\Test-Hooks.ps1   # hook self-test in a throwaway vault under %TEMP%
node --test tests\tag-groom.test.mjs tests\backlog-groom.test.mjs tests\vault-setup.test.mjs tests\chores.test.mjs   # script tests in a throwaway vault
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\validate.ps1   # claude plugin validate --strict
```

Set `OBSIDIAN_VAULT_PLUGIN_DEBUG=1` to have the Stop hook write a one-line decision log to its data folder (`~\.claude\plugins\data\...\debug.log`).

## No vault yet?

`/obsidian-vault:setup-vault` creates a new Obsidian vault laid out the way the plugin expects, so a teammate without a vault can start in one command.

1. Run `/obsidian-vault:setup-vault`, optionally with a folder (`/obsidian-vault:setup-vault C:\Users\me\Documents\Obsidian\Work`). Without one, Claude suggests `Documents\Obsidian\<name>` and asks what to call the vault.
2. Claude checks the folder and shows you what it will create there. Nothing is written until you say yes.
3. It creates:

| What | Where |
|---|---|
| PARA folders | `00-Inbox`, `10-Projects`, `20-Areas`, `30-Resources` (with `Prompts`), `40-Archive` |
| Daily notes | the `daily_notes_folder` (`Daily Notes`), and `Templates/Daily.md` in the plugin's daily note format |
| Repo pages | the `tools_folder` (`30-Resources/Tools`) with an empty `Code Projects Index.md` |
| Review notes | the `tag_review_folder` (`00-Inbox/Tag Reviews`) and the `backlog_review_folder` (`00-Inbox/Backlog Grooms`), where the groom skills write their dated notes |
| Tags | `Tags/` and the `proposed_tags_folder` (`Tags/_local`) with a folder per facet (`area`, `with`, `objective`, `project`, `technique`, `tool`) |
| Templates | `Templates/Project.md` and `Templates/Tool.md` in the plugin's note formats |
| Obsidian settings | `.obsidian/daily-notes.json` (daily notes folder, `YYYY-MM-DD`, the Daily template), `templates.json` (the `Templates` folder) and `app.json` (new notes go in `00-Inbox`) |
| A guide | `Start Here.md`: the folders, the tag facets, the next steps and the recommended community plugins |
| Plugins you pick | `.obsidian/plugins/<id>/` and `.obsidian/community-plugins.json` (see below) |

4. Open the folder in Obsidian (**Open folder as vault**), set `vault_path` to it in `/plugin`, and start a new session. If you picked plugins, Obsidian asks whether to trust the vault's plugins first.

It only ever writes to a folder that doesn't exist yet or is completely empty (hidden files count), never inside another vault, and never overwrites a file. Nothing personal goes in: no daily note, projects or tags of your own.

When `vault_path` is empty, the SessionStart hook mentions `/obsidian-vault:setup-vault` once, on the first session after you install the plugin, and then stays silent. When `vault_path` names a folder that doesn't exist or is empty, it mentions it every session until there's a vault there, and the Stop hook stays quiet, so no session writes a daily note into that folder first.

The script can also be run on its own: `node plugins/obsidian-vault/scripts/vault-setup.mjs check --path "<folder>"`, then `create --path "<folder>" --dry-run`, then `create --path "<folder>"`.

### Obsidian plugins in a new vault

Setup handles community plugins two ways:

- **Suggest (always).** `Start Here.md` has a Community plugins table with every recommended plugin, what it's for, and a link (`obsidian://show-plugin?id=<id>`) that opens its page in Obsidian's plugin browser, where you choose Install and Enable. Those links need the internet.
- **Pre-install (only the ones you pick).** Claude asks which recommended plugins to install and where from. For each one you pick, setup downloads that plugin's pinned release (`manifest.json`, `main.js`, and `styles.css` if the release has one) from `<repo>/releases/download/<version>/`, checks the manifest's id and version, writes it to `.obsidian/plugins/<id>/`, and lists it in `.obsidian/community-plugins.json` so it's turned on. Obsidian still asks you to trust the vault's plugins the first time you open it, so nothing runs until you choose **Trust author and enable plugins**. Everything is downloaded before anything is written, so a failed download leaves no half-made vault. `--plugins none` (the default) installs nothing.

The recommended list is [`plugins/obsidian-vault/data/recommended-plugins.json`](plugins/obsidian-vault/data/recommended-plugins.json):

| Plugin | Version | Public repo |
|---|---|---|
| Task Board (`task-board`) | 1.10.13 | [tu2-atmanand/Task-Board](https://github.com/tu2-atmanand/Task-Board) |
| Smart Composer (`smart-composer`) | 1.2.9 | [glowingjade/obsidian-smart-composer](https://github.com/glowingjade/obsidian-smart-composer) |
| Tag Registry Client (`tag-registry-client`) | 0.1.2 | [dstaulcu/obsidian-tag-registry-client](https://github.com/dstaulcu/obsidian-tag-registry-client) |

Each entry has an `id`, `name`, `why` (shown in Start Here), a pinned `version` (optionally a `tag` when the release tag differs), and `repos.public` / `repos.internal`. To add a plugin, take its `id` and repo from Obsidian's [community-plugins.json](https://github.com/obsidianmd/obsidian-releases/blob/master/community-plugins.json) (or, for a plugin that isn't listed there, from its own repo) and its version from the `manifest.json` of its latest release. Setup downloads straight from the repo's releases, so a plugin doesn't need to be in Obsidian's community list to be installed. Mark one that isn't listed with `"pluginBrowser": false` so its Start Here link opens its GitHub release page instead of Obsidian's plugin browser, as Tag Registry Client is. To move to a newer version, change `version`.

#### Internal network (internal GitHub)

On a network without the internet, the suggest links won't open, so install the plugins during setup from an internal GitHub (GitHub Enterprise) that mirrors their releases. Pick **internal GitHub** when Claude asks where plugins come from (`--plugin-source internal`).

**Replace the placeholders first.** The built-in list's `repos.internal` addresses are placeholders on the host `github.internal.example`, such as `https://github.internal.example/obsidian-plugins/Task-Board`, and setup refuses to download from them. To set your real addresses:

1. Copy `plugins/obsidian-vault/data/recommended-plugins.json` somewhere outside the plugin folder, for example `%USERPROFILE%\Documents\obsidian-plugins.json`. (Plugin updates replace the built-in file, so edits there don't last.)
2. In the copy, replace each `repos.internal` address with the repo's address on your internal GitHub, such as `https://github.mycorp.local/obsidian-mirrors/Task-Board`. The mirror needs a release tagged with the same version, holding the same `manifest.json`, `main.js` and `styles.css`. Leave `placeholderHost` as it is; it only marks addresses that still need replacing.
3. In Claude Code, open `/plugin`, pick **obsidian-vault**, and set **Recommended plugins list** (`plugin_list`) to the copy's full path. Start a new session; setup picks the copy up from the SessionStart context (`--plugin-list`).

Downloads use Node's built-in `fetch` with no sign-in, so the mirror's release files must be readable without one. If your network needs a proxy, Node 24 and later use `HTTPS_PROXY` when `NODE_USE_ENV_PROXY=1` is set. If your internal GitHub uses your organization's own certificate, set `NODE_EXTRA_CA_CERTS` to that certificate's file. A failed download stops setup with the reason, and nothing is written.

## Repo pages

When a session starts in a git repo, the SessionStart hook looks for that repo's page in the Tools folder:

1. A note in the Tools folder (top level or one folder down) whose `repo:` frontmatter names the same remote as `origin` (https, ssh and `owner/name` forms all match, case-insensitively).
2. Otherwise `<Tools>/<repo-name>/readme.md`, as long as it doesn't name a different repo.

It then tells the session one of:

| State | Meaning | What the session does |
|---|---|---|
| missing | No page yet | Creates it from the README (purpose, what it does, install and use, a link to the remote and its default branch, tags) and adds it to the Code Projects Index |
| out of date | The README's last commit is newer than the page's `updated:` date | Refreshes the summary sections, bumps `updated`, adds a `## Log` line if something meaningful changed |
| current | Page is up to date | Nothing, beyond the usual notes when the repo changes |
| no link | An existing page doesn't link the remote in its body (only in `repo:`) | Adds `Repo: [owner/name](https://host/owner/name)` under the title, or turns an existing `` Repo: `owner/name` `` mention into the link; a one-line edit |

The link is the `origin` remote turned into its https web address (ssh, credentials, ports and `.git` removed). A repo without a hosted remote gets no link.

The Stop hook asks once per session if the page is still missing, out of date or without a link and nothing in the Tools folder was written. Nothing is checked or said when:

- `repo_tool_pages` is off,
- the repo is listed under `## Not documented` in the Code Projects Index (write it as `` `repo-name` ``),
- the page has `readme_sync: off` in its frontmatter (the page is kept, never refreshed),
- the repo is the vault itself, or the session isn't in a git repo.

The hooks need `git` on PATH; without it they skip the repo check.

## Tag grooming

Tags pile up faster than tag pages: sessions and you add tags as you work, a facet gets misspelled (`tools/` for `tool/`), and some tags turn out to be worth sharing with your team. Grooming catches the vault up, with you reviewing every change.

1. **`/obsidian-vault:groom-tags`** scans the vault (not `Tags/`, the review folder, `Templates`, `Scheduled Agents`, or ` (previous)` / ` (1)` copies), compares each tag in use with the tag pages in the vault and with the registry, and writes `Tag Review YYYY-MM-DD.md` in the review folder. Claude then drafts a one-line definition for each new page from how you use the tag. Nothing else is written. The note explains itself: a `next_step` and a `changes_registry` property, and a short "How this review works" guide at the top.
2. **You review.** Tick the lines you want, edit any definition, and put the team id in place of `TEAM` on a team proposal.
3. **`/obsidian-vault:groom-tags apply`** does only the ticked lines, shows you a dry run first, and stamps each line `(applied <date>)` so it is never done twice.

| Section of the review note | What a ticked line does |
|---|---|
| New tag pages | Tags you use that no registry defines and that have no page. Creates `<proposed tags folder>/<facet>/<name>.md` in the registry's note format with the tag as its alias, `status: proposed`, `owner: local`. |
| Renames | A plural or misspelled facet or name that matches an existing tag, a tag the registry has deprecated (to its `replaced_by`), or a local page marked deprecated. Rewrites the tag in note bodies and `tags:` front matter (never inside code), including `Templates`, and marks the old local page `status: deprecated` with `replaced_by`. Registry-imported pages and `Scheduled Agents` output are never edited. |
| Worth sharing with a team | Local `project/`, `tool/`, `technique/` or `objective/` tags used in 5 or more notes on 3 or more days. Writes the tag's note into your registry clone under `teams/<team>/<facet>/`, `status: proposed`. It never runs git: Claude shows you the change and asks before it branches, regenerates the manifest, commits, pushes, or opens the merge request. |
| For your information | Registry tags you use without a page yet (import them with Tag Registry Client instead of stubbing them), and tags that aren't `<facet>/<name>` (Claude may suggest renames for them as extra lines). |

Defaults, all changeable on the command line: share at 5 notes on 3 days (`--share-min-notes`, `--share-min-days`); Task Board tags (`#waiting`, `#important`, `#wip`, `#review`, `#taskNote`) are never touched (`--ignore` adds more). `with/` tags (people and named parties) and `area/` tags (core only) are never proposed to a team; a local page with `private: true` in its front matter is never proposed either. Running it about once a month keeps the list short.

Every checkbox in the vault is a Task Board card, so add the review folder to Task Board's folder scan filter if you don't want the review lines on your board.

The script can also be run on its own, for example `node plugins/obsidian-vault/scripts/tag-groom.mjs inventory --vault "<vault>"` prints the full JSON inventory.

## Backlog grooming

Every checkbox in the vault is a Task Board card, so the board fills up with more than your real backlog: to-dos ticked in one note but still open in another, the same to-do in a daily note and its project's hub note, passed due dates, quick captures with no link or tag, how-to steps written as checkboxes, and sync copies that show every to-do twice. Grooming sorts that out, with you reviewing every change.

1. **`/obsidian-vault:groom-backlog`** reads the open checkboxes in the vault (not `Tags/`, `Templates`, `Scheduled Agents`, review notes, or code blocks), and writes `Backlog Groom YYYY-MM-DD.md` in the review folder (`00-Inbox/Backlog Grooms` by default). Claude then fills in the links and tags for each bare to-do from the note it sits in and the notes its words name. Nothing else is written.
2. **You review.** Tick the lines you want, and change any `Add:` text.
3. **`/obsidian-vault:groom-backlog apply`** does only the ticked lines, shows you a dry run first, and stamps each line `(applied <date>)` so it is never done twice. A to-do that changed since the review is skipped.

| Section of the review note | What a ticked line does |
|---|---|
| Looks done | The same to-do is ticked in another note. Ticks this one too (`[x]`, with today's ✅ date). |
| Repeated | The same to-do is open in more than one note. Cancels this copy (`[-]`); the one kept is a project or other note before a daily note, else the newest daily note. |
| Overdue | The 📅 date has passed. Cancels the to-do (`[-]`). To keep it, leave it unticked and change its date. |
| Bare to-dos | No `[[link]]` and no facet tag. Adds the `[[links]]` and `#tags` after `Add:` to the to-do, before any dates. Anything else in `Add:` skips the line. |
| Checklists that aren't to-dos | 3 or more open boxes in a row in a note under `30-Resources`, not under a heading such as Maintenance, Next ideas, To Do, Tasks or Backlog. Turns them into plain bullets. |
| Old copies | ` (1)` or ` (previous)` copies that still hold open boxes, when the original exists. Moves the copy to `.trash` in the vault, Obsidian's own trash folder, where you can restore it. |
| For your information | How many boxes sit in review notes, and copies whose original is missing (never moved). |

Nothing is ever deleted: to-dos are ticked or cancelled and stay in their notes. The review note's own checkboxes show on Task Board too, so a scan filter that skips file paths containing `Backlog Groom` (and `Tag Reviews`) keeps them off your board. Running it weekly keeps the note short.

The script can also be run on its own, for example `node plugins/obsidian-vault/scripts/backlog-groom.mjs inventory --vault "<vault>"` prints every suggestion as JSON.

## Chores

Chores are recurring to-dos that someone has to take on each time: water the plants, check last night's backups, write the weekly report. You keep your own in your vault, and your team keeps theirs in a shared team vault (for example on a shared drive). One skill runs any chore, and a morning routine offers the ones that are due.

**Set up.** Set `team_vault_path` (and `team_marketplace` if chores need your team's Claude Code plugins) in `/plugin`, and start a new session. Ask Claude to write up a chore, or write the note yourself. The first time, Claude creates the chores folder with a `Runs` folder and an `About chores.md` guide for your teammates.

**A chore is a plain note,** one per chore, written for a teammate who has never done it. Claude reads a few fields, from the front matter or from plain sentences in the note:

```markdown
---
recurrence: every week on friday
duration: 45 minutes
depends_on: ["[[Check the backups]]"]
plugins: ["report-kit@team-tools"]
tags: [area/work, with/team]
---
# Weekly report

Usually takes 45 minutes. Pulls the week's numbers into the status report.

## Steps
1. ...
```

| Field | What it does |
|---|---|
| `recurrence` | `daily`, `weekdays`, `every 3 days`, `weekly`, `every week on friday`, `every 2 weeks on tuesday`, `monthly`, `every month on the 15th`, `every 3 months`, `yearly`. Due once per cycle. A note without it is never offered, and Claude points that out. |
| `duration` | How long it usually takes (`15`, `20 minutes`, `1h 30m`, or "usually takes 20 minutes" in the text). Used to fit chores into your time, to ask whether you can stay that long, and to spot a stale claim. Without it, 30 minutes. |
| `depends_on` | Chores that must be finished this cycle first. |
| `plugins` | Claude Code plugins the chore needs, as `name@marketplace`. A teammate who lacks one isn't offered the chore; they're shown the install commands. |

Steps are a numbered list, not checkboxes, so they stay off everyone's Task Board. The full format is in [chores](plugins/obsidian-vault/skills/vault-upkeep/references/chores.md).

**State never goes in the chore note.** Each time someone takes a chore, the script writes a run note, `Chores/Runs/<chore>/<date>-<who>.md`, that only its claimant writes, by adding log lines (`claimed 09:05`, `step: report opened`, `finished 09:40`). Teammates read it to see where the chore stands, nobody edits a shared file, and finished runs are the record of who did what.

| Situation | What happens |
|---|---|
| You claim a chore | The runs folder is read again first; if the cycle is finished or a teammate's claim is live, you're told who has it. |
| Two claims cross (sync lag) | Each claim is checked again after it is written and before every log line. The earliest claim wins; the later claimant's run is marked `superseded`. |
| A claim goes quiet | Past the chore's duration plus `chore_stale_minutes` (30) with no log line, the claim is stale and the chore is offered again. Logging a step keeps a claim live. |
| You can't stay for the duration | Claude asks before claiming. Say no and nothing is written; it's left for the next person. Already started? `release` passes it on with a note. |
| A dependency isn't done | The chore isn't offered until each chore it depends on has a finished run this cycle. |
| A plugin is missing | The chore isn't offered; Claude gives the `claude plugin marketplace add` and `claude plugin install` commands. |

**`/obsidian-vault:morning`** (optionally with the time you have: `/obsidian-vault:morning 45`) lists your own unfinished runs, then your personal chores, then the team's chores and the team to-do list, offering what is open, due, unblocked and fits your time, one at a time. Each finished chore gets a Completed bullet in today's daily note. The first session of each day offers it once; it never starts on its own.

**`/obsidian-vault:chores`** does the same for one chore at a time: `/obsidian-vault:chores` lists them, `/obsidian-vault:chores Check the backups` runs that one. You can also just ask ("what chores are due?", "I'll do the backups check").

The script can also be run on its own, for example `node plugins/obsidian-vault/scripts/chores.mjs list --vault "<vault>" --team-vault "<team vault>"` prints every chore and its state as JSON.

## How sessions write to the vault

The skill's rules, in short:

- Read before writing, edit in place, never rewrite or reorder your own lines.
- One past-tense bullet per outcome or decision, each ending in facet tags; no command output or narration.
- Loose to-dos go in today's daily note; project to-dos go in the project's hub note; finished ones get ticked where they live.
- Every git repo a session works in has a page at `30-Resources/Tools/<repo>/readme.md`, created from its README and refreshed when the README changes; a repo change worth noticing also updates it, and a new repo gets a line in the Code Projects Index.
- Never invent a tag silently: reuse one, or write a proposed tag page and say so.
- Chores are never marked done in their own note: each run of a chore is a separate run note, written only by whoever claimed it.
- No secrets, no deleting or moving notes, no `.obsidian/` changes unless asked.
