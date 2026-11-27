# Repo pages in Tools

Every git repo the user's Claude Code sessions work in gets a page in the vault's Tools folder (default `30-Resources/Tools`, plugin setting `tools_folder`): a short, README-style summary of what the repo is, how it's used and where it lives (with a clickable link to the remote), plus the user's own ideas and history for it. The Code Projects Index links them all.

The SessionStart hook says which repo the session is in and whether its page is **missing**, **out of date** (the README changed after the page's `updated` date) or **current**, and whether an existing page still lacks a link to the remote. The Stop hook asks once per session if a missing or out-of-date page is still untouched. Without the hooks, work it out yourself as described below.

## When to do it

- Once per session, for the repo the session works in (and any other repo it changes). Do it alongside other vault writes or before you stop, never as a detour in the middle of the user's task.
- Skip a repo the user doesn't want documented: it is listed under `## Not documented` in the Code Projects Index, its page has `readme_sync: off` in the frontmatter (keep the page, don't refresh it), the user said so, or the repo is the vault itself.
- If the user turns the feature off (plugin setting `repo_tool_pages`), the hooks stop reporting repos; still update a page when the session changes its repo in a way worth noting, as the skill's table says.

## Finding the page

1. Identify the repo: `git rev-parse --show-toplevel` for its folder, `git remote get-url origin` for its remote. The repo name is the last part of the remote without `.git`, or the folder name when there is no remote.
2. The page is normally `<Tools>/<repo-name>/readme.md`. Some repos have a flat `<Tools>/<Name>.md` or a differently named folder instead.
3. Match by the `repo:` frontmatter key first: compare it with the remote, ignoring `https://`, `git@host:`, a trailing `.git` and letter case. Fall back to the folder name. Ignore files with ` (previous` in the name.
4. If a page with the same folder name points at a different remote (a fork or a namesake), don't overwrite it: ask the user where the new one should go.

## Creating a page

Read the repo's README (and, if it is thin, `CLAUDE.md`, the manifest such as `package.json` or `plugin.json`, and the top-level layout) and write `<Tools>/<repo-name>/readme.md`:

```markdown
---
tool: Example Service
type: powershell-tool
repo: https://github.com/<owner>/<repo>
visibility: public
status: active
updated: 2026-11-27
tags:
  - tool/claude-code
  - tool/github
---

# Example Service

Repo: [<owner>/<repo>](https://github.com/<owner>/<repo>) (default branch `main`)

What it is and who it's for, in two sentences. Page started [[2026-11-27]].

## What it does
- Three to six bullets drawn from the README: the main features or commands, in the user's words where the README has them.

## Install and use
- How it's installed or run, in one to three bullets (the one command that matters, not the whole README).

## Next ideas
- [ ] ... #tool/claude-code

Related: [[30-Resources/Tools/Code Projects Index|Code Projects Index]].
```

- `tool` is the display name (the README's title, or the repo name in words). `type` is the kind of thing (`powershell-tool`, `python-tool`, `obsidian-plugin`, `claude-code-plugin`, `web-app`, ...). `repo` is the remote's web URL without credentials or `.git`. `visibility` is `public` or `private` if you can tell (the GitHub tools, or the user), otherwise leave the key empty. `status` is `active` unless the README says it's archived or experimental.
- The `Repo:` line right under the title links the remote so it's clickable in Obsidian; the frontmatter `repo:` alone isn't. Use the remote's https web address, the same as `repo:`, with `<owner>/<repo>` (the path after the host) as the link text. The SessionStart hook gives the exact line. A repo with no hosted remote (none, or a local path) gets no `Repo:` line.
- Tags: `tool/github` (or the host's tool tag) for a hosted repo, plus the tools and projects it is about, all from the registry (see [tags](tags.md)). A repo that belongs to a project in `10-Projects/` gets that `project/` tag.
- Leave out "Next ideas" unless the README lists a roadmap or the user named ideas; never invent to-dos.
- Summarize, don't copy: no badges, tables of options, changelogs, licence text or long code blocks. No tokens, internal hostnames, personal paths or anything the user keeps off notes.
- Then add the repo to `Code Projects Index.md` under the theme that fits (`- [[30-Resources/Tools/<repo-name>/readme|<Name>]]: one-line purpose`), bump the index's `updated`, and remove it from `## Not documented` only if the user asked for a page.
- Add a Completed bullet to today's daily note only if the page is new: `- Added a Tools page for <Name>. #tool/obsidian #tool/github`.

## Refreshing a page

When the README changed after the page's `updated` date:

1. Read the page and the README, and see what actually changed for a user (new feature, new install step, rename, new status).
2. If the page has no link to the remote in its body yet, add it now: turn an existing `` Repo: `<owner>/<repo>` `` mention near the top into `Repo: [<owner>/<repo>](<url>)` in place, or else add the `Repo:` line right under the title. This is needed even when the README hasn't changed, and the hooks report it on their own ("no link to the remote yet"); it is a one-line edit, so bump `updated` but add no Log line.
3. Edit only the summary parts: the opening sentences, `## What it does` and `## Install and use`. Add or adjust bullets; don't rewrite lines that are still true, and never touch the user's own sections (Next ideas, dated sections like "Internal build", Log) or frontmatter keys you didn't set.
4. Bump `updated` to today. If something meaningful changed, add a dated line under `## Log` at the end of the page (create the heading if it's missing): `- [[2026-11-27]]: README now covers the Stop hook nudge.` If nothing meaningful changed, bump `updated` only, so the page stops showing as out of date.
5. Tick or add items under Next ideas only when the repo shows they were done or the user asked for them.

If the user has edited the page heavily or the README and page disagree about something the user wrote, keep the user's version and mention the difference in one line instead of editing.
