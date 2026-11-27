# Tags

Every tag is `<facet>/<name>`, lowercase and hyphenated. The vocabulary comes from a shared tag registry (a GitHub repo of one Markdown note per tag plus a `registry.json` manifest), imported into the vault's `Tags/` folder by the Tag Registry Client plugin.

## Facets

| Facet | Answers | Examples |
|---|---|---|
| `area/` | Which life domain? Keep to one or two per entry. | `area/work`, `area/home`, `area/health`, `area/fitness`, `area/finance`, `area/learning` |
| `with/` | Who does it involve? Generic kinds in core; named people or groups only in a team folder. | `with/family`, `with/friends`, `with/team`, `with/customer`, `with/vendor`, `with/community` |
| `objective/` | Which longer-lived goal does it serve? | team-owned |
| `project/` | Which project or bounded effort (including a trip)? | `project/<name>` |
| `technique/` | Which capability or method, named by capability not tool? | `technique/human-in-the-loop`, `technique/agent-scheduling`, `technique/relationship-building` |
| `tool/` | Which named tool, service or system? | `tool/claude-code`, `tool/obsidian`, `tool/github`, `tool/git`, `tool/jira` |

The registry's facet list is authoritative and can grow. Check `Tags/core/facets.md` (or the registry's `core/facets.md`) if unsure.

## Choosing tags

1. Look for an existing tag first: list `Tags/**/<facet>/` in the vault and match by meaning, not just spelling. Prefer a broader existing tag over a new narrow one.
2. Give each entry the tags that let it be found later: usually one `area/`, plus `project/` when it belongs to a project, plus `tool/` or `with/` when they matter.
3. In daily notes and to-dos, tags go inline at the end of the line: `#area/work #project/example-project`. In frontmatter, list them without `#`.
4. Tags that are not facet tags have special jobs and are fine where they fit: `#waiting`, `#important`, `#wip`, `#review` (Task Board columns, see [tasks](tasks.md)), and `#taskNote` (Task Board's own marker).
5. Never put a person's name in a core tag. Named people go under `with/` only in a team folder, and only if the user already does so.

## Proposing a tag

When no existing tag fits and the entry needs one (for example a new project):

1. Write a tag page at `<proposed tags folder>/<facet>/<name>.md`. The folder comes from the plugin setting `proposed_tags_folder` and the SessionStart context.
2. Use `status: proposed` and `owner: local` (the registry's core group or a team sets its own owner when it accepts the tag).
3. Use the tag in the entry anyway, and tell the user in one line that you proposed it, so they can accept it into the registry or rename it.

Never create a page for a tag the registry defines (look it up in `Tags/` or the registry first); importing it with the Tag Registry Client brings its page, and two pages with the same alias confuse tag tools.

## Grooming

Tags drift: sessions and the user add tags without pages, misspell facets (`tools/` for `tool/`), or keep using a deprecated tag. `/obsidian-vault:groom-tags` (the `groom-tags` skill) finds these, writes a dated review note with a checkbox per suggestion, and applies only the ticked ones with `/obsidian-vault:groom-tags apply`. It also lists local tags used often enough to propose to a team in the registry. Suggest it when the user asks about missing tag pages, tag clean-up, or sharing tags with a team; don't run it unasked.

Never edit tag pages under `Tags/core/` or pages that came from the registry (they carry a `glossary_hash` frontmatter key and are overwritten on import).

## Tag page format

```markdown
---
tag: project/example-project
aliases: ["#project/example-project"]
facet: project
status: proposed
replaced_by:
owner: local
---

# project/example-project

Definition: One line saying what the tag covers.

Related: [[area/work]], [[tool/github]]
```

Only `Definition:` is required. Add `Use when:`, `Don't use when:` or `Related:` lines only when they say something. Never delete a tag page; deprecate it with `status: deprecated` and `replaced_by:` if the user asks.
