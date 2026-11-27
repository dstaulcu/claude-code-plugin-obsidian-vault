---
name: log-session
description: Logs what this Claude Code session did and decided into today's Obsidian daily note, files any new to-dos in the right notes, and updates the repo's tool note. Run it at the end of a session or after a milestone.
argument-hint: "[extra notes, e.g. 'asleep at 10, score 82']"
disable-model-invocation: true
---

# Log this session to the vault

Load the `vault-upkeep` skill from this plugin first and follow its rules and formats.

1. Review this session: what was built, fixed, released or decided, and what was left undone. Fold in anything the user passed as arguments: $ARGUMENTS
2. Find today's daily note (the SessionStart context names it; otherwise `<vault>/<daily notes folder>/YYYY-MM-DD.md` in local time). Create it from the daily note format if it is missing.
3. Read it and drop anything already logged.
4. Add one tagged, past-tense bullet per outcome or decision under `### ✅ Completed`.
5. File new to-dos: project ones in the project's hub note, loose ones under `### 📋 To Do`, blocked ones with `#waiting`. Tick any to-dos this session finished, wherever they live.
6. If a repo changed in a way a user would notice, update its tool note in `30-Resources/Tools/` (and the Code Projects Index for a new repo).
7. Reply with a short list of what you wrote and where, and name any tag you proposed.

If nothing in the session is worth logging, say so in one line and write nothing.
