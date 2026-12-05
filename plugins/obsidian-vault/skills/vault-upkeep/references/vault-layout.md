# Vault layout

A PARA-style vault. Folder names below are the defaults; the daily notes folder can be changed in the plugin settings (`daily_notes_folder`). `/obsidian-vault:setup-vault` creates a new vault with this layout (without the example subfolders under `20-Areas`) plus a `Start Here.md` note at the top.

```
<vault>/
  00-Inbox/            unsorted drops: PDFs, clippings, quick captures
  10-Projects/         one folder per project, holding its hub note and working notes
    <Project Name>/
      <Project Name>.md    the hub note (plan, key dates, steps, to-dos)
      <other notes>.md     requirements, designs, sub-ideas
  20-Areas/            ongoing responsibilities with no end date, a subfolder per area
    Chores/            personal chores, one note per chore (the chores_folder setting)
      Runs/<chore>/    one run note per time a chore was taken (written by the chores script)
    Home/
      Devices/         one note per device, grouped in subfolders
        Appliances/  Computers/  Gear/  Vehicles/  Wearables/
    <Area>/            other areas, each with its own notes or tooling
  30-Resources/        reference material
    Tools/             tool knowledge base
      <repo-name>/readme.md     one folder per code repo (folder name = repo name)
      <Tool>.md                 flat notes for tools that are not repos
      Code Projects Index.md    map of all repos, grouped by theme
    Prompts/           reusable prompts
  40-Archive/          finished or dropped projects and areas (move only when asked)
  Daily Notes/         daily notes; this week's notes at the top level
    Week of YYYY-MM-DD/   earlier weeks, grouped by the week's Sunday
  Tags/                one tag page per tag (imported by the Tag Registry Client plugin)
    core/<facet>/<name>.md
    <team path>/<facet>/<name>.md
  Templates/           Obsidian templates (Daily.md is the daily note template)
  Scheduled Agents/    output of the Scheduled Agents plugin (written by that plugin, not by you)
  .obsidian/           Obsidian settings and plugin data: never edit unless asked
```

Notes:

- Old daily notes are moved into `Week of <Sunday's date>` folders. Always write today's note at the top level of the daily notes folder. When looking for an older note, search the week folders too.
- Repo notes are named `readme.md` inside a folder named after the repo, so link them with a path and alias: `[[30-Resources/Tools/<repo>/readme|<Display Name>]]`.
- Hidden folders other than `.obsidian` (for example plugin caches such as `.smart-env`) belong to plugins. Leave them alone.
- Files with ` (previous)` or ` (previous 2)` in the name are older copies kept for the user to review. Don't edit them, and don't treat them as current.
- A team vault (the `team_vault_path` setting, often on a shared drive) is a separate vault the team shares. The plugin only reads and writes its chores folder (`Chores` by default) and its team to-do note there; see [chores](chores.md).
- If the vault sits in a synced folder (Google Drive, OneDrive, Obsidian Sync), write each file once and avoid rapid rewrites that create sync conflicts.

Use links liberally: a daily note bullet can link `[[Project Name]]`, a hub note links the day it started `[[YYYY-MM-DD]]`, a tool note links the Code Projects Index.
