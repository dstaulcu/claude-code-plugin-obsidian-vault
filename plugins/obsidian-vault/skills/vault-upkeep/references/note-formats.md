# Note formats

Copy these shapes exactly when creating a note. When editing an existing note, follow what that note already does.

## Project hub notes

`10-Projects/<Project Name>/<Project Name>.md`

```markdown
---
type: project
status: idea
created: 2026-11-22
tags:
  - area/work
  - project/example-project
---
# Example Project

One or two sentences on what the project is for. Started in [[2026-11-22]].

## Steps
- [ ] Write down what the first version must do #project/example-project #area/work
- [ ] Pick the repo layout #project/example-project #tool/github

## Open questions
- ...
```

- `status`: `idea`, `started`, `active`, `paused` or `done`. Change it when the user says the project moved on.
- Every project has a `project/<name>` tag (kebab-case). If the tag page doesn't exist yet, propose it (see [tags](tags.md)).
- To-dos for the project go in its to-do section (`## Steps`, or whatever the note already uses, such as `## Next actions`). Each to-do carries the project tag so it can be filtered on the Task Board.
- Add sections the project needs (key dates table, requirements, gift list, and so on); keep existing ones.

## Tool and repo notes

`30-Resources/Tools/<repo-name>/readme.md` for a code repo, or `30-Resources/Tools/<Tool>.md` for a tool that isn't a repo.

```markdown
---
tool: Example Service
type: powershell-tool
repo: https://github.com/<owner>/<repo>
visibility: public
status: active
updated: 2026-11-24
tags:
  - tool/claude-code
  - tool/github
---

# Example Service

Repo: [<owner>/<repo>](https://github.com/<owner>/<repo>)

What it is and who it's for, in two sentences. Started [[2026-11-24]].

## What it does
- ...

## Next ideas
- [ ] ... #tool/claude-code

Related: [[30-Resources/Tools/Code Projects Index|Code Projects Index]].
```

- `type` is free text describing the kind of thing (`powershell-tool`, `obsidian-plugin`, `claude-code-plugin`, `web-app`, `ai-assistant`, ...). `visibility` is `public` or `private`. Bump `updated` whenever you change the note.
- When a session changes a repo in a way a user would notice (new feature, release, rename, new direction), update "What it does" or add a dated line, and tick or add items under "Next ideas".
- **Code Projects Index** (`30-Resources/Tools/Code Projects Index.md`) lists every repo under a theme heading as `- [[30-Resources/Tools/<repo>/readme|<Name>]]: one-line purpose`. Add new repos there, and bump its `updated` frontmatter.
- Don't copy the repo's own README wholesale; the note is the user's summary.
- Creating a page for a repo from its README, and refreshing it when the README changes, is covered in [repo pages](repo-notes.md).

## Device notes

`20-Areas/Home/Devices/<Group>/<Kind> - <Make Model>.md`

```markdown
---
type: appliance
manufacturer: Example Co
model: X-100
serial: <serial>
status: active
tags: [area/home]
---
# Appliance - Example Co X-100

- Key facts as bullets
- [[Other Device]] links for connected devices

## Maintenance
- [ ] Clean the filter 🔁 every month when done

## Log
- 2026-11-25: what happened
```

Recurring upkeep is a to-do with a Tasks recurrence (see [tasks](tasks.md)). Dated history goes under `## Log`.

## Tag pages

See [tags](tags.md#tag-page-format).

## Other notes

Plans and working notes inside a project folder use the same frontmatter idea: `type` (`plan`, `requirements`, `meeting`, ...), `status`, `created`, and a `tags` list. Link back to the hub note near the top: `Part of [[Project Name]].`
