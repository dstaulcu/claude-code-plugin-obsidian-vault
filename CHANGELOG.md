# Changelog

## 0.8.0

- Added personal and team chores: recurring to-dos kept as plain notes in your vault's chores folder and in a shared team vault's. A chore note says how often it recurs, how long it usually takes, which chores must be done first and which Claude Code plugins it needs, read from front matter or from plain sentences in the note.
- Chore state never goes in the chore note. Each time someone takes a chore, a run note is written at `<chores>/Runs/<chore>/<date>-<who>.md` that only its claimant writes, as an append-only log (claimed, steps, finished, released, superseded). Finished runs are the record of who did what.
- Claims re-read the runs first and are checked again after writing and before each log line: when two claims cross, the earliest wins and the later run marks itself superseded. A claim with no update past the chore's duration plus a margin is stale, and the chore is offered again.
- New `/obsidian-vault:chores` skill finds, claims, runs, logs and finishes any chore, after asking whether you can stay online for its duration; it won't offer a chore whose dependencies aren't finished this cycle or whose plugins you don't have (it gives the install commands).
- New `/obsidian-vault:morning` routine walks your personal chores, then the team's chores and the team to-do list, and offers what is open, due, unblocked and fits the time you have. The first session of each day offers it once.
- New `scripts/chores.mjs` (Node.js 18+) does the bookkeeping: `list`, `claim`, `check`, `log`, `finish`, `release`, `take-todo` and `init`.
- New optional settings: `chores_folder`, `team_vault_path`, `team_chores_folder`, `team_todo_note`, `team_marketplace`, `chore_member_name`, `chore_stale_minutes`. The SessionStart context names the chores folders and gives a "Chores options:" line. The Stop hook no longer counts writes in the team vault as unlogged work.

## 0.7.2

- The recommended plugin list adds Tag Registry Client (`tag-registry-client` 0.1.2, from [dstaulcu/obsidian-tag-registry-client](https://github.com/dstaulcu/obsidian-tag-registry-client)), which imports a shared tag registry's tags into the vault. Its internal address is a placeholder like the others.
- Tag Registry Client isn't in Obsidian's community plugin list, so the list entry has a new optional field, `"pluginBrowser": false`. Start Here then links that plugin to its GitHub release page, with a line on adding it by hand, instead of to Obsidian's plugin browser. Setup installs it the same way as the others.

## 0.7.1

- `backlog_review_folder` now defaults to `00-Inbox/Backlog Grooms`, next to `00-Inbox/Tag Reviews`, so both groom skills keep their review notes in a folder of their own. A setting you chose is unchanged. A groom waiting in `00-Inbox` from before can still be applied: `apply` looks there when the new folder has none.
- `/obsidian-vault:setup-vault` creates both review folders (from your `tag_review_folder` and `backlog_review_folder` settings) and names them in Start Here's folder table. New `create` options `--tag-review-folder` and `--backlog-review-folder`; the SessionStart hook passes both on its "Setup options:" line.

## 0.7.0

- `/obsidian-vault:setup-vault` now suggests community plugins: the new vault's `Start Here.md` has a Community plugins table with links that open each plugin's page in Obsidian. The list starts with Task Board and Smart Composer and lives in `data/recommended-plugins.json`, each plugin pinned to a version.
- Setup can also install the plugins you pick: it downloads each one's pinned release (`manifest.json`, `main.js`, `styles.css` if present) from GitHub, checks the manifest, writes it to `.obsidian/plugins/<id>/` and turns it on in `.obsidian/community-plugins.json`. Obsidian still asks you to trust the vault's plugins on first open. Downloads happen before anything is written. Nothing is installed unless you pick it.
- Internal network option: setup can pull the same releases from an internal GitHub mirror (`--plugin-source internal`). The built-in internal addresses are placeholders on `github.internal.example` that setup refuses; put your real addresses in a copy of the list and point the new `plugin_list` setting at it. The SessionStart hook passes it to setup.
- `vault-setup.mjs` has a new `plugins` command that prints the list as JSON, and new `create` options `--plugins`, `--plugin-source` and `--plugin-list`. A failed download exits with code 4.

## 0.6.0

- Added `/obsidian-vault:setup-vault`: creates a new Obsidian vault for someone who doesn't have one, with the layout the plugin expects: PARA folders, the daily notes folder and a Daily template in the plugin's format, the Tools folder with an empty Code Projects Index, `Tags/_local` with a folder per facet, Project and Tool templates, a `Start Here` note, and Obsidian's daily note and template settings. Claude confirms the folder first, and it only ever writes to a folder that doesn't exist or is empty, never inside another vault, never overwriting a file.
- The SessionStart hook points the session at `/obsidian-vault:setup-vault` when there's no vault: once after install when `vault_path` is empty, and every session when `vault_path` names a missing or empty folder.
- An empty `vault_path` folder now counts as no vault, so the Stop hook no longer asks a session to log work into it (which would have blocked setting up a vault there).

## 0.5.0

- Added `/obsidian-vault:groom-backlog`: grooms the open to-dos that Task Board shows. It writes a dated review note (`Backlog Groom YYYY-MM-DD.md`, in `00-Inbox` by default) with a checkbox per suggestion: to-dos that look done (ticked in another note), repeated in more than one note, or overdue; bare to-dos with no link or facet tag, with Claude drafting the `[[link]]` and tags for each; checklists of steps in reference notes; and old ` (1)` / ` (previous)` copies that make to-dos show twice. `/obsidian-vault:groom-backlog apply` does only the ticked lines, after a dry run.
- Nothing is deleted: done to-dos are ticked with a ✅ date, dropped ones are cancelled (`[-]`), checklist boxes become plain bullets, and copies move to Obsidian's `.trash` folder in the vault.
- New optional setting `backlog_review_folder` (default `00-Inbox`). The SessionStart context names it.

## 0.4.3

- Fixed: when `daily_notes_folder` or `tools_folder` was a full path such as `H:/My Drive/.../vault/Daily Notes`, the hooks put the vault in the path twice. The session-start message showed a doubled daily note path and called the note "not created yet", the end-of-session reminder kept asking to log work already in the daily note, and repo Tools pages looked missing. Both settings now take a path relative to the vault or a full path. The hooks only read and remind, so no files were written to the wrong place.

## 0.4.2

- Fixed: when a folder setting (`proposed_tags_folder`, `tag_review_folder`) was a full path such as `H:/My Drive/.../vault/Tags`, `groom-tags apply` nested it inside the vault (a stray `H` folder at the vault root) instead of writing the tag pages where Obsidian looks. Folder settings may now be a path relative to the vault or a full path inside it; a full path outside the vault stops the run with a clear message, and apply reads each new page back before going on.

## 0.4.1

- Tag review notes now explain the workflow at the top: `next_step` and `changes_registry` properties, and a short "How this review works" guide (tick what you want, run apply, what each section changes, and that the tag registry server is never changed from the note). Notes written before this update don't have it; the next review does.

## 0.4.0

- Tools pages for git repos now link the remote repo under the title (`Repo: [owner/name](https://github.com/owner/name)`), so it's clickable in Obsidian. The link comes from the `origin` remote as an https address, and a repo without a hosted remote gets none.
- Existing pages that lack the link are reported at session start and once at stop, and the session adds it as a one-line edit, turning an existing `` Repo: `owner/name` `` mention into the link where there is one. Pages with `readme_sync: off` are left alone.

## 0.3.0

- Added `/obsidian-vault:groom-tags`: finds tags you use that have no tag page, tags that are misspelled or deprecated, and local tags worth proposing to a team in the tag registry. It writes a dated review note with a checkbox per suggestion, and `/obsidian-vault:groom-tags apply` does only the ticked ones (new local tag pages, renames across your notes, proposals written into a local registry clone for you to review before anything is pushed).
- New optional settings: `tag_review_folder`, `tag_registry`, `tag_registry_clone`. The SessionStart context now names them.
- Proposed tag pages now use `owner: local` until the registry accepts them, and go in `Tags/_local` by default (the `proposed_tags_folder` default was the placeholder `Tags/example-org/example-component`). If your setting still shows the placeholder, change it in `/plugin`.

## 0.2.0

- Every git repo a session works in gets a page in the vault's Tools folder, created from its README and refreshed when the README changes. New settings `tools_folder` and `repo_tool_pages`.

## 0.1.1

- `/obsidian-vault:log-session` logs on request with any argument; sessions read vault files before editing them.

## 0.1.0

- First version: the `vault-upkeep` skill, `/obsidian-vault:log-session`, and the SessionStart and Stop hooks.
