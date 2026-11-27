#!/usr/bin/env node
// Tag grooming for an Obsidian vault that follows a tag registry (registry.json, version 2).
//
//   node tag-groom.mjs inventory --vault <path> [options]        JSON report of tags in use, pages and registry state
//   node tag-groom.mjs review    --vault <path> [options]        writes a dated review note with one checkbox per suggestion
//   node tag-groom.mjs apply     --vault <path> --note <file> [--registry-clone <path>] [--dry-run]
//                                                                applies only the ticked items in that review note
//
// Nothing outside the review note is written until the user ticks an item and runs apply.
// apply never runs git, never deletes a note, never edits a note imported from the registry
// (one with a glossary_hash), and never writes a with/ tag to a registry clone.
// Node 18+ only, no dependencies.

import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

export const DEFAULTS = {
  tagsFolder: 'Tags',
  pageFolder: 'Tags/_local',
  reviewFolder: '00-Inbox/Tag Reviews',
  // Folders whose notes don't count as tag usage. Renames still reach Templates, so new notes get the new tag.
  exclude: ['Templates', 'Scheduled Agents'],
  // Folders a rename never edits: another plugin writes them.
  renameSkip: ['Scheduled Agents'],
  // Not facet tags: Task Board columns and markers. Never suggested for anything.
  ignore: ['waiting', 'important', 'wip', 'review', 'tasknote'],
  facets: ['area', 'with', 'objective', 'project', 'technique', 'tool'],
  // A local tag is worth sharing when it shows up in this many notes on this many different days.
  shareMinNotes: 5,
  shareMinDays: 3,
  // Facets a team can own. with/ (people, named parties) and area/ (core only) are never suggested.
  shareFacets: ['project', 'tool', 'technique', 'objective'],
}

const SEGMENT = /^[a-z0-9]+(-[a-z0-9]+)*$/
const FACET_FIXES = { areas: 'area', projects: 'project', tools: 'tool', techniques: 'technique', objectives: 'objective', tactic: 'technique', tactics: 'technique' }
export const COPY_RE = / \((previous( \d+)?|\d+)\)\.md$/i
export const DAILY_RE = /(?:^|\/)(\d{4}-\d{2}-\d{2})\.md$/
const MARK_RE = /<!--\s*groom:(page|rename|promote)\s+(\S+)(?:\s+(\S+))?\s*-->/
const PLACEHOLDER = '_(fill in)_'
// A tag in note text: # at the start of a line or after whitespace, then letters, digits, _ - /
const TAG_RE = /(^|\s)#([\p{L}\p{N}_\-/]+)/gu

// ---------- small helpers ----------

export const normTag = (t) => String(t).trim().replace(/^#/, '').replace(/\/+$/, '').toLowerCase()
const toPosix = (p) => p.split(path.sep).join('/')
const today = () => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const under = (rel, folder) => {
  const f = folder.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '').toLowerCase()
  const r = rel.toLowerCase()
  return !!f && (r === f || r.startsWith(f + '/'))
}

const BAD_SEGMENT = /[<>:"|?*\u0000-\u001f]/
const DRIVE_RE = /^[A-Za-z]:\//

/**
 * Turns a folder setting into a vault-relative path with / separators. A folder may be given relative
 * to the vault ("Tags/_local") or as a full path inside it ("H:/My Drive/vault/Tags", "C:\\vault\\Tags",
 * "/home/me/vault/Tags"). A full path outside the vault, or a segment that is "..", empty after a drive
 * letter or holds a character Windows can't use in a name (such as ":"), throws, so nothing is ever
 * written to a stray place.
 */
export function vaultFolder(vault, folder, name = 'folder') {
  const raw = String(folder ?? '').trim()
  let f = raw.replace(/\\/g, '/')
  if (DRIVE_RE.test(f) || f.startsWith('/')) {
    const v = path.resolve(vault).replace(/\\/g, '/').replace(/\/+$/, '')
    const fx = f.replace(/\/+$/, '')
    const fold = DRIVE_RE.test(v) || DRIVE_RE.test(fx) ? (x) => x.toLowerCase() : (x) => x
    if (fold(fx) === fold(v)) f = ''
    else if (fold(fx).startsWith(fold(v) + '/')) f = fx.slice(v.length + 1)
    else throw new Error(`The ${name} setting "${raw}" is outside the vault (${v}). Use a folder inside the vault, such as Tags/_local.`)
  }
  const parts = f.split('/').filter((p) => p && p !== '.')
  const bad = parts.find((p) => p === '..' || BAD_SEGMENT.test(p) || /[. ]$/.test(p))
  if (bad !== undefined) throw new Error(`The ${name} setting "${raw}" has an unusable folder name "${bad}".`)
  return parts.join('/')
}

/** DEFAULTS plus opts, with every folder setting made vault-relative (see vaultFolder). */
export function vaultOptions(vault, opts = {}) {
  const o = { ...DEFAULTS, ...opts }
  if (o._vaultFolders === vault) return o
  return {
    ...o,
    tagsFolder: vaultFolder(vault, o.tagsFolder, 'tags folder'),
    pageFolder: vaultFolder(vault, o.pageFolder, 'proposed tags folder'),
    reviewFolder: vaultFolder(vault, o.reviewFolder, 'tag review folder'),
    exclude: o.exclude.map((x) => vaultFolder(vault, x, 'excluded folder')),
    renameSkip: o.renameSkip.map((x) => vaultFolder(vault, x, 'rename-skip folder')),
    _vaultFolders: vault,
  }
}

export function conforming(tag, facets) {
  const parts = tag.split('/')
  return parts.length === 2 && parts.every((s) => SEGMENT.test(s)) && facets.includes(parts[0])
}

/** Reads a text file, remembering BOM and line endings so a write puts them back. */
export function readText(file) {
  let raw = fs.readFileSync(file, 'utf8')
  const bom = raw.charCodeAt(0) === 0xfeff
  if (bom) raw = raw.slice(1)
  const crlf = raw.includes('\r\n')
  return { text: crlf ? raw.replace(/\r\n/g, '\n') : raw, bom, crlf }
}

export function writeText(file, { text, bom, crlf }) {
  let out = crlf ? text.replace(/\n/g, '\r\n') : text
  if (bom) out = '﻿' + out
  fs.writeFileSync(file, out, 'utf8')
}

/** Splits a note into its front matter block (without the --- lines) and body. */
export function splitFrontmatter(text) {
  if (!text.startsWith('---\n')) return { fm: null, body: text, bodyStart: 0 }
  const end = text.indexOf('\n---', 4)
  if (end < 0) return { fm: null, body: text, bodyStart: 0 }
  const after = text.indexOf('\n', end + 4)
  const bodyStart = after < 0 ? text.length : after + 1
  return { fm: text.slice(4, end), body: text.slice(bodyStart), bodyStart }
}

const unquote = (s) => s.trim().replace(/^["']|["']$/g, '').trim()

/** Minimal YAML reading for the keys tag notes use: scalars and string lists (inline or block). */
export function parseFrontmatter(fm) {
  const out = {}
  if (!fm) return out
  const lines = fm.split('\n')
  for (let i = 0; i < lines.length; i++) {
    const m = /^([A-Za-z_][\w-]*):\s*(.*)$/.exec(lines[i])
    if (!m) continue
    const key = m[1]
    const rest = m[2].trim()
    if (rest.startsWith('[')) {
      out[key] = rest.replace(/^\[|\]$/g, '').split(',').map(unquote).filter(Boolean)
    } else if (rest === '') {
      const items = []
      while (i + 1 < lines.length && /^\s*-\s*/.test(lines[i + 1])) items.push(unquote(lines[++i].replace(/^\s*-\s*/, '')))
      out[key] = items.length ? items : ''
    } else {
      out[key] = unquote(rest)
    }
  }
  return out
}

const asList = (v) => (Array.isArray(v) ? v : typeof v === 'string' && v ? v.split(/[\s,]+/) : []).map((x) => x.trim()).filter(Boolean)

/**
 * Splits note body text into segments that may hold tags ('text') and segments that never do
 * ('code': fenced blocks, inline code, HTML comments, wikilinks, markdown link targets).
 */
export function segments(body) {
  const out = []
  const re = /(^|\n)(```|~~~)[^\n]*\n[\s\S]*?(\n\2[^\n]*(?=\n|$)|$)|`[^`\n]*`|<!--[\s\S]*?-->|\[\[[^\]\n]*\]\]|\]\([^)\n]*\)/g
  let last = 0
  let m
  while ((m = re.exec(body))) {
    let start = m.index
    // keep the newline that precedes a fence in the text part
    if (m[1] === '\n') start += 1
    if (start > last) out.push({ kind: 'text', s: body.slice(last, start) })
    out.push({ kind: 'code', s: body.slice(start, m.index + m[0].length) })
    last = m.index + m[0].length
  }
  if (last < body.length) out.push({ kind: 'text', s: body.slice(last) })
  return out
}

/** Tags written in the body, as they appear (without #). */
export function bodyTags(body) {
  const found = []
  for (const seg of segments(body)) {
    if (seg.kind !== 'text') continue
    for (const m of seg.s.matchAll(TAG_RE)) {
      const t = m[2].replace(/\/+$/, '')
      if (t && /[^\d/]/.test(t)) found.push(t)
    }
  }
  return found
}

// ---------- vault scan ----------

export function walk(root, rel = '', out = []) {
  let entries
  try {
    entries = fs.readdirSync(path.join(root, rel), { withFileTypes: true })
  } catch {
    return out
  }
  for (const e of entries) {
    if (e.name.startsWith('.') || e.name === 'node_modules') continue
    const r = rel ? `${rel}/${e.name}` : e.name
    if (e.isDirectory()) walk(root, r, out)
    else if (e.isFile() && e.name.toLowerCase().endsWith('.md')) out.push(r)
  }
  return out
}

/**
 * Scans the vault. Usage is counted outside the tags folder, the review folder, the extra
 * excluded folders and sync/backup copies; tag pages are found anywhere.
 */
export function scanVault(vault, opts = {}) {
  const o = vaultOptions(vault, opts)
  const usage = new Map() // tag -> { notes:Set, days:Set, forms:Set, last, samples:[] }
  const pages = new Map() // tag -> [{ path, imported, status, owner, replaced_by, private }]
  let notesScanned = 0
  for (const rel of walk(vault)) {
    if (COPY_RE.test(rel)) continue
    const file = path.join(vault, rel)
    let text
    try {
      text = readText(file).text
    } catch {
      continue
    }
    const { fm, body } = splitFrontmatter(text)
    const meta = parseFrontmatter(fm)
    for (const a of asList(meta.aliases)) {
      if (!a.startsWith('#')) continue
      const t = normTag(a)
      if (!pages.has(t)) pages.set(t, [])
      pages.get(t).push({
        path: rel,
        imported: !!meta.glossary_hash,
        status: typeof meta.status === 'string' ? meta.status : '',
        owner: typeof meta.owner === 'string' ? meta.owner : '',
        replaced_by: typeof meta.replaced_by === 'string' ? normTag(meta.replaced_by) : '',
        private: meta.private === 'true' || meta.share === 'false',
      })
    }
    if (meta.type === 'tag-review') continue
    if ([o.tagsFolder, o.pageFolder, o.reviewFolder, ...o.exclude].some((f) => under(rel, f))) continue
    notesScanned++
    const dm = DAILY_RE.exec(rel)
    let day = dm ? dm[1] : null
    if (!day) {
      try {
        day = fs.statSync(file).mtime.toISOString().slice(0, 10)
      } catch {
        day = ''
      }
    }
    const fmTags = [...asList(meta.tags), ...asList(meta.tag)].map((t) => t.replace(/^#/, ''))
    const found = [...fmTags, ...bodyTags(body)]
    const lines = body.split('\n')
    for (const raw of found) {
      const t = normTag(raw)
      if (!t) continue
      if (!usage.has(t)) usage.set(t, { notes: new Set(), days: new Set(), forms: new Set(), last: '', samples: [] })
      const u = usage.get(t)
      u.forms.add(raw)
      if (u.notes.has(rel)) continue
      u.notes.add(rel)
      if (day) u.days.add(day)
      if (day > u.last) u.last = day
      if (u.samples.length < 3) {
        const re = new RegExp(`(^|\\s)#${escapeRe(raw)}(?![\\p{L}\\p{N}_\\-/])`, 'u')
        const line = lines.find((l) => re.test(l))
        if (line) u.samples.push(line.trim().replace(/^[-*]\s+(\[.\]\s+)?/, '').slice(0, 200))
      }
    }
  }
  return { usage, pages, notesScanned }
}

// ---------- registry ----------

/** Where to read the registry manifest from: an explicit --registry, else the Tag Registry Client's own settings. */
export function registryLocations(vault, registry) {
  if (registry) return [registry]
  const data = path.join(vault, '.obsidian', 'plugins', 'tag-registry-client', 'data.json')
  try {
    const cfg = JSON.parse(fs.readFileSync(data, 'utf8'))
    return (cfg.sources || [])
      .filter((s) => s && typeof s.repoUrl === 'string' && s.repoUrl.trim() && (s.authMethod || 'https') === 'https')
      .map((s) => ({ repoUrl: s.repoUrl.trim(), ref: s.ref || 'main' }))
  } catch {
    return []
  }
}

/** Repo URL or manifest URL -> an anonymous raw URL for registry.json. Credentials in a URL are dropped. */
export function manifestUrl(loc) {
  const repoUrl = typeof loc === 'string' ? loc : loc.repoUrl
  const ref = typeof loc === 'string' ? 'main' : loc.ref
  const clean = repoUrl.replace(/^(https?:\/\/)[^/@]*@/i, '$1')
  if (/\.json(\?|$)/i.test(clean)) return clean
  const m = /^https:\/\/([^/]+)\/(.+?)(?:\.git)?\/?$/i.exec(clean)
  if (!m) return null
  const host = m[1].toLowerCase()
  return host === 'github.com'
    ? `https://raw.githubusercontent.com/${m[2]}/${encodeURIComponent(ref)}/registry.json`
    : `https://${host}/${m[2]}/-/raw/${encodeURIComponent(ref)}/registry.json`
}

const publicUrl = (u) => u.replace(/^(https?:\/\/)[^/@]*@/i, '$1').replace(/[?#].*$/, '')

async function loadOne(loc) {
  if (typeof loc === 'string' && !/^https?:\/\//i.test(loc)) {
    const p = fs.existsSync(loc) && fs.statSync(loc).isDirectory() ? path.join(loc, 'registry.json') : loc
    return { label: p, manifest: JSON.parse(fs.readFileSync(p, 'utf8')) }
  }
  const url = manifestUrl(loc)
  if (!url) throw new Error('not an https repo or manifest URL')
  const res = await fetch(url, { headers: { accept: 'application/json' } })
  if (!res.ok) throw new Error(`HTTP ${res.status} (a private registry needs a local clone: --registry <folder>)`)
  return { label: publicUrl(url), manifest: await res.json() }
}

/** Loads and merges every registry it can. Falls back to the imported pages in the vault. */
export async function loadRegistry(vault, registry, pages) {
  const reg = { sources: [], errors: [], facets: [], tags: new Map(), teams: [] }
  for (const loc of registryLocations(vault, registry)) {
    try {
      const { label, manifest } = await loadOne(loc)
      if (manifest.version !== 2) throw new Error(`manifest version ${manifest.version} is not supported`)
      reg.sources.push(label)
      for (const f of manifest.facets || []) if (!reg.facets.includes(f)) reg.facets.push(f)
      for (const t of manifest.teams || []) if (!reg.teams.some((x) => x.id === t.id)) reg.teams.push(t)
      for (const t of manifest.tags || []) {
        const k = normTag(t.tag)
        if (!reg.tags.has(k)) reg.tags.set(k, { status: t.status || 'active', replaced_by: t.replaced_by ? normTag(t.replaced_by) : '', source: t.source, definition: t.definition || '' })
      }
    } catch (e) {
      reg.errors.push(`${typeof loc === 'string' ? publicUrl(loc) : publicUrl(loc.repoUrl)}: ${e.message}`)
    }
  }
  if (!reg.sources.length) {
    // offline: the notes the client imported are the registry tags we know about
    reg.sources.push('imported tag pages in the vault (no registry manifest reachable)')
    for (const [t, list] of pages) {
      const imp = list.find((p) => p.imported)
      if (imp) reg.tags.set(t, { status: imp.status || 'active', replaced_by: imp.replaced_by, source: imp.owner, definition: '' })
    }
  }
  if (!reg.facets.length) reg.facets = [...DEFAULTS.facets]
  return reg
}

// ---------- classification ----------

/** A known tag this one is probably a misspelling of, or null. */
export function variantOf(tag, known, facets) {
  const parts = tag.replace(/[_\s]+/g, '-').split('/')
  if (parts.length !== 2) return null
  const facet = FACET_FIXES[parts[0]] || parts[0]
  if (!facets.includes(facet)) return null
  const name = parts[1]
  const cands = [`${facet}/${name}`]
  if (name.endsWith('s')) cands.push(`${facet}/${name.slice(0, -1)}`)
  else cands.push(`${facet}/${name}s`)
  return cands.find((c) => c !== tag && known.has(c)) || null
}

export function classify(scan, reg, opts = {}) {
  const o = { ...DEFAULTS, ...opts }
  const ignore = new Set(o.ignore.map(normTag))
  const known = new Set([...reg.tags.keys(), ...[...scan.pages.keys()]])
  const out = { pages: [], renames: [], share: [], notImported: [], nonconforming: [], ok: 0, ignored: 0 }
  const info = (t, u) => ({ tag: t, notes: u.notes.size, days: u.days.size, last: u.last, samples: u.samples, forms: [...u.forms] })
  const sorted = [...scan.usage].sort((a, b) => b[1].notes.size - a[1].notes.size || a[0].localeCompare(b[0]))
  for (const [t, u] of sorted) {
    if (ignore.has(t)) {
      out.ignored++
      continue
    }
    const r = reg.tags.get(t)
    const local = (scan.pages.get(t) || []).filter((p) => !p.imported)
    const hasPage = scan.pages.has(t)
    if (r) {
      if (r.status === 'deprecated' && r.replaced_by) out.renames.push({ ...info(t, u), to: r.replaced_by, why: 'deprecated in the registry' })
      else if (!hasPage) out.notImported.push({ ...info(t, u), source: r.source })
      else out.ok++
      continue
    }
    const dep = local.find((p) => p.status === 'deprecated' && p.replaced_by)
    if (dep) {
      out.renames.push({ ...info(t, u), to: dep.replaced_by, why: 'its tag page is deprecated' })
      continue
    }
    const v = hasPage ? null : variantOf(t, known, reg.facets)
    if (v) {
      out.renames.push({ ...info(t, u), to: v, why: 'looks like a variant of an existing tag' })
      continue
    }
    if (!conforming(t, reg.facets)) {
      out.nonconforming.push(info(t, u))
      continue
    }
    if (!hasPage) out.pages.push(info(t, u))
    else out.ok++
    const facet = t.split('/')[0]
    const isPrivate = local.some((p) => p.private)
    if (o.shareFacets.includes(facet) && !isPrivate && u.notes.size >= o.shareMinNotes && u.days.size >= o.shareMinDays) {
      out.share.push({ ...info(t, u), hasPage, page: local[0]?.path || '' })
    }
  }
  return out
}

export async function inventory(vault, opts = {}) {
  const o = vaultOptions(vault, opts)
  const scan = scanVault(vault, o)
  const reg = await loadRegistry(vault, o.registry, scan.pages)
  const result = classify(scan, reg, o)
  return {
    generated: today(),
    settings: { tagsFolder: o.tagsFolder, pageFolder: o.pageFolder, reviewFolder: o.reviewFolder, exclude: o.exclude, shareMinNotes: o.shareMinNotes, shareMinDays: o.shareMinDays },
    registry: { sources: reg.sources, errors: reg.errors, facets: reg.facets, tags: reg.tags.size, teams: reg.teams.filter((t) => !t.example).map((t) => t.id) },
    counts: { notesScanned: scan.notesScanned, tagsInUse: scan.usage.size, withPage: [...scan.usage.keys()].filter((t) => scan.pages.has(t)).length },
    ...result,
  }
}

// ---------- review note ----------

const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`
const usageText = (x) => `${plural(x.notes, 'note')}, last ${x.last || 'unknown'}`

// Shown at the top of every review note, so the note explains itself to someone
// who never read the README. Front matter values must stay free of double quotes.
const REVIEW_NEXT_STEP = 'Tick the lines you want, then run /obsidian-vault:groom-tags apply in Claude Code. Unticked lines are skipped.'
const REVIEW_REGISTRY = 'No. Only a ticked team line writes into your local registry clone, and nothing is committed or pushed without your yes.'

export function reviewGuide(pageFolder) {
  return [
    '> [!info] How this review works',
    '> You decide here; nothing changes until you apply, and only ticked lines are done.',
    '> 1. **Tick** the lines you want and edit any definition. You don\'t have to do them all: start with a few new tag pages and leave the rest for another day.',
    '> 2. **Apply** by running `/obsidian-vault:groom-tags apply` in Claude Code. It shows a dry run first, then does only the ticked lines and marks them `(applied <date>)`. Run it again whenever you tick more.',
    '>',
    `> - **New tag pages** only add pages under \`${pageFolder}\`.`,
    '> - **Renames** change the tag in every note that uses it.',
    '> - **Worth sharing with a team** writes into your local registry clone, if you have set one, and Claude asks before any commit, push or merge request. Your tag registry server is never changed from here.',
    '> - **For your information** needs nothing from you.',
  ]
}

export function renderReview(inv) {
  const L = []
  L.push(
    '---', 'tags:', `date: ${inv.generated}`, 'type: tag-review',
    `next_step: "${REVIEW_NEXT_STEP}"`,
    `changes_registry: "${REVIEW_REGISTRY}"`,
    '---', '', `# Tag review ${inv.generated}`, '',
  )
  L.push(...reviewGuide(inv.settings.pageFolder), '')
  L.push(`These checkboxes show up on Task Board unless its scan filters skip \`${inv.settings.reviewFolder}\`.`)
  L.push('')
  L.push(`Scanned ${plural(inv.counts.notesScanned, 'note')}: ${plural(inv.counts.tagsInUse, 'tag')} in use, ${inv.counts.withPage} with a tag page. Registry: ${inv.registry.sources.join('; ')} (${plural(inv.registry.tags, 'tag')}).`)
  if (inv.registry.errors.length) L.push('', `Couldn't read: ${inv.registry.errors.join('; ')}.`)
  L.push('')
  L.push('## New tag pages', '')
  L.push(`Tags you use that no registry defines and that have no page. Each becomes \`${inv.settings.pageFolder}/<facet>/<name>.md\` with \`status: proposed\` and \`owner: local\`, the tag kept as its alias.`)
  L.push('')
  if (inv.pages.length) for (const p of inv.pages) L.push(`- [ ] \`${p.tag}\` (${usageText(p)}). Definition: ${PLACEHOLDER} <!-- groom:page ${p.tag} -->`)
  else L.push('None missing.')
  L.push('', '## Renames', '')
  L.push('Each ticked rename rewrites the tag in every note that uses it (body and `tags:` front matter, not code). A local tag page for the old tag is marked `status: deprecated` with `replaced_by`.')
  L.push('')
  if (inv.renames.length) for (const r of inv.renames) L.push(`- [ ] \`${r.tag}\` → \`${r.to}\` in ${plural(r.notes, 'note')}: ${r.why}. <!-- groom:rename ${r.tag} ${r.to} -->`)
  else L.push('None suggested.')
  L.push('', '## Worth sharing with a team', '')
  L.push(`Local tags used in at least ${plural(inv.settings.shareMinNotes, 'note')} on ${inv.settings.shareMinDays} or more days. A ticked line writes the tag's note into your registry clone under \`teams/<team>/\` with \`status: proposed\`; Claude then shows you the change and asks before any commit, push or merge request. Replace \`TEAM\` with the team id${inv.registry.teams.length ? ` (registry teams: ${inv.registry.teams.join(', ')})` : ''}. People and \`with/\` tags are never suggested.`)
  L.push('')
  if (inv.share.length) for (const s of inv.share) L.push(`- [ ] \`${s.tag}\` (${plural(s.notes, 'note')} on ${plural(s.days, 'day')}) to team \`TEAM\`. Definition: ${PLACEHOLDER} <!-- groom:promote ${s.tag} TEAM -->`)
  else L.push('None yet.')
  L.push('', '## For your information', '')
  if (inv.notImported.length) {
    L.push('Registry tags you use that have no page in the vault yet. Subscribe to their team (or run Import) in Tag Registry Client to get the page; a local page would clash with it.', '')
    for (const n of inv.notImported) L.push(`- \`${n.tag}\` (${usageText(n)}), from \`${n.source}\``)
    L.push('')
  }
  if (inv.nonconforming.length) {
    L.push('Tags that are not `<facet>/<name>` with a registry facet. Left alone unless you add a rename line above.', '')
    for (const n of inv.nonconforming) L.push(`- \`${n.forms[0]}\` (${usageText(n)})`)
    L.push('')
  }
  if (!inv.notImported.length && !inv.nonconforming.length) L.push('Nothing else to report.', '')
  return L.join('\n')
}

export async function writeReview(vault, opts = {}) {
  const o = vaultOptions(vault, opts)
  const inv = await inventory(vault, o)
  const dir = path.join(vault, ...o.reviewFolder.split('/'))
  fs.mkdirSync(dir, { recursive: true })
  let file = path.join(dir, `Tag Review ${inv.generated}.md`)
  for (let n = 2; fs.existsSync(file); n++) file = path.join(dir, `Tag Review ${inv.generated} (${n}).md`)
  fs.writeFileSync(file, renderReview(inv), 'utf8')
  return { note: toPosix(path.relative(vault, file)), inventory: inv }
}

// ---------- apply ----------

/** Ticked, not yet applied items from a review note. */
export function parseReview(text) {
  const items = []
  text.split(/\r?\n/).forEach((line, i) => {
    const m = MARK_RE.exec(line)
    if (!m) return
    const ticked = /^\s*[-*]\s+\[[xX]\]/.test(line)
    const d = /Definition:\s*(.*?)\s*<!--/.exec(line)
    let definition = d ? d[1].trim() : ''
    if (definition === PLACEHOLDER) definition = ''
    items.push({ line: i, ticked, kind: m[1], tag: normTag(m[2]), arg: m[3] ? (m[1] === 'rename' ? normTag(m[3]) : m[3]) : '', definition })
  })
  return items
}

export function tagPageText(tag, { definition = '', owner = 'local', status = 'proposed', rest = '' } = {}) {
  const facet = tag.split('/')[0]
  const head = ['---', `tag: ${tag}`, `aliases: ["#${tag}"]`, `facet: ${facet}`, `status: ${status}`, 'replaced_by:', `owner: ${owner}`, '---', '', `# ${tag}`, '', `Definition: ${definition}`.trimEnd()]
  return head.join('\n') + '\n' + (rest ? '\n' + rest.trim() + '\n' : '')
}

/** Replaces #old with #new in text segments of the body and in the tags front matter. Returns null when unchanged. */
export function renameInNote(text, oldTag, newTag) {
  const { fm, body, bodyStart } = splitFrontmatter(text)
  const bodyRe = new RegExp(`(^|\\s)#${escapeRe(oldTag)}(?![\\p{L}\\p{N}_\\-/])`, 'giu')
  let count = 0
  const newBody = segments(body)
    .map((seg) => (seg.kind === 'text' ? seg.s.replace(bodyRe, (_, pre) => (count++, `${pre}#${newTag}`)) : seg.s))
    .join('')
  let newFm = fm
  if (fm !== null) {
    const item = (v) => {
      const hash = v.trim().startsWith('#') ? '#' : ''
      const q = /^\s*(["'])/.exec(v)?.[1] || ''
      if (normTag(unquote(v)) !== oldTag) return v
      count++
      return v.replace(/\S.*\S|\S/, `${q}${hash}${newTag}${q}`)
    }
    const lines = fm.split('\n')
    let inTags = false
    for (let i = 0; i < lines.length; i++) {
      const km = /^(tags?):(\s*)(.*)$/.exec(lines[i])
      if (km) {
        inTags = km[3].trim() === ''
        if (km[3].trim().startsWith('[')) {
          lines[i] = `${km[1]}:${km[2]}[${km[3].trim().replace(/^\[|\]$/g, '').split(',').map((v, j) => (j ? ' ' : '') + item(v).trim()).join(',')}]`
        } else if (km[3].trim()) {
          lines[i] = `${km[1]}:${km[2]}${km[3].split(/(\s*,\s*|\s+)/).map((v, j) => (j % 2 ? v : item(v))).join('')}`
        }
        continue
      }
      if (inTags && /^\s*-\s*/.test(lines[i])) {
        const p = /^(\s*-\s*)(.*)$/.exec(lines[i])
        lines[i] = p[1] + item(p[2])
      } else if (!/^\s/.test(lines[i])) inTags = false
    }
    newFm = lines.join('\n')
  }
  if (!count) return null
  const head = fm === null ? '' : text.slice(0, bodyStart).replace(fm, () => newFm)
  return { text: head + newBody, count }
}

function setFrontmatterKeys(text, kv) {
  const { fm } = splitFrontmatter(text)
  if (fm === null) return text
  let lines = fm.split('\n')
  for (const [k, v] of Object.entries(kv)) {
    const i = lines.findIndex((l) => l.startsWith(`${k}:`))
    if (i >= 0) lines[i] = `${k}: ${v}`
    else lines.push(`${k}: ${v}`)
  }
  return text.replace(fm, () => lines.join('\n'))
}

function findRegistryTag(clone, tag) {
  const [facet, name] = tag.split('/')
  const hits = []
  const look = (dir) => {
    let entries
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true })
    } catch {
      return
    }
    for (const e of entries) {
      if (!e.isDirectory() || e.name.startsWith('.')) continue
      const p = path.join(dir, e.name)
      if (e.name === facet && fs.existsSync(path.join(p, `${name}.md`))) hits.push(path.join(p, `${name}.md`))
      look(p)
    }
  }
  look(path.join(clone, 'core'))
  look(path.join(clone, 'teams'))
  return hits
}

/**
 * Applies the ticked items of a review note. Returns a report; with dryRun nothing is written.
 */
export async function apply(vault, notePath, opts = {}) {
  const o = vaultOptions(vault, opts)
  const noteFile = path.isAbsolute(notePath) ? notePath : path.join(vault, notePath)
  const note = readText(noteFile)
  const items = parseReview(note.text).filter((x) => x.ticked)
  const report = { note: toPosix(path.relative(vault, noteFile)), dryRun: !!o.dryRun, pages: [], renames: [], promotions: [], skipped: [] }
  if (!items.length) return report
  const scan = scanVault(vault, o)
  const reg = await loadRegistry(vault, o.registry, scan.pages)
  const done = new Set()
  const files = walk(vault).filter((rel) => !COPY_RE.test(rel))

  for (const it of items) {
    if (it.kind === 'page') {
      if (!conforming(it.tag, reg.facets)) report.skipped.push({ item: it.tag, why: 'not <facet>/<name> with a registry facet' })
      else if (scan.pages.has(it.tag)) report.skipped.push({ item: it.tag, why: `already has a page (${scan.pages.get(it.tag)[0].path})` })
      else if (reg.tags.has(it.tag)) report.skipped.push({ item: it.tag, why: 'defined by the registry; import it instead' })
      else {
        const rel = [o.pageFolder, `${it.tag}.md`].filter(Boolean).join('/')
        const file = path.join(vault, ...rel.split('/'))
        if (fs.existsSync(file)) report.skipped.push({ item: it.tag, why: `a note already exists at ${rel}` })
        else {
          if (!o.dryRun) {
            fs.mkdirSync(path.dirname(file), { recursive: true })
            const text = tagPageText(it.tag, { definition: it.definition })
            fs.writeFileSync(file, text, 'utf8')
            // Read it back, so a page that didn't land where Obsidian looks stops the run.
            if (!fs.existsSync(file) || fs.readFileSync(file, 'utf8') !== text) throw new Error(`The tag page for ${it.tag} did not land at ${rel} inside the vault; stopped before writing more.`)
          }
          report.pages.push({ tag: it.tag, path: rel, definition: it.definition })
          done.add(it.line)
        }
      }
    } else if (it.kind === 'rename') {
      if (!it.arg || it.arg === it.tag) {
        report.skipped.push({ item: it.tag, why: 'no new tag given' })
        continue
      }
      const changed = []
      let deprecated = ''
      for (const rel of files) {
        const file = path.join(vault, ...rel.split('/'))
        const t = readText(file)
        const meta = parseFrontmatter(splitFrontmatter(t.text).fm)
        if (meta.glossary_hash || meta.type === 'tag-review') continue // registry notes and review notes stay as they are
        if (o.renameSkip.some((f) => under(rel, f))) continue
        let next = renameInNote(t.text, it.tag, it.arg)
        const isOldPage = asList(meta.aliases).some((a) => normTag(a) === it.tag && a.trim().startsWith('#'))
        if (isOldPage) {
          const base = next ? next.text : t.text
          next = { text: setFrontmatterKeys(base, { status: 'deprecated', replaced_by: it.arg }), count: next ? next.count : 0 }
          deprecated = rel
        }
        if (!next) continue
        if (!o.dryRun) writeText(file, { ...t, text: next.text })
        if (next.count) changed.push({ path: rel, count: next.count })
      }
      report.renames.push({ from: it.tag, to: it.arg, notes: changed.length, changes: changed.reduce((a, c) => a + c.count, 0), files: changed.map((c) => c.path), deprecatedPage: deprecated })
      done.add(it.line)
    } else if (it.kind === 'promote') {
      const team = it.arg
      const facet = it.tag.split('/')[0]
      if (!o.registryClone) report.skipped.push({ item: it.tag, why: 'needs --registry-clone <path to a local clone of the registry>' })
      else if (!team || team === 'TEAM' || !/^[a-z0-9-]+(\/[a-z0-9-]+)*$/.test(team)) report.skipped.push({ item: it.tag, why: 'replace TEAM with the team id' })
      else if (!o.shareFacets.includes(facet)) report.skipped.push({ item: it.tag, why: `${facet}/ tags are not shared from here` })
      else if (!fs.existsSync(path.join(o.registryClone, 'teams', ...team.split('/'), 'team.md'))) report.skipped.push({ item: it.tag, why: `no team ${team} in the registry clone` })
      else if (findRegistryTag(o.registryClone, it.tag).length) report.skipped.push({ item: it.tag, why: 'the registry already defines it' })
      else {
        const local = (scan.pages.get(it.tag) || []).find((p) => !p.imported)
        let definition = it.definition
        let rest = ''
        if (local) {
          const body = splitFrontmatter(readText(path.join(vault, ...local.path.split('/'))).text).body
          const dm = /^Definition:\s*(.*)$/m.exec(body)
          if (!definition && dm) definition = dm[1].trim()
          rest = body.split('\n').filter((l) => /^(Use when|Don't use when|Related):\s*\S/.test(l)).join('\n\n')
        }
        if (!definition) report.skipped.push({ item: it.tag, why: 'needs a definition (edit the line or the tag page)' })
        else {
          const name = it.tag.split('/')[1]
          const rel = ['teams', ...team.split('/'), facet, `${name}.md`].join('/')
          if (!o.dryRun) {
            const file = path.join(o.registryClone, ...rel.split('/'))
            fs.mkdirSync(path.dirname(file), { recursive: true })
            fs.writeFileSync(file, tagPageText(it.tag, { definition, owner: team, rest }), 'utf8')
          }
          report.promotions.push({ tag: it.tag, team, path: rel })
          done.add(it.line)
        }
      }
    }
  }

  if (!o.dryRun && done.size) {
    const stamp = today()
    const lines = note.text.split('\n').map((l, i) => (done.has(i) ? l.replace(MARK_RE, (m) => `(applied ${stamp}) ${m.replace('groom:', 'groom-done:')}`) : l))
    writeText(noteFile, { ...note, text: lines.join('\n') })
  }
  return report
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
      out[key] = key === 'exclude' || key === 'ignore' ? [...(out[key] || []), next] : next
      i++
    }
  }
  return out
}

const USAGE = `Usage:
  node tag-groom.mjs inventory --vault <path> [options]
  node tag-groom.mjs review    --vault <path> [options]
  node tag-groom.mjs apply     --vault <path> --note <review note> [--registry-clone <path>] [--dry-run]

Options:
  --registry <url|path>     registry repo URL, registry.json URL, or a local clone/file
                            (default: the Tag Registry Client's https sources, else imported pages)
  --tags-folder <folder>    where the client imports registry notes (default Tags)
  --page-folder <folder>    where new local tag pages go (default Tags/_local)
  --review-folder <folder>  where review notes go (default 00-Inbox/Tag Reviews)
  --exclude <folder>        another folder whose notes don't count as usage (repeatable)
  --ignore <tag>            another non-facet tag to leave alone (repeatable)
  --share-min-notes <n>     default 5
  --share-min-days <n>      default 3`

export async function main(argv) {
  const a = parseArgs(argv)
  const cmd = a._[0]
  if (!cmd || a.help || !['inventory', 'review', 'apply'].includes(cmd) || !a.vault || a.vault === true) {
    console.error(USAGE)
    return 2
  }
  const vault = path.resolve(String(a.vault))
  if (!fs.existsSync(vault) || !fs.statSync(vault).isDirectory()) {
    console.error(`Vault folder not found: ${vault}`)
    return 2
  }
  const opts = {
    registry: typeof a.registry === 'string' ? a.registry : undefined,
    tagsFolder: typeof a.tagsFolder === 'string' ? a.tagsFolder : DEFAULTS.tagsFolder,
    pageFolder: typeof a.pageFolder === 'string' ? a.pageFolder : DEFAULTS.pageFolder,
    reviewFolder: typeof a.reviewFolder === 'string' ? a.reviewFolder : DEFAULTS.reviewFolder,
    exclude: [...DEFAULTS.exclude, ...(a.exclude || [])],
    ignore: [...DEFAULTS.ignore, ...(a.ignore || [])],
    shareMinNotes: Number(a.shareMinNotes) || DEFAULTS.shareMinNotes,
    shareMinDays: Number(a.shareMinDays) || DEFAULTS.shareMinDays,
    registryClone: typeof a.registryClone === 'string' ? path.resolve(a.registryClone) : undefined,
    dryRun: !!a.dryRun,
  }
  let result
  if (cmd === 'inventory') result = await inventory(vault, opts)
  else if (cmd === 'review') {
    const r = await writeReview(vault, opts)
    const i = r.inventory
    result = { note: r.note, pages: i.pages.length, renames: i.renames.length, share: i.share.length, notImported: i.notImported.length, nonconforming: i.nonconforming.map((n) => ({ tag: n.forms[0], notes: n.notes, samples: n.samples })), pagesToDefine: i.pages.map((p) => ({ tag: p.tag, samples: p.samples })), shareToDefine: i.share.map((s) => ({ tag: s.tag, hasPage: s.hasPage, samples: s.samples })), registry: i.registry }
  } else {
    if (!a.note || a.note === true) {
      console.error('apply needs --note <review note>')
      return 2
    }
    result = await apply(vault, String(a.note), opts)
  }
  process.stdout.write(JSON.stringify(result, null, 2) + '\n')
  return 0
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  main(process.argv.slice(2)).then(
    (code) => process.exit(code),
    (e) => {
      console.error(`tag-groom: ${e.message}`)
      process.exit(1)
    },
  )
}
