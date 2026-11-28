#!/usr/bin/env node
// Creates a new Obsidian vault laid out the way the obsidian-vault plugin expects.
//
//   node vault-setup.mjs check  --path <folder>                    JSON: can a vault be created there?
//   node vault-setup.mjs plugins [--plugin-source public|internal] [--plugin-list <file>]
//                                                                  JSON: the recommended community plugins
//   node vault-setup.mjs create --path <folder> [options] [--dry-run]
//                                                                  creates the folders, templates and starter notes,
//                                                                  and installs the community plugins picked with --plugins
//
// It only ever writes into a folder that does not exist yet or is completely empty (hidden files count),
// never inside another vault, and every file is created with an exclusive write, so nothing that is
// already there can be overwritten. Picked plugins are downloaded before anything is written, so a failed
// download leaves nothing behind. --dry-run lists what would be created, downloads nothing and writes nothing.
// Node 18+ only, no dependencies beyond tag-groom.mjs next to it and ../data/recommended-plugins.json.

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { vaultFolder } from './tag-groom.mjs'

export const DEFAULTS = {
  dailyFolder: 'Daily Notes',
  toolsFolder: '30-Resources/Tools',
  proposedTagsFolder: 'Tags/_local',
  tagReviewFolder: '00-Inbox/Tag Reviews',
  backlogReviewFolder: '00-Inbox/Backlog Grooms',
}

// PARA folders plus the plugin's own. The settings-driven folders are added by plan().
const FOLDERS = ['00-Inbox', '10-Projects', '20-Areas', '30-Resources', '30-Resources/Prompts', '40-Archive', 'Tags', 'Templates']
export const FACETS = ['area', 'with', 'objective', 'project', 'technique', 'tool']

export const DEFAULT_PLUGIN_LIST = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'data', 'recommended-plugins.json')
export const PLUGIN_SOURCES = ['public', 'internal']
// An Obsidian plugin release carries these files; styles.css is optional.
const PLUGIN_FILES = [
  { name: 'manifest.json', required: true },
  { name: 'main.js', required: true },
  { name: 'styles.css', required: false },
]
const MAX_DOWNLOAD = 50 * 1024 * 1024
const ID_RE = /^[a-z0-9][a-z0-9-]*$/
const VERSION_RE = /^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/
const TAG_RE = /^[0-9A-Za-z][0-9A-Za-z._-]*$/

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
  const tagReviews = relFolder(vault, opts.tagReviewFolder, DEFAULTS.tagReviewFolder, 'tag review folder')
  const backlogReviews = relFolder(vault, opts.backlogReviewFolder, DEFAULTS.backlogReviewFolder, 'backlog review folder')
  const today = opts.today || localDate()
  const list = loadPluginList(opts.pluginList)
  const source = opts.pluginSource === undefined || opts.pluginSource === true || opts.pluginSource === '' ? 'public' : String(opts.pluginSource)
  const installs = pickPlugins(list, opts.plugins, source)

  const folders = [...new Set([...FOLDERS, daily, tools, tags, tagReviews, backlogReviews, ...FACETS.map((f) => `${tags}/${f}`)])].sort()
  const files = [
    { rel: 'Start Here.md', text: startHere({ daily, tools, tags, tagReviews, backlogReviews, today, list, installs, source }) },
    { rel: 'Templates/Daily.md', text: DAILY_TEMPLATE },
    { rel: 'Templates/Project.md', text: PROJECT_TEMPLATE },
    { rel: 'Templates/Tool.md', text: TOOL_TEMPLATE },
    { rel: `${tools}/Code Projects Index.md`, text: codeProjectsIndex(today, tools) },
    { rel: '.obsidian/app.json', text: json({ newFileLocation: 'folder', newFileFolderPath: '00-Inbox', attachmentFolderPath: '00-Inbox' }) },
    { rel: '.obsidian/daily-notes.json', text: json({ folder: daily, format: 'YYYY-MM-DD', template: 'Templates/Daily' }) },
    { rel: '.obsidian/templates.json', text: json({ folder: 'Templates' }) },
  ]
  // Listing a plugin here turns it on; Obsidian still asks the user to trust the vault's plugins on first open.
  if (installs.length) files.push({ rel: '.obsidian/community-plugins.json', text: json(installs.map((p) => p.id)) })
  const plugins = installs.map((p) => ({ id: p.id, name: p.name, version: p.version, tag: p.tag, source, repo: p.repos[source] }))
  return {
    vault,
    folders,
    files,
    plugins,
    pluginList: list.file,
    settings: {
      vault_path: vault,
      daily_notes_folder: daily,
      tools_folder: tools,
      proposed_tags_folder: tags,
      tag_review_folder: tagReviews,
      backlog_review_folder: backlogReviews,
    },
  }
}

/**
 * Creates the vault, downloading any picked plugins first. Throws, having written nothing, unless check()
 * says the folder is new or empty and every download worked. opts.fetch replaces the global fetch (tests).
 */
export async function create(target, opts = {}) {
  const c = check(target)
  if (!c.ok) {
    const e = new Error(c.reason)
    e.check = c
    throw e
  }
  const p = plan(c.path, opts)
  const pluginFiles = (rels) => p.plugins.flatMap((x) => rels(x).map((n) => `.obsidian/plugins/${x.id}/${n}`))
  const out = {
    vault: p.vault,
    state: c.state,
    dryRun: !!opts.dryRun,
    folders: p.folders,
    files: [...p.files.map((f) => f.rel), ...pluginFiles(() => ['manifest.json', 'main.js'])],
    plugins: p.plugins,
    settings: p.settings,
  }
  if (p.plugins.length) out.trustPrompt = 'Obsidian asks whether to trust the vault\'s community plugins the first time it opens; they run only after the user chooses Trust author and enable plugins.'
  if (opts.dryRun) {
    if (p.plugins.length) out.note = 'styles.css is added for a plugin whose release has one. Nothing was downloaded.'
    return out
  }

  const downloaded = await downloadPlugins(p.plugins, opts.fetch || globalThis.fetch)
  for (const f of downloaded) p.files.push(f)
  out.files = p.files.map((f) => f.rel)

  fs.mkdirSync(p.vault, { recursive: true })
  // Last look before writing: the folder must still be empty (something could have landed since the check).
  if (fs.readdirSync(p.vault).length) throw new Error(`${p.vault} is no longer empty, so nothing was created.`)
  for (const f of p.folders) fs.mkdirSync(path.join(p.vault, ...f.split('/')), { recursive: true })
  for (const f of p.files) {
    const file = path.join(p.vault, ...f.rel.split('/'))
    fs.mkdirSync(path.dirname(file), { recursive: true })
    // wx: fail rather than overwrite
    if (f.data) fs.writeFileSync(file, f.data, { flag: 'wx' })
    else fs.writeFileSync(file, f.text, { encoding: 'utf8', flag: 'wx' })
  }
  return out
}

// ---------- community plugins ----------

function repoUrl(raw, where) {
  let u
  try {
    u = new URL(String(raw))
  } catch {
    throw new Error(`${where}: "${raw}" is not a web address.`)
  }
  const local = u.hostname === 'localhost' || u.hostname === '127.0.0.1'
  if (u.protocol !== 'https:' && !(local && u.protocol === 'http:')) throw new Error(`${where}: "${raw}" must start with https://.`)
  if (u.username || u.password || u.search || u.hash) throw new Error(`${where}: "${raw}" must be a plain repo address, with no user name, password, ? or #.`)
  return u.href.replace(/\/+$/, '').replace(/\.git$/, '')
}

/** Reads and checks a recommended plugin list (the built-in one unless `file` is given). */
export function loadPluginList(file) {
  const p = file === undefined || file === true || file === '' ? DEFAULT_PLUGIN_LIST : expandPath(file)
  let data
  try {
    data = JSON.parse(fs.readFileSync(p, 'utf8'))
  } catch (e) {
    throw new Error(`Can't read the plugin list ${p}: ${e.message}`)
  }
  if (!data || !Array.isArray(data.plugins)) throw new Error(`The plugin list ${p} has no "plugins" array.`)
  const seen = new Set()
  const plugins = data.plugins.map((x, i) => {
    const where = `${path.basename(p)}, plugin ${i + 1}`
    if (!x || !ID_RE.test(String(x.id))) throw new Error(`${where}: "id" must be the plugin's id, lowercase letters, digits and hyphens.`)
    if (seen.has(x.id)) throw new Error(`${where}: ${x.id} is listed twice.`)
    seen.add(x.id)
    if (!VERSION_RE.test(String(x.version))) throw new Error(`${where} (${x.id}): "version" must be a version such as 1.2.3.`)
    const tag = x.tag === undefined ? String(x.version) : String(x.tag)
    if (!TAG_RE.test(tag)) throw new Error(`${where} (${x.id}): "tag" "${tag}" isn't a release tag.`)
    const repos = {}
    for (const s of PLUGIN_SOURCES) if (x.repos && x.repos[s]) repos[s] = repoUrl(x.repos[s], `${where} (${x.id}), repos.${s}`)
    const clean = (v) => String(v ?? '').replace(/[|\r\n]+/g, ' ').trim()
    return { id: x.id, name: clean(x.name) || x.id, why: clean(x.why), version: String(x.version), tag, repos, pluginBrowser: x.pluginBrowser !== false }
  })
  const sources = { public: 'public GitHub (github.com)', internal: 'your internal GitHub', ...(data.sources || {}) }
  return { file: p, placeholderHost: String(data.placeholderHost || '').toLowerCase(), sources, plugins }
}

/** Why `plugin` can't be installed from `source`, or '' when it can. */
export function sourceProblem(list, plugin, source) {
  const url = plugin.repos[source]
  if (!url) return `${plugin.name} has no ${source} repo address in the plugin list (${list.file}).`
  if (list.placeholderHost && new URL(url).hostname.toLowerCase() === list.placeholderHost) {
    return `${plugin.name}'s ${source} address, ${url}, is still a placeholder. Copy the plugin list (${list.file}) outside the plugin folder, put your internal GitHub's repo addresses in it, and set the plugin's plugin_list setting to the copy.`
  }
  return ''
}

/** Opens the plugin's page in Obsidian's community plugin browser (needs the internet). */
export const pluginPageLink = (id) => `obsidian://show-plugin?id=${encodeURIComponent(id)}`

/**
 * Where a plugin's Start Here link goes. A plugin in Obsidian's community list opens in the plugin browser.
 * One marked "pluginBrowser": false isn't there, so its link opens its pinned release page on public GitHub instead.
 */
export function pluginLink(plugin) {
  if (plugin.pluginBrowser !== false) return pluginPageLink(plugin.id)
  const repo = String(plugin.repos?.public || '').replace(/\/+$/, '')
  return `${repo}/releases/tag/${encodeURIComponent(plugin.tag || plugin.version)}`
}

/** The recommended plugins, with where each would come from and whether it can be installed from there. */
export function listPlugins(file, source = 'public') {
  if (!PLUGIN_SOURCES.includes(source)) throw new Error(`The plugin source must be public or internal, not "${source}".`)
  const list = loadPluginList(file)
  return {
    pluginList: list.file,
    source,
    sourceLabel: list.sources[source],
    plugins: list.plugins.map((p) => {
      const problem = sourceProblem(list, p, source)
      return { id: p.id, name: p.name, why: p.why, version: p.version, repo: p.repos[source] || '', ready: !problem, problem, link: pluginLink(p), inPluginBrowser: p.pluginBrowser !== false }
    }),
  }
}

function pickPlugins(list, picks, source) {
  if (picks === undefined || picks === true || picks === '' || picks === 'none') return []
  if (!PLUGIN_SOURCES.includes(source)) throw new Error(`The plugin source must be public or internal, not "${source}".`)
  const ids = picks === 'all' ? list.plugins.map((p) => p.id) : [...new Set(String(picks).split(',').map((s) => s.trim()).filter(Boolean))]
  return ids.map((id) => {
    const p = list.plugins.find((x) => x.id === id)
    if (!p) throw new Error(`"${id}" isn't in the plugin list. It has: ${list.plugins.map((x) => x.id).join(', ')}.`)
    const why = sourceProblem(list, p, source)
    if (why) throw new Error(why)
    return p
  })
}

function downloadError(message, plugin, url, cause) {
  let hint = ''
  const code = String(cause?.cause?.code || cause?.code || '')
  if (/CERT|SELF_SIGNED/.test(code)) hint = ' If your internal GitHub uses your organization\'s own certificate, point NODE_EXTRA_CA_CERTS at that certificate and try again.'
  else if (cause && (process.env.HTTPS_PROXY || process.env.https_proxy)) hint = ' Node\'s built-in download ignores HTTPS_PROXY unless NODE_USE_ENV_PROXY=1 is set (Node 24 or later); set it and try again.'
  const e = new Error(`${message}${hint}`)
  e.download = { plugin: plugin.id, url }
  return e
}

/** Fetches each plugin's release files into memory and checks its manifest. Writes nothing. */
export async function downloadPlugins(plugins, fetchFn = globalThis.fetch) {
  if (!plugins.length) return []
  if (typeof fetchFn !== 'function') throw downloadError('This Node.js has no fetch; Node 18 or later is needed to download plugins.', plugins[0], '')
  const out = []
  for (const p of plugins) {
    for (const f of PLUGIN_FILES) {
      const url = `${p.repo}/releases/download/${encodeURIComponent(p.tag)}/${f.name}`
      let res
      try {
        res = await fetchFn(url, { redirect: 'follow', signal: AbortSignal.timeout(60000) })
      } catch (e) {
        throw downloadError(`Couldn't download ${p.name} from ${url}: ${e.cause?.message || e.message}.`, p, url, e)
      }
      if (res.status === 404 && !f.required) continue
      if (!res.ok) throw downloadError(`Couldn't download ${p.name}: ${url} answered ${res.status}. Check that release ${p.tag} exists there and has ${f.name}.`, p, url)
      const data = Buffer.from(await res.arrayBuffer())
      if (data.length > MAX_DOWNLOAD) throw downloadError(`${p.name}'s ${f.name} is over 50 MB, so it wasn't used.`, p, url)
      if (f.name === 'manifest.json') {
        let m
        try {
          m = JSON.parse(data.toString('utf8'))
        } catch {
          throw downloadError(`${url} isn't a plugin manifest (not JSON). A sign-in page in its place usually means the repo needs a sign-in.`, p, url)
        }
        if (m.id !== p.id || m.version !== p.version) {
          throw downloadError(`${url} is ${m.id || 'an unnamed plugin'} ${m.version || ''}, not ${p.id} ${p.version}, so it wasn't installed.`.replace(/ ,/, ','), p, url)
        }
      }
      out.push({ rel: `.obsidian/plugins/${p.id}/${f.name}`, data })
    }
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

function pluginSection(list, installs, source) {
  const done = new Set(installs.map((p) => p.id))
  const label = list.sources[source] || source
  const rows = list.plugins.map((p) => `| [${p.name}](${pluginLink(p)}) | ${p.why || ' '} | ${done.has(p.id) ? `Installed, version ${p.version}, from ${label}` : 'Not installed'} |`)
  const intro = installs.length
    ? `Setup installed ${installs.map((p) => p.name).join(' and ')} from ${label} and turned ${installs.length > 1 ? 'them' : 'it'} on. The first time you open this vault, Obsidian asks whether you trust its plugins: choose **Trust author and enable plugins** to use ${installs.length > 1 ? 'them' : 'it'}, or keep restricted mode and they stay off.`
    : 'These community plugins work well with this vault. None are installed yet.'
  const how =
    source === 'internal'
      ? `The links open each plugin's page in Obsidian's plugin browser, which needs the internet, so on your internal network they won't open. To add one there, copy its release files (manifest.json, main.js and styles.css if it has one) from your internal GitHub into .obsidian/plugins/<id>/, then turn it on in Settings, Community plugins.`
      : `To install one, click its name: Obsidian opens its page in the plugin browser, where you choose Install and then Enable. The links need the internet.`
  const unlisted = list.plugins.filter((p) => p.pluginBrowser === false && !done.has(p.id))
  const manual = unlisted.length
    ? `\n\n${unlisted.map((p) => p.name).join(' and ')} ${unlisted.length > 1 ? "aren't" : "isn't"} in Obsidian's plugin browser, so ${unlisted.length > 1 ? 'their links open their' : 'its link opens its'} release page on GitHub instead. To add ${unlisted.length > 1 ? 'one' : 'it'}, download manifest.json, main.js and styles.css from that page into .obsidian/plugins/<id>/, then turn it on in Settings, Community plugins.`
    : ''
  return `## Community plugins

${intro}

| Plugin | What it's for | Status |
|---|---|---|
${rows.join('\n')}

${how}${source === 'internal' ? '' : manual}
`
}

function startHere({ daily, tools, tags, tagReviews = DEFAULTS.tagReviewFolder, backlogReviews = DEFAULTS.backlogReviewFolder, today, list, installs = [], source = 'public' }) {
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
| ${tagReviews} | Dated tag review notes from /obsidian-vault:groom-tags |
| ${backlogReviews} | Dated backlog groom notes from /obsidian-vault:groom-backlog |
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
3. For the Kanban view of your to-dos and the other suggested plugins, see Community plugins below.
4. If your team keeps a shared tag registry, install its Tag Registry Client plugin and set the plugin's tag_registry setting.

Every checkbox in the vault is a to-do, so a new one can go in today's daily note under To Do, or in a project's hub note under Steps.

${list ? pluginSection(list, installs, source) : ''}`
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
  node vault-setup.mjs check   --path <folder>
  node vault-setup.mjs plugins [--plugin-source public|internal] [--plugin-list <file>]
  node vault-setup.mjs create  --path <folder> [--daily-folder <folder>] [--tools-folder <folder>]
                               [--proposed-tags-folder <folder>] [--tag-review-folder <folder>]
                               [--backlog-review-folder <folder>]
                               [--plugins <id,id,...|all|none>] [--plugin-source public|internal]
                               [--plugin-list <file>] [--dry-run]

The folder must not exist yet or must be completely empty, and must not be inside another vault.
Folder options default to Daily Notes, 30-Resources/Tools, Tags/_local, 00-Inbox/Tag Reviews
and 00-Inbox/Backlog Grooms. Plugins are installed only
when --plugins names them, from public GitHub unless --plugin-source internal; the list of recommended
plugins and their repo addresses is data/recommended-plugins.json unless --plugin-list names another.`

export async function main(argv) {
  const a = parseArgs(argv)
  const cmd = a._[0]
  if (!cmd || a.help || !['check', 'create', 'plugins'].includes(cmd) || (cmd !== 'plugins' && (!a.path || a.path === true))) {
    console.error(USAGE)
    return 2
  }
  if (cmd === 'plugins') {
    const source = a.pluginSource === undefined || a.pluginSource === true ? 'public' : String(a.pluginSource)
    process.stdout.write(JSON.stringify(listPlugins(a.pluginList, source), null, 2) + '\n')
    return 0
  }
  if (cmd === 'check') {
    process.stdout.write(JSON.stringify(check(String(a.path)), null, 2) + '\n')
    return 0
  }
  try {
    const r = await create(String(a.path), {
      dailyFolder: a.dailyFolder,
      toolsFolder: a.toolsFolder,
      proposedTagsFolder: a.proposedTagsFolder,
      tagReviewFolder: a.tagReviewFolder,
      backlogReviewFolder: a.backlogReviewFolder,
      plugins: a.plugins,
      pluginSource: a.pluginSource,
      pluginList: a.pluginList,
      dryRun: !!a.dryRun,
    })
    process.stdout.write(JSON.stringify(r, null, 2) + '\n')
    return 0
  } catch (e) {
    if (e.download) {
      process.stdout.write(JSON.stringify({ created: false, state: 'download-failed', reason: e.message, ...e.download }, null, 2) + '\n')
      return 4
    }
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
