---
name: groom-tags
description: Reconciles the tags used in the Obsidian vault with its tag pages and the shared tag registry. Writes a dated review note with one checkbox per suggestion (new local tag pages, renames to conforming or replacement tags, tags worth proposing to a team); after the user ticks items, applies only those. Run /obsidian-vault:groom-tags to review, /obsidian-vault:groom-tags apply to apply.
argument-hint: "[apply [review note]]"
disable-model-invocation: true
---

# Groom the vault's tags

Load the `vault-upkeep` skill from this plugin first; its ground rules and tag rules apply. Arguments: $ARGUMENTS

The work is done by a small script, so counts and file edits are exact:

```
node "${CLAUDE_PLUGIN_ROOT}/scripts/tag-groom.mjs" <inventory|review|apply> --vault "<vault>" [options]
```

It needs Node.js 18 or later. If `node` is missing, say so in one line and stop.

## Settings to pass

Take these from the SessionStart context ("Vault:", "Proposed tags go in:", "Tag reviews go in:", "Tag registry:", "Registry clone:" lines). Quote every path; vault paths often have spaces.

| Option | From |
|---|---|
| `--vault` | the vault path (ask once if there is none) |
| `--page-folder` | the proposed tags folder; new local tag pages go there |
| `--review-folder` | the tag reviews folder |
| `--registry` | the tag registry setting, if set. Leave it out otherwise: the script then reads the Tag Registry Client's own https sources, and falls back to the registry pages already imported into the vault |
| `--registry-clone` | the registry clone setting; only `apply` uses it, for team proposals |

## With no arguments: write a review note

1. Run `review` with the options above. It scans the vault (not `Tags/`, the review folder, `Templates`, `Scheduled Agents`, or ` (previous)` / ` (1)` copies), compares every tag in use with the tag pages and the registry, and writes `<review folder>/Tag Review YYYY-MM-DD.md`. It prints a JSON summary. Nothing else in the vault is written.
2. Read the new note with the Read tool, then improve it with Edit, keeping every `<!-- groom:... -->` marker exactly as written. Leave the front matter and the "How this review works" guide at the top as they are; they explain the workflow to the user:
   - **Definitions.** For each line still showing `Definition: _(fill in)_`, use the `samples` in the JSON (lines from the user's notes) to draft one plain sentence saying what the tag covers. If the samples don't make it clear, leave the placeholder. Never put a person's private details in a definition.
   - **Renames by judgment.** The "For your information" list holds tags that don't fit `<facet>/<name>`. Where one clearly means an existing tag, or clearly fits a facet, add a line under "## Renames" in the same shape: ``- [ ] `old` → `new` in N notes: why. <!-- groom:rename old new -->`` (tags without `#`, lowercase). Leave the rest alone.
   - **Team proposals.** Leave `TEAM` for the user unless they already named the team. Remove a proposed line for anything personal: a person, a family matter, health, money, or a private project. People and `with/` tags are never proposed.
3. Tell the user, in a few lines: where the note is, how many pages, renames and team proposals it suggests, and that they tick what they want (editing any definition or `TEAM`) and then run `/obsidian-vault:groom-tags apply`. Say they needn't do it all at once: a few new tag pages is a good start, and nothing reaches the tag registry server. Mention once that Task Board shows these checkboxes unless its scan filters skip the review folder. If the registry couldn't be read, say which source the script fell back to.

## `apply`: do the ticked items

1. Find the review note: the path given after `apply`, else the newest `Tag Review *.md` in the review folder. Read it.
2. Run `apply --note "<note>" --dry-run` with the same options (plus `--registry-clone` when the note has ticked team lines). Show the user the plan in short: pages to create, each rename with its note count, team proposals, and anything skipped with why. The ticks are the user's yes, so go straight on unless the plan shows something they could not have expected from the note (for example a rename touching far more notes than the line said); then ask first.
3. Run `apply` without `--dry-run`. It creates the ticked tag pages, rewrites ticked renames in note bodies and `tags:` front matter (never in code, never in registry-imported pages or `Scheduled Agents`), marks an old local tag page `status: deprecated` with `replaced_by`, writes ticked team proposals into the registry clone, and stamps each applied line `(applied YYYY-MM-DD)` so a second run skips it.
4. Report what changed: pages created (paths), renames (from, to, notes changed), proposals written, and skipped items with the reason. Then log one Completed bullet in today's daily note, tagged `#tool/obsidian` (plus `#tool/claude-code`), per the vault-upkeep rules.

### Team proposals (registry merge request)

`apply` only writes files into the clone; it never runs git. After it writes proposals:

1. In the clone, show `git status` and the new files' text. Check that each note follows the registry's format (front matter `tag`, `aliases: ["#<tag>"]`, `facet`, `status: proposed`, `replaced_by:`, `owner: <team id>`, then `# <tag>` and a `Definition:` line) and holds nothing personal.
2. Say what you would do next and wait for the user's yes before each step that leaves their machine: create a branch, run the registry's `npm run manifest` (it regenerates `registry.json`), commit, push, and open a pull or merge request to the registry. Their tick in the review note is not that yes. Never push to the registry's main branch.
3. Once the merge request is merged and the user has imported it with Tag Registry Client, the tag has two pages (the imported one and the local one). Offer to remove the local page; delete it only on their yes.

## Rules

- Nothing is changed in the user's notes until they tick a line and run `apply`. Unticked lines are never applied.
- Never edit pages imported from the registry (they carry `glossary_hash`), `.obsidian/`, or another plugin's output.
- Never create a local page for a tag the registry defines; the "For your information" list says to import it instead.
- Never delete a note. A replaced tag's page is deprecated, not removed.
- Suggested cadence: once a month, or when the user asks. Defaults: a local tag is worth sharing at 5 or more notes on 3 or more different days (`--share-min-notes`, `--share-min-days` change them); Task Board tags (`#waiting`, `#important`, `#wip`, `#review`, `#taskNote`) are always left alone (`--ignore <tag>` adds more).
