---
name: setup-vault
description: Creates a new Obsidian vault laid out the way this plugin expects (PARA folders, a daily notes folder with its template, a Tools folder with the Code Projects Index, a folder for proposed tag pages, Obsidian's daily note and template settings). Use when the user has no vault yet and asks to create or set one up, says yes to an offer of one, or runs /obsidian-vault:setup-vault. Never writes into a folder that already has anything in it.
when_to_use: The user says they don't have an Obsidian vault, asks for a new or starter vault, or says yes when offered one; the SessionStart context says vault_path is empty, names a missing folder, or names an empty folder, and the user wants a vault.
argument-hint: "[folder for the new vault]"
---

# Set up a new vault

Load the `vault-upkeep` skill from this plugin first; the vault this creates is the one it describes. Arguments: $ARGUMENTS

The folders and files are made by a small script, so it never overwrites anything:

```
node "${CLAUDE_PLUGIN_ROOT}/scripts/vault-setup.mjs" <check|create> --path "<folder>" [options] [--dry-run]
```

It needs Node.js 18 or later. If `node` is missing, say so in one line and stop. Quote every path; vault paths often have spaces.

## Steps

1. **Is there a vault already?** If the SessionStart context has a `Vault:` line, the user has a working vault. Say where it is and ask whether they really want a second one; stop unless they say yes.
2. **Pick the folder.** Use, in this order: a folder in the arguments; the folder the SessionStart context names as missing or empty; otherwise suggest `%USERPROFILE%\Documents\Obsidian\<name>` on Windows (`~/Documents/Obsidian/<name>` elsewhere), asking what to call the vault (the folder name is the vault's name in Obsidian; `Vault` if they don't mind). A folder in a synced drive (Google Drive, OneDrive) is fine if that's where they want it.
3. **Check it.** Run `check --path "<folder>"`. It prints JSON with `state` and `ok`:
   - `new` (will be created) or `empty`: go on.
   - `vault`, `not-empty`, `inside-vault`, `file`, `blocked`, `root`: say the `reason` in one line and ask for another folder. Never delete, move or empty anything to make room, and never pick a different folder yourself.
4. **Confirm.** Run `create --path "<folder>" --dry-run` with the folder options below, then show the user the full path and, in a few lines, what it makes: the PARA folders (`00-Inbox`, `10-Projects`, `20-Areas`, `30-Resources`, `40-Archive`), the daily notes, Tools and proposed tags folders, the Daily, Project and Tool templates, the Code Projects Index, a `Start Here` note, and Obsidian's daily note and template settings in `.obsidian`. Ask for a yes to that exact path. Create nothing without it, and if they change the folder, go back to step 3.
5. **Create it.** Run `create --path "<folder>"` with the same options. Exit code 3 means the folder changed since the check and nothing was written: say why and go back to step 2.
6. **Tell them what's next**, in short:
   - Open the folder in Obsidian with **Open folder as vault**.
   - Point the plugin at it: `/plugin`, pick **obsidian-vault**, set the vault folder to the `vault_path` the script printed, then start a new session so the hooks pick it up. Plugin settings are theirs to change; don't edit Claude Code settings files for them.
   - For the Kanban view of their to-dos, the Task Board and Tasks community plugins (they install them in Obsidian; don't install anything).
   - `Start Here.md` in the vault repeats these steps.

## Folder options

Pass the plugin's folder settings when the SessionStart context names them (the "Setup options:" line); otherwise leave them out and the defaults apply.

| Option | Default |
|---|---|
| `--daily-folder` | `Daily Notes` |
| `--tools-folder` | `30-Resources/Tools` |
| `--proposed-tags-folder` | `Tags/_local` |

A full path that isn't inside the new vault stops the script with a message; leave that option out and say the default was used.

## Rules

- Only a folder that doesn't exist or is completely empty (hidden files count) is ever written to, and never one inside another vault. The script checks again right before writing and creates each file only if nothing is there.
- Nothing personal goes in the new vault: no daily note, project or tag pages of your own. The user's first daily note is made the usual way once `vault_path` is set.
- Don't log this to a daily note in another vault, and don't change `.obsidian/` beyond what the script writes.
