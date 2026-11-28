#!/usr/bin/env node
// Creates a new Obsidian vault laid out the way the obsidian-vault plugin expects.
//
//   node vault-setup.mjs check  --path <folder>                    JSON: can a vault be created there?
//   node vault-setup.mjs create --path <folder> [options] [--dry-run]
//                                                                  creates the folders, templates and starter notes
//
// It only ever writes into a folder that does not exist yet or is completely empty (hidden files count),
// never inside another vault, and every file is created with an exclusive write, so nothing that is
// already there can be overwritten. --dry-run lists what would be created and writes nothing.
// Node 18+ only, no dependencies beyond tag-groom.mjs next to it.

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { vaultFolder } from './tag-groom.mjs'

export const DEFAULTS = {
  dailyFolder: 'Daily Notes',
  toolsFolder: '30-Resources/Tools',
  proposedTagsFolder: 'Tags/_local',
}

// PARA folders plus the plugin's own. The settings-driven folders are added by plan().
const FOLDERS = ['00-Inbox', '10-Projects', '20-Areas', '30-Resources', '30-Resources/Prompts', '40-Archive', 'Tags', 'Templates']
export const FACETS = ['area', 'with', 'objective', 'project', 'technique', 'tool']

/** Expands a leading ~ and Windows-style %VAR% references, then makes the path absolute. */
export function expandPath(p) {
  let s = String(p ?? '').trim().replace(/^["']|["']$/g, '')
  if (s === '~' || s.startsWith('~/') || s.startsWith('~\\')) s = path.join(os.homedir(), s.slice(1))
  s = s.replace(/%([A-Za-z_][A-Za-z0-9_]*)%/g, (m, name) => process.env[name] ?? m)
  return path.resolve(s)
}

/** The nearest folder at or above `dir` that holds .obsidian, or null. */
function vaultAbove(dir) {
  let d = dir
  for (;;) {
    try {
      if (fs.statSync(path.join(d, '.obsidian')).isDirectory()) return d
    } catch {
      /* not here */
    }
    const up = path.dirname(d)
    if (up === d) return null
    d = up
  }
}

/** The nearest folder at or above `dir` that exists. */
function existingAncestor(dir) {
  let d = dir
  while (!fs.existsSync(d)) {
    const up = path.dirname(d)
    if (up === d) return null
    d = up
  }
  return d
}

/**
 * Says whether a vault can be created at `target`:
 *   new          the folder doesn't exist yet (missing parent folders are created too)
 *   empty        the folder exists and holds nothing, hidden files included
 *   vault        the folder is already a vault (holds .obsidian)
 *   not-empty    the folder holds files or folders
 *   inside-vault the folder is inside an existing vault
 *   file         a file, not a folder, is at that path
 *   root         a drive or file system root
 *   blocked      a file sits where a parent folder would go
 * ok is true only for new and empty.
 */
export function check(target) {
  const p = expandPath(target)
  const result = { path: p, state: '', ok: false, reason: '', entries: [] }
  const done = (state, reason = '') => Object.assign(result, { state, reason, ok: state === 'new' || state === 'empty' })

  if (path.parse(p).root === p) return done('root', 'A drive or file system root is not a place for a vault. Pick a folder inside it.')
  let stat = null
  try {
    stat = fs.statSync(p)
  } catch {
    stat = null
  }
  if (stat && !stat.isDirectory()) return done('file', 'A file is at that path, not a folder.')
  if (stat) {
    const entries = fs.readdirSync(p)
    if (entries.includes('.obsidian')) return done('vault', 'That folder is already an Obsidian vault.')
    if (entries.length) {
      result.entries = entries.slice(0, 10)
      result.entryCount = entries.length
      return done('not-empty', 'That folder already holds files or folders, and setup never writes into a folder with content.')
    }
  }
  const above = vaultAbove(path.dirname(p))
  if (above) {
    result.vault = above
    return done('inside-vault', `That folder is inside the vault at ${above}. A vault inside another vault confuses Obsidian.`)
  }
  if (!stat) {
    const anc = existingAncestor(path.dirname(p))
    if (anc && !fs.statSync(anc).isDirectory()) return done('blocked', `${anc} is a file, so the folder can't be created there.`)
    return done('new')
  }
  return done('empty')
}

const relFolder = (vault, value, fallback, name) => {
  const f = vaultFolder(vault, value === undefined || value === true || value === '' ? fallback : value, name)
  if (!f) throw new Error(`The ${name} setting can't be the vault folder itself.`)
  return f
}

/** Everything create() would make, as vault-relative folders and files. Writes nothing. */
export function plan(target, opts = {}) {
  const vault = expandPath(target)
  const daily = relFolder(vault, opts.dailyFolder, DEFAULTS.dailyFolder, 'daily notes folder')
  const tools = relFolder(vault, opts.toolsFolder, DEFAULTS.toolsFolder, 'tools folder')
  const tags = relFolder(vault, opts.proposedTagsFolder, DEFAULTS.proposedTagsFolder, 'proposed tags folder')
  const today = opts.today || localDate()

  const folders = [...new Set([...FOLDERS, daily, tools, tags, ...FACETS.map((f) => `${tags}/${f}`)])].sort()
  const files = [
    { rel: 'Start Here.md', text: startHere({ daily, tools, tags, today }) },
    { rel: 'Templates/Daily.md', text: DAILY_TEMPLATE },
    { rel: 'Templates/Project.md', text: PROJECT_TEMPLATE },
    { rel: 'Templates/Tool.md', text: TOOL_TEMPLATE },
    { rel: `${tools}/Code Projects Index.md`, text: codeProjectsIndex(today, tools) },
    { rel: '.obsidian/app.json', text: json({ newFileLocation: 'folder', newFileFolderPath: '00-Inbox', attachmentFolderPath: '00-Inbox' }) },
    { rel: '.obsidian/daily-notes.json', text: json({ folder: daily, format: 'YYYY-MM-DD', template: 'Templates/Daily' }) },
    { rel: '.obsidian/templates.json', text: json({ folder: 'Templates' }) },
  ]
  return { vault, folders, files, settings: { vault_path: vault, daily_notes_folder: daily, tools_folder: tools, proposed_tags_folder: tags } }
}

/** Creates the vault. Throws, having written nothing, unless check() says the folder is new or empty. */
export function create(target, opts = {}) {
  const c = check(target)
  if (!c.ok) {
    const e = new Error(c.reason)
    e.check = c
    throw e
  }
  const p = plan(c.path, opts)
  const out = { vault: p.vault, state: c.state, dryRun: !!opts.dryRun, folders: p.folders, files: p.files.map((f) => f.rel), settings: p.settings }
  if (opts.dryRun) return out

  fs.mkdirSync(p.vault, { recursive: true })
  // Last look before writing: the folder must still be empty (something could have landed since the check).
  if (fs.readdirSync(p.vault).length) throw new Error(`${p.vault} is no longer empty, so nothing was created.`)
  for (const f of p.folders) fs.mkdirSync(path.join(p.vault, ...f.split('/')), { recursive: true })
  for (const f of p.files) {
    const file = path.join(p.vault, ...f.rel.split('/'))
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, f.text, { encoding: 'utf8', flag: 'wx' }) // wx: fail rather than overwrite
  }
  return out
}

// ---------- what goes in the new vault ----------

export const localDate = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const json = (o) => JSON.stringify(o, null, 2) + '\n'

// Obsidian's core Daily notes and Templates plugins fill in {{date:...}} and {{title}}.
export const DAILY_TEMPLATE = `---
tags:
date: {{date:YYYY-MM-DD}}
week: "[[{{date:GGGG-[W]WW}}]]"
---
### ✅ Completed
- TBD
### 📋 To Do
- TBD
`

const PROJECT_TEMPLATE = `---
type: project
status: idea
created: {{date:YYYY-MM-DD}}
tags:
---
# {{title}}

%% Put this note in 10-Projects/{{title}}/. Add an area/ tag and a project/<name> tag under tags:. %%

One or two sentences on what the project is for. Started in [[{{date:YYYY-MM-DD}}]].

## Steps
- TBD

## Open questions
- TBD
`

const TOOL_TEMPLATE = `---
tool: {{title}}
type:
repo:
visibility: private
status: active
updated: {{date:YYYY-MM-DD}}
tags:
---

# {{title}}

%% For a code repo, name this note readme.md in a folder named after the repo, and put the repo's https address in repo:. %%

What it is and who it's for, in two sentences. Started [[{{date:YYYY-MM-DD}}]].

## What it does
- TBD

## Next ideas
- TBD

Related: [[Code Projects Index]].
`

function codeProjectsIndex(today, tools) {
  return `---
updated: ${today}
tags:
---
# Code Projects Index

Every code repo you work in gets a page in this folder, as \`<repo-name>/readme.md\`. Claude Code sessions with the obsidian-vault plugin create the page from the repo's README and add a line here under a theme heading, like this:

\`- [[${tools}/example-repo/readme|Example Repo]]: one-line purpose\`

## Not documented

Repos listed here, each as its name in backticks, never get a page.
`
}

function startHere({ daily, tools, tags, today }) {
  return `---
created: ${today}
tags:
---
# Start here

This vault was set up by the obsidian-vault plugin for Claude Code on [[${today}]]. Claude Code sessions log what they do in your daily note, put to-dos where they belong, and keep a page for every git repo you work in.

## Folders

| Folder | What goes there |
|---|---|
| 00-Inbox | Quick captures and anything that doesn't fit elsewhere yet |
| 10-Projects | One folder per project, with a hub note of the same name |
| 20-Areas | Ongoing responsibilities with no end date (home, health, work) |
| 30-Resources | Reference material; ${tools} holds a page per code repo |
| 40-Archive | Finished or dropped projects and areas |
| ${daily} | One note per day, YYYY-MM-DD.md |
| Tags | One page per tag; ${tags} holds tags you've proposed yourself |
| Templates | Daily, project and tool note templates |

## Tags

Every tag is \`<facet>/<name>\`, lowercase and hyphenated: \`area/\` (life domain), \`with/\` (who it involves), \`objective/\` (a longer goal), \`project/\`, \`technique/\` (a method) and \`tool/\` (a named tool or service). For example \`#area/work\` or \`#tool/github\`. Tags go at the end of a line in daily notes and to-dos, and in the \`tags:\` list of a note's properties.

## Next steps

1. Open this folder in Obsidian with Open folder as vault.
2. Point the plugin at it: in Claude Code, open /plugin, pick obsidian-vault, and set the vault folder to this folder. Then start a new session.
3. For the Kanban view of your to-dos, install the Task Board and Tasks community plugins in Obsidian (Settings, Community plugins).
4. If your team keeps a shared tag registry, install its Tag Registry Client plugin and set the plugin's tag_registry setting.

Every checkbox in the vault is a to-do, so a new one can go in today's daily note under To Do, or in a project's hub note under Steps.
`
}

// ---------- command line ----------

function parseArgs(argv) {
  const out = { _: [] }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (!a.startsWith('--')) {
      out._.push(a)
      continue
    }
    const key = a.slice(2).replace(/-([a-z])/g, (_, c) => c.toUpperCase())
    const next = argv[i + 1]
    if (next === undefined || next.startsWith('--')) out[key] = true
    else {
      out[key] = next
      i++
    }
  }
  return out
}

const USAGE = `Usage:
  node vault-setup.mjs check  --path <folder>
  node vault-setup.mjs create --path <folder> [--daily-folder <folder>] [--tools-folder <folder>]
                              [--proposed-tags-folder <folder>] [--dry-run]

The folder must not exist yet or must be completely empty, and must not be inside another vault.
Folder options default to Daily Notes, 30-Resources/Tools and Tags/_local.`

export async function main(argv) {
  const a = parseArgs(argv)
  const cmd = a._[0]
  if (!cmd || a.help || !['check', 'create'].includes(cmd) || !a.path || a.path === true) {
    console.error(USAGE)
    return 2
  }
  if (cmd === 'check') {
    process.stdout.write(JSON.stringify(check(String(a.path)), null, 2) + '\n')
    return 0
  }
  try {
    const r = create(String(a.path), { dailyFolder: a.dailyFolder, toolsFolder: a.toolsFolder, proposedTagsFolder: a.proposedTagsFolder, dryRun: !!a.dryRun })
    process.stdout.write(JSON.stringify(r, null, 2) + '\n')
    return 0
  } catch (e) {
    if (!e.check) throw e
    process.stdout.write(JSON.stringify({ created: false, ...e.check }, null, 2) + '\n')
    return 3
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  main(process.argv.slice(2)).then(
    (code) => process.exit(code),
    (e) => {
      console.error(`vault-setup: ${e.message}`)
      process.exit(1)
    },
  )
}
