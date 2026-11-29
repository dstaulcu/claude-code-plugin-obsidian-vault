---
name: setup-vault
description: Creates a new Obsidian vault laid out the way this plugin expects (PARA folders, a daily notes folder with its template, a Tools folder with the Code Projects Index, a folder for proposed tag pages, Obsidian's daily note and template settings), suggests recommended community plugins in its Start Here note, and installs the ones the user picks from public GitHub or an internal GitHub mirror. Use when the user has no vault yet and asks to create or set one up, says yes to an offer of one, or runs /obsidian-vault:setup-vault. Never writes into a folder that already has anything in it.
when_to_use: The user says they don't have an Obsidian vault, asks for a new or starter vault, or says yes when offered one; the SessionStart context says vault_path is empty, names a missing folder, or names an empty folder, and the user wants a vault.
argument-hint: "[folder for the new vault]"
---

# Set up a new vault

Load the `vault-upkeep` skill from this plugin first; the vault this creates is the one it describes. Arguments: $ARGUMENTS

The folders and files are made by a small script, so it never overwrites anything:

```
node "${CLAUDE_PLUGIN_ROOT}/scripts/vault-setup.mjs" <check|create> --path "<folder>" [options] [--dry-run]
node "${CLAUDE_PLUGIN_ROOT}/scripts/vault-setup.mjs" plugins [--plugin-source public|internal] [--plugin-list "<file>"]
```

It needs Node.js 18 or later. If `node` is missing, say so in one line and stop. Quote every path; vault paths often have spaces.

## Steps

1. **Is there a vault already?** If the SessionStart context has a `Vault:` line, the user has a working vault. Say where it is and ask whether they really want a second one; stop unless they say yes.
2. **Pick the folder.** Use, in this order: a folder in the arguments; the folder the SessionStart context names as missing or empty; otherwise suggest `%USERPROFILE%\Documents\Obsidian\<name>` on Windows (`~/Documents/Obsidian/<name>` elsewhere), asking what to call the vault (the folder name is the vault's name in Obsidian; `Vault` if they don't mind). A folder in a synced drive (Google Drive, OneDrive) is fine if that's where they want it.
3. **Check it.** Run `check --path "<folder>"`. It prints JSON with `state` and `ok`:
   - `new` (will be created) or `empty`: go on.
   - `vault`, `not-empty`, `inside-vault`, `file`, `blocked`, `root`: say the `reason` in one line and ask for another folder. Never delete, move or empty anything to make room, and never pick a different folder yourself.
4. **Plugins.** The Start Here note always suggests the recommended community plugins, with links that open each one's page in Obsidian. Installing them is the user's choice. Run `plugins` (with `--plugin-list` if the "Setup options:" line has one) and ask, in one message:
   - **Which to install:** list each plugin's name, what it's for and its version, and offer none (the default: suggest only), some or all.
   - **Where from**, only if they pick any: public GitHub, or their internal GitHub mirror for a network without the internet (where the suggest links won't open, so installing now is the way in).
   If they pick internal, run `plugins --plugin-source internal`. A plugin with `ready: false` still has a placeholder address: say so in one line, point them to [Recommended plugins](#recommended-plugins) below, and offer to go on without installing it. Never guess or ask for an internal address and pass it yourself; the addresses live only in the plugin list.
5. **Confirm.** Run `create --path "<folder>" --dry-run` with the folder options and any `--plugins <id,id>`, `--plugin-source` and `--plugin-list`, then show the user the full path and, in a few lines, what it makes: the PARA folders (`00-Inbox`, `10-Projects`, `20-Areas`, `30-Resources`, `40-Archive`), the daily notes, Tools, proposed tags and review folders (`00-Inbox/Tag Reviews`, `00-Inbox/Backlog Grooms`), the Daily, Project and Tool templates, the Code Projects Index, a `Start Here` note, and Obsidian's daily note and template settings in `.obsidian`. If plugins are picked, name each with its version and the address it downloads from (`plugins[].repo`), and say that they're turned on but Obsidian asks them to trust the vault's plugins the first time it opens. Ask for a yes to that exact path and those plugins. Create nothing without it; if they change the folder, go back to step 3, and if they change the plugins, go back to step 4.
6. **Create it.** Run `create --path "<folder>"` with the same options.
   - Exit code 3: the folder changed since the check and nothing was written. Say why and go back to step 2.
   - Exit code 4: a plugin download failed (`reason` says which and why, with a hint for proxies or certificates), and nothing was written. Say so in one line and offer to try again or to create the vault without plugins. Don't download the files another way.
   - Exit code 1 with a message: an option was wrong (an unknown plugin, a placeholder address, a folder outside the vault). Nothing was written.
7. **Tell them what's next**, in short:
   - Open the folder in Obsidian with **Open folder as vault**. If plugins were installed, Obsidian asks whether to trust the vault's plugins: **Trust author and enable plugins** turns them on; restricted mode keeps them off.
   - Point the plugin at it: `/plugin`, pick **obsidian-vault**, set the vault folder to the `vault_path` the script printed, then start a new session so the hooks pick it up. Plugin settings are theirs to change; don't edit Claude Code settings files for them.
   - Plugins they didn't install are in Start Here's Community plugins table, one click each (with the internet).
   - `Start Here.md` in the vault repeats these steps.

## Folder options

Pass the plugin's folder settings when the SessionStart context names them (the "Setup options:" line); otherwise leave them out and the defaults apply.

| Option | Default |
|---|---|
| `--daily-folder` | `Daily Notes` |
| `--tools-folder` | `30-Resources/Tools` |
| `--proposed-tags-folder` | `Tags/_local` |
| `--tag-review-folder` | `00-Inbox/Tag Reviews` |
| `--backlog-review-folder` | `00-Inbox/Backlog Grooms` |

A full path that isn't inside the new vault stops the script with a message; leave that option out and say the default was used.

The "Setup options:" line also carries `--plugin-list "<file>"` when the user's `plugin_list` setting names their own copy of the plugin list. Pass it to `plugins` and `create`.

## Recommended plugins

The list is `data/recommended-plugins.json` in this plugin (Task Board, Smart Composer and Tag Registry Client to start; Tag Registry Client isn't in Obsidian's plugin browser, so its Start Here link opens its GitHub release page, and installing it now is the easy way in), or the user's copy named by the `plugin_list` setting. Each plugin is pinned to a version and has a `public` repo (its own GitHub repo) and an `internal` repo (the same releases on an internal GitHub). The script downloads `manifest.json`, `main.js` and, if the release has one, `styles.css` from `<repo>/releases/download/<version>/`, checks the manifest's id and version, writes them to `.obsidian/plugins/<id>/` and lists the ids in `.obsidian/community-plugins.json`. Downloads happen before anything is written.

The built-in internal addresses are placeholders on `github.internal.example`, and the script refuses them. To use an internal mirror, the user copies the list outside the plugin folder (updates replace the built-in one), puts their internal GitHub's repo addresses in the copy, and sets `plugin_list` to it in `/plugin`. They can add or remove plugins in their copy the same way. Offer to help edit their copy if they ask; it's their file.

## Rules

- Only a folder that doesn't exist or is completely empty (hidden files count) is ever written to, and never one inside another vault. The script checks again right before writing and creates each file only if nothing is there.
- Nothing personal goes in the new vault: no daily note, project or tag pages of your own. The user's first daily note is made the usual way once `vault_path` is set.
- Don't log this to a daily note in another vault, and don't change `.obsidian/` beyond what the script writes.
- Install only the plugins the user picked, only through the script, only from the addresses in the plugin list, and never on their behalf after setup (for an existing vault, they install plugins in Obsidian).
