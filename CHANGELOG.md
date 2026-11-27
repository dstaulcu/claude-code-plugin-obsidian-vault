# Changelog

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
