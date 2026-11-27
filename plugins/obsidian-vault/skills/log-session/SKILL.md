---
name: log-session
description: Logs what this Claude Code session did and decided into today's Obsidian daily note, files any new to-dos in the right notes, and updates the repo's tool note. Run it at the end of a session or after a milestone.
argument-hint: "[what to log, or 'log this anyway']"
disable-model-invocation: true
---

# Log this session to the vault

Load the `vault-upkeep` skill from this plugin first and follow its rules and formats.

1. Review this session: what was built, fixed, released or decided, and what was left undone. The user's arguments, if any: $ARGUMENTS
   - Any argument means the user wants this session logged, so skip the worth-logging judgment and write at least one bullet.
   - If the argument describes the session ("tried the new plugin"), use it as the gist of the bullet, in past tense, and add what the session did. If it only says to log ("log this anyway"), summarize the session yourself.
   - Fold in any extra facts it gives, such as when the user went to sleep.
2. Find today's daily note (the SessionStart context names it; otherwise `<vault>/<daily notes folder>/YYYY-MM-DD.md` in local time). Create it from the daily note format if it is missing.
3. Read it with the Read tool before any edit (Claude Code refuses to edit a file it hasn't read in this session), and drop anything already logged.
4. Add one tagged, past-tense bullet per outcome or decision under `### ✅ Completed`.
5. File new to-dos: project ones in the project's hub note, loose ones under `### 📋 To Do`, blocked ones with `#waiting`. Tick any to-dos this session finished, wherever they live.
6. If a repo changed in a way a user would notice, update its tool note in `30-Resources/Tools/` (and the Code Projects Index for a new repo). If the session's repo has no Tools page yet, or its README changed since the page was updated, create or refresh the page as the skill's repo pages reference says.
7. Reply with a short list of what you wrote and where, and name any tag you proposed.

With no arguments, if nothing in the session is worth logging, say so in one line, write nothing, and mention that `/obsidian-vault:log-session log this anyway` (or a short description) logs it regardless.
