#!/usr/bin/env node
// Backlog grooming for an Obsidian vault whose to-dos are Markdown checkboxes shown on Task Board.
//
//   node backlog-groom.mjs inventory --vault <path> [options]        JSON report of open to-dos and suggestions
//   node backlog-groom.mjs review    --vault <path> [options]        writes a dated review note with one checkbox per suggestion
//   node backlog-groom.mjs apply     --vault <path> --note <file> [--dry-run]
//                                                                    applies only the ticked items in that review note
//
// Nothing outside the review note is written until the user ticks an item and runs apply.
// apply never deletes a note or a to-do line: a to-do is ticked ([x]) or cancelled ([-]), a checklist box
// becomes a plain bullet, a bare to-do gains only [[links]] and #tags, and an old sync copy is moved to
// Obsidian's own trash folder (.trash in the vault), where it can be restored.
// Node 18+ only, no dependencies beyond tag-groom.mjs next to it.

import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { vaultFolder, splitFrontmatter, parseFrontmatter, bodyTags, readText, writeText, walk, COPY_RE, DAILY_RE } from './tag-groom.mjs'

export const DEFAULTS = {
  reviewFolder: '00-Inbox/Backlog Grooms',
  dailyFolder: 'Daily Notes',
  resourcesFolder: '30-Resources',
  tagsFolder: 'Tags',
  tagReviewFolder: '00-Inbox/Tag Reviews',
  // Folders whose checkboxes are not backlog: templates and another plugin's output.
  exclude: ['Templates', 'Scheduled Agents'],
  // A run of at least this many open boxes in a reference note reads as a checklist of steps.
  checklistMin: 3,
  // Headings under which boxes in a reference note are real to-dos (device upkeep, tool ideas).
  taskHeadings: ['maintenance', 'next ideas', 'ideas', 'to do', 'todo', 'tasks', 'backlog'],
}

const REVIEW_TYPES = ['backlog-groom', 'tag-review']
const TASK_RE = /^(\s*)([-*+]|\d+[.)])\s+\[(.)\](?=\s|$)\s?(.*)$/
const CLOSED = new Set(['x', 'X', '-'])
const FIELD_RE = /\s(📅|⏳|🛫|✅|➕|❌|⏫|🔼|🔽|🔺|⏬|🔁|🆔|⛔)/u
const DUE_RE = /📅\s*(\d{4}-\d{2}-\d{2})/u
const MARK_RE = /<!--\s*backlog:(done|dup|overdue|link|checklist|copy)\s+(\S+)(?:\s+(\S+))?\s*-->/
const PLACEHOLDER = '_(fill in)_'

// ---------- small helpers ----------

const toPosix = (p) => p.split(path.sep).join('/')
export const localDate = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const under = (rel, folder) => {
  const f = folder.toLowerCase()
  const r = rel.toLowerCase()
  return !!f && (r === f || r.startsWith(f + '/'))
}
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`
const boxes = (n, adj = '') => `${n} ${adj ? adj + ' ' : ''}box${n === 1 ? '' : 'es'}`
const asList = (v) => (Array.isArray(v) ? v : typeof v === 'string' && v ? v.split(/[\s,]+/) : []).map((x) => x.trim().replace(/^#/, '')).filter(Boolean)

/** FNV-1a, 8 hex digits: identifies a to-do line in a review note without copying its text into the marker. */
export function lineHash(s) {
  let h = 0x811c9dc5
  for (const ch of String(s).trim()) {
    h ^= ch.codePointAt(0)
    h = Math.imul(h, 0x01000193) >>> 0
  }
  return h.toString(16).padStart(8, '0')
}

export const makeRef = (rel, line, raw) => `${encodeURIComponent(rel)}:${line + 1}:${lineHash(raw)}`
export function parseRef(ref) {
  const m = /^(.+):(\d+):([0-9a-f]{8})$/.exec(ref || '')
  if (!m) return null
  try {
    return { path: decodeURIComponent(m[1]), line: Number(m[2]) - 1, hash: m[3] }
  } catch {
    return null
  }
}

/** A to-do's words for matching: no tags, link syntax, emoji fields or punctuation, lowercase. */
export function normText(text) {
  return String(text)
    .replace(/\[\[([^\]|]*)\|([^\]]*)\]\]/g, '$2')
    .replace(/\[\[([^\]]*)\]\]/g, '$1')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/🔁.*$/u, '')
    .replace(/(📅|⏳|🛫|✅|➕|❌)\s*\d{4}-\d{2}-\d{2}/gu, '')
    .replace(/(^|\s)#[\p{L}\p{N}_\-/]+/gu, ' ')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
}

/** True when a to-do has no link and no facet tag, so nothing ties it to a note or a part of life. */
export function isBare(text) {
  if (/\[\[|\]\(|https?:\/\//.test(text)) return false
  return !bodyTags(text).some((t) => t.includes('/'))
}

/** Normalised options with every folder made vault-relative. */
export function backlogOptions(vault, opts = {}) {
  const o = { ...DEFAULTS, ...opts }
  if (o._vaultFolders === vault) return o
  return {
    ...o,
    reviewFolder: vaultFolder(vault, o.reviewFolder, 'backlog review folder'),
    dailyFolder: vaultFolder(vault, o.dailyFolder, 'daily notes folder'),
    resourcesFolder: vaultFolder(vault, o.resourcesFolder, 'resources folder'),
    tagsFolder: vaultFolder(vault, o.tagsFolder, 'tags folder'),
    tagReviewFolder: vaultFolder(vault, o.tagReviewFolder, 'tag review folder'),
    exclude: o.exclude.map((x) => vaultFolder(vault, x, 'excluded folder')),
    taskHeadings: o.taskHeadings.map((h) => h.toLowerCase()),
    _vaultFolders: vault,
  }
}

/** Checkbox lines of a note body, skipping fenced code. Line numbers count from the top of the file. */
export function taskLines(text) {
  const out = []
  const lines = text.split('\n')
  const { fm, bodyStart } = splitFrontmatter(text)
  const first = fm === null ? 0 : text.slice(0, bodyStart).split('\n').length - 1
  let fence = null
  let heading = ''
  for (let i = first; i < lines.length; i++) {
    const l = lines[i]
    const f = /^\s*(```|~~~)/.exec(l)
    if (f) {
      if (!fence) fence = f[1]
      else if (f[1] === fence) fence = null
      continue
    }
    if (fence) continue
    const h = /^#{1,6}\s+(.*?)\s*#*\s*$/.exec(l)
    if (h) {
      heading = h[1].replace(/[^\p{L}\p{N} ]/gu, '').trim()
      continue
    }
    const m = TASK_RE.exec(l)
    if (m) out.push({ line: i, raw: l, indent: m[1], status: m[3], text: m[4].trim(), heading })
  }
  return out
}

// ---------- vault scan ----------

export function scanVault(vault, opts = {}) {
  const o = backlogOptions(vault, opts)
  const open = []
  const done = []
  const copies = []
  const names = new Map() // lowercased basename -> [{ name, link }]
  const noise = { reviewBoxes: 0, reviewNotes: 0 }
  let notesScanned = 0
  for (const rel of walk(vault)) {
    if ([o.tagsFolder, ...o.exclude].some((f) => under(rel, f))) continue
    let text
    try {
      text = readText(path.join(vault, ...rel.split('/'))).text
    } catch {
      continue
    }
    const meta = parseFrontmatter(splitFrontmatter(text).fm)
    const tasks = taskLines(text)
    const openHere = tasks.filter((t) => !CLOSED.has(t.status))
    if (REVIEW_TYPES.includes(meta.type) || under(rel, o.tagReviewFolder)) {
      noise.reviewNotes++
      noise.reviewBoxes += openHere.length
      continue
    }
    if (COPY_RE.test(rel)) {
      if (!openHere.length) continue
      const original = rel.replace(COPY_RE, '.md')
      const origFile = path.join(vault, ...original.split('/'))
      let same = false
      const exists = fs.existsSync(origFile)
      if (exists) {
        try {
          same = readText(origFile).text.trim() === text.trim()
        } catch {}
      }
      copies.push({ path: rel, open: openHere.length, original, originalExists: exists, same })
      continue
    }
    notesScanned++
    const dm = DAILY_RE.exec(rel)
    const day = dm && under(rel, o.dailyFolder) ? dm[1] : null
    if (!day) {
      const base = path.posix.basename(rel, '.md')
      const name = base.toLowerCase() === 'readme' ? path.posix.basename(path.posix.dirname(rel)) : base
      const link = base.toLowerCase() === 'readme' ? `[[${rel.slice(0, -3)}|${name}]]` : null
      const k = name.toLowerCase()
      if (!names.has(k)) names.set(k, [])
      names.get(k).push({ name, link, rel })
    }
    const noteTags = asList(meta.tags)
    const resource = under(rel, o.resourcesFolder)
    for (const t of tasks) {
      const item = { ...t, path: rel, day, resource, noteTags, norm: normText(t.text), due: DUE_RE.exec(t.text)?.[1] || '' }
      if (CLOSED.has(t.status)) {
        if (t.status !== '-') done.push(item)
      } else open.push(item)
    }
  }
  return { open, done, copies, names, noise, notesScanned }
}

// ---------- classification ----------

function linkTo(rel) {
  const target = rel.replace(/\.md$/i, '')
  const base = path.posix.basename(target)
  const label = base.toLowerCase() === 'readme' ? path.posix.basename(path.posix.dirname(target)) : base
  return target === label ? `[[${target}]]` : `[[${target}|${label}]]`
}

function candidatesFor(text, names) {
  const t = ` ${text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ')} `
  const hits = []
  for (const [k, list] of names) {
    if (k.length < 4 || /^\d{4}-\d{2}-\d{2}$/.test(k)) continue
    const words = k.replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
    if (!words || !t.includes(` ${words} `)) continue
    const n = list[0]
    hits.push(n.link || (list.length > 1 ? `[[${n.rel.slice(0, -3)}|${n.name}]]` : `[[${n.name}]]`))
  }
  return hits.sort((a, b) => b.length - a.length).slice(0, 3)
}

/** Picks which copy of a repeated to-do stays open: a project or other note over a daily note, else the newest day. */
function keeper(group) {
  const notDaily = group.filter((t) => !t.day)
  if (notDaily.length) return notDaily[0]
  return [...group].sort((a, b) => (b.day || '').localeCompare(a.day || '') || a.line - b.line)[0]
}

export function classify(scan, opts = {}) {
  const o = { ...DEFAULTS, ...opts }
  const today = o.today || localDate()
  const headings = new Set((o.taskHeadings || DEFAULTS.taskHeadings).map((h) => h.toLowerCase()))
  const used = new Set()
  const key = (t) => `${t.path}:${t.line}`
  const out = { done: [], dup: [], overdue: [], bare: [], checklists: [], copies: [], copiesWithoutOriginal: [] }

  // Checklists first: their boxes are steps, so they are kept out of every other list.
  const byNote = new Map()
  for (const t of scan.open) {
    if (!byNote.has(t.path)) byNote.set(t.path, [])
    byNote.get(t.path).push(t)
  }
  for (const [rel, list] of byNote) {
    if (!list[0].resource) continue
    let run = []
    const flush = () => {
      if (run.length >= o.checklistMin && !headings.has(run[0].heading.toLowerCase())) {
        out.checklists.push({ path: rel, line: run[0].line, raw: run[0].raw, count: run.length, heading: run[0].heading, ref: makeRef(rel, run[0].line, run[0].raw) })
        for (const t of run) used.add(key(t))
      }
      run = []
    }
    for (const t of list) {
      const prev = run[run.length - 1]
      if (prev && (t.line !== prev.line + 1 || t.heading !== prev.heading)) flush()
      run.push(t)
    }
    flush()
  }

  // Looks done: the same words are ticked somewhere else.
  const doneBy = new Map()
  for (const d of scan.done) if (d.norm.length >= 3 && !doneBy.has(d.norm)) doneBy.set(d.norm, d)
  for (const t of scan.open) {
    if (used.has(key(t))) continue
    const d = doneBy.get(t.norm)
    if (d && key(d) !== key(t)) {
      out.done.push({ ...t, ref: makeRef(t.path, t.line, t.raw), donePath: d.path })
      used.add(key(t))
    }
  }

  // Repeated: the same words open in more than one place.
  const groups = new Map()
  for (const t of scan.open) {
    if (used.has(key(t)) || t.norm.length < 3) continue
    if (!groups.has(t.norm)) groups.set(t.norm, [])
    groups.get(t.norm).push(t)
  }
  for (const g of groups.values()) {
    if (g.length < 2) continue
    const keep = keeper(g)
    for (const t of g) {
      if (t === keep) continue
      out.dup.push({ ...t, ref: makeRef(t.path, t.line, t.raw), keepPath: keep.path })
      used.add(key(t))
    }
  }

  // Overdue: a due date before today.
  for (const t of scan.open) {
    if (used.has(key(t)) || !t.due || t.due >= today) continue
    out.overdue.push({ ...t, ref: makeRef(t.path, t.line, t.raw) })
    used.add(key(t))
  }

  // Bare: nothing ties the to-do to a note or a facet.
  for (const t of scan.open) {
    if (used.has(key(t)) || !t.text || !isBare(t.text)) continue
    const siblings = new Map()
    for (const s of byNote.get(t.path) || []) for (const tag of bodyTags(s.text)) if (tag.includes('/')) siblings.set(tag, (siblings.get(tag) || 0) + 1)
    out.bare.push({
      ...t,
      ref: makeRef(t.path, t.line, t.raw),
      candidates: candidatesFor(t.text, scan.names),
      siblingTags: [...siblings].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([tag]) => tag),
    })
  }

  for (const c of scan.copies) (c.originalExists ? out.copies : out.copiesWithoutOriginal).push(c)
  return out
}

export function inventory(vault, opts = {}) {
  const o = backlogOptions(vault, opts)
  const scan = scanVault(vault, o)
  const result = classify(scan, o)
  return {
    generated: o.today || localDate(),
    settings: { reviewFolder: o.reviewFolder, dailyFolder: o.dailyFolder, resourcesFolder: o.resourcesFolder, tagReviewFolder: o.tagReviewFolder, exclude: o.exclude },
    counts: {
      notesScanned: scan.notesScanned,
      open: scan.open.length,
      inChecklists: result.checklists.reduce((a, c) => a + c.count, 0),
      inCopies: scan.copies.reduce((a, c) => a + c.open, 0),
      inReviewNotes: scan.noise.reviewBoxes,
      reviewNotes: scan.noise.reviewNotes,
    },
    ...result,
  }
}

// ---------- review note ----------

// The to-do's words only: Task Board would read dates and tags in a review line as the review card's own,
// so emoji fields and tags are left out (the link and line number say which to-do it is).
const shown = (text) => {
  const t = String(text)
    .replace(/🔁.*$/u, '')
    .replace(/(📅|⏳|🛫|✅|➕|❌)\s*\d{4}-\d{2}-\d{2}/gu, '')
    .replace(/[⏫🔼🔽🔺⏬]/gu, '')
    .replace(/(^|\s)#[\p{L}\p{N}_\-/]+/gu, '')
    .replace(/`/g, "'")
    .replace(/<!--|-->/g, '')
    .replace(/\s+/g, ' ')
    .trim()
  return '`' + (t.length > 140 ? t.slice(0, 139) + '…' : t) + '`'
}
const where = (t) => `${linkTo(t.path)} line ${t.line + 1}`

const REVIEW_NEXT_STEP = 'Tick the lines you want, then run /obsidian-vault:groom-backlog apply in Claude Code. Unticked lines are skipped.'

export function reviewGuide() {
  return [
    '> [!info] How this review works',
    '> You decide here; nothing in your other notes changes until you apply, and only ticked lines are done.',
    '> 1. **Tick** the lines you want. Edit any `Add:` text first if you want different links or tags. You don\'t have to do them all.',
    '> 2. **Apply** by running `/obsidian-vault:groom-backlog apply` in Claude Code. It shows a dry run first, then does only the ticked lines and marks them `(applied <date>)`. Run it again whenever you tick more.',
    '>',
    '> - **Looks done** ticks the open to-do (`[x]`, with today\'s ✅ date).',
    '> - **Repeated** and **Overdue** cancel that to-do (`[-]`). The line stays in its note; it just leaves the backlog.',
    '> - **Bare to-dos** add the `Add:` links and tags to the to-do, before any dates.',
    '> - **Checklists** turn those boxes into plain bullets, so they leave Task Board.',
    '> - **Old copies** move the copy to Obsidian\'s trash folder (`.trash` in the vault). You can restore it from there.',
    '> - **For your information** needs nothing from you.',
  ]
}

export function renderReview(inv) {
  const c = inv.counts
  const L = []
  L.push('---', 'tags:', `date: ${inv.generated}`, 'type: backlog-groom', `next_step: "${REVIEW_NEXT_STEP}"`, '---', '', `# Backlog groom ${inv.generated}`, '')
  L.push(...reviewGuide(), '')
  L.push('These checkboxes show up on Task Board unless its scan filters skip notes named `Backlog Groom`.')
  L.push('')
  const real = c.open - c.inChecklists
  L.push(`Scanned ${plural(c.notesScanned, 'note')}: ${plural(real, 'open to-do')} in your backlog${c.inChecklists ? `, plus ${boxes(c.inChecklists)} in checklists` : ''}. Not counted: ${boxes(c.inCopies, 'open')} in old copies and ${boxes(c.inReviewNotes, 'open')} in review notes.`)
  L.push('')

  L.push('## Looks done', '', 'Open here, but the same to-do is ticked in another note.', '')
  if (inv.done.length) for (const t of inv.done) L.push(`- [ ] ${shown(t.text)} in ${where(t)}: ticked in ${linkTo(t.donePath)}. <!-- backlog:done ${t.ref} -->`)
  else L.push('None found.')

  L.push('', '## Repeated', '', 'The same to-do is open in more than one note. A ticked line cancels that copy; the one named as kept stays open.', '')
  if (inv.dup.length) for (const t of inv.dup) L.push(`- [ ] ${shown(t.text)} in ${where(t)}: also open in ${linkTo(t.keepPath)} (kept). <!-- backlog:dup ${t.ref} -->`)
  else L.push('None found.')

  L.push('', '## Overdue', '', 'The 📅 due date has passed. A ticked line cancels the to-do. To keep one with a new date, leave it unticked and change its date in its note.', '')
  if (inv.overdue.length) for (const t of [...inv.overdue].sort((a, b) => a.due.localeCompare(b.due))) L.push(`- [ ] ${shown(t.text)} in ${where(t)}, due ${t.due}. <!-- backlog:overdue ${t.ref} -->`)
  else L.push('None.')

  L.push('', '## Bare to-dos', '', 'No link and no facet tag, so nothing says what the to-do belongs to. A ticked line adds what follows `Add:` (only `[[links]]` and `#tags`); a line still showing the placeholder is skipped.', '')
  if (inv.bare.length) for (const t of inv.bare) L.push(`- [ ] ${shown(t.text)} in ${where(t)}. Add: ${PLACEHOLDER} <!-- backlog:link ${t.ref} -->`)
  else L.push('None.')

  L.push('', '## Checklists that aren\'t to-dos', '', `Runs of checkboxes in reference notes under \`${inv.settings.resourcesFolder}\` that read as steps rather than tasks. A ticked line turns those boxes into plain bullets.`, '')
  if (inv.checklists.length) for (const k of inv.checklists) L.push(`- [ ] ${linkTo(k.path)}: ${boxes(k.count)} from line ${k.line + 1}${k.heading ? ` under "${k.heading}"` : ''} become plain bullets. <!-- backlog:checklist ${k.ref} ${k.count} -->`)
  else L.push('None found.')

  L.push('', '## Old copies', '', 'Sync or backup copies (` (1)`, ` (previous)`) that still hold open boxes, so those to-dos show twice on Task Board. A ticked line moves the copy to `.trash` in the vault.', '')
  if (inv.copies.length) for (const k of inv.copies) L.push(`- [ ] ${linkTo(k.path)}: ${boxes(k.open, 'open')}, ${k.same ? 'same text as' : 'differs from'} ${linkTo(k.original)}. <!-- backlog:copy ${encodeURIComponent(k.path)} -->`)
  else L.push('None found.')

  L.push('', '## For your information', '')
  const fyi = []
  if (c.inReviewNotes) fyi.push(`- ${plural(c.reviewNotes, 'review note')} (tag reviews and backlog grooms) hold ${boxes(c.inReviewNotes, 'open')}. A Task Board filter on file path that skips \`Tag Reviews\` and \`Backlog Groom\` keeps them off your board.`)
  for (const k of inv.copiesWithoutOriginal) fyi.push(`- ${linkTo(k.path)} looks like a copy, but its original \`${k.original}\` is missing, so it may be the only version. Rename it if it is the one you keep.`)
  L.push(...(fyi.length ? fyi : ['Nothing else to report.']), '')
  return L.join('\n')
}

export function writeReview(vault, opts = {}) {
  const o = backlogOptions(vault, opts)
  const inv = inventory(vault, o)
  const dir = path.join(vault, ...o.reviewFolder.split('/').filter(Boolean))
  fs.mkdirSync(dir, { recursive: true })
  // A second note on the same day is "-2", never " (2)", which would look like a sync copy.
  let file = path.join(dir, `Backlog Groom ${inv.generated}.md`)
  for (let n = 2; fs.existsSync(file); n++) file = path.join(dir, `Backlog Groom ${inv.generated}-${n}.md`)
  fs.writeFileSync(file, renderReview(inv), 'utf8')
  return { note: toPosix(path.relative(vault, file)), inventory: inv }
}

// ---------- apply ----------

/** Every marked line of a review note, with whether it is ticked and any Add: text. */
export function parseReview(text) {
  const items = []
  text.split(/\r?\n/).forEach((line, i) => {
    const m = MARK_RE.exec(line)
    if (!m) return
    const ticked = /^\s*[-*]\s+\[[xX]\]/.test(line)
    const a = /Add:\s*(.*?)\s*<!--/.exec(line)
    let add = a ? a[1].trim() : ''
    if (add === PLACEHOLDER || add.includes(PLACEHOLDER)) add = ''
    items.push({ line: i, ticked, kind: m[1], ref: m[2], arg: m[3] || '', add })
  })
  return items
}

/** Splits Add: text into [[links]] and #tags; returns null if anything else is in it. */
export function addTokens(add) {
  const toks = add.match(/\[\[[^\]\n]+\]\]|\S+/gu) || []
  return toks.every((t) => /^\[\[[^\]\n]+\]\]$/.test(t) || /^#[\p{L}\p{N}_\-/]+$/u.test(t)) ? toks : null
}

/** Adds tokens to a to-do line before its emoji fields, skipping any already there. */
export function addToLine(raw, tokens) {
  const missing = tokens.filter((t) => !raw.toLowerCase().includes(t.toLowerCase()))
  if (!missing.length) return raw
  const body = raw.replace(/\s+$/, '')
  const f = FIELD_RE.exec(body)
  const at = f ? f.index : body.length
  return `${body.slice(0, at)} ${missing.join(' ')}${body.slice(at)}`
}

const setStatus = (raw, ch) => raw.replace(/\[(.)\]/, `[${ch}]`)

export function apply(vault, notePath, opts = {}) {
  const o = backlogOptions(vault, opts)
  const today = o.today || localDate()
  const noteFile = path.isAbsolute(notePath) ? notePath : path.join(vault, notePath)
  const note = readText(noteFile)
  const items = parseReview(note.text).filter((x) => x.ticked)
  const report = { note: toPosix(path.relative(vault, noteFile)), dryRun: !!o.dryRun, done: [], cancelled: [], linked: [], checklists: [], copiesMoved: [], skipped: [] }
  if (!items.length) return report

  const cache = new Map() // rel -> { t, orig, lines, changed }
  const open = (rel) => {
    if (!cache.has(rel)) {
      const file = path.join(vault, ...rel.split('/'))
      if (!fs.existsSync(file)) return null
      const t = readText(file)
      const lines = t.text.split('\n')
      cache.set(rel, { t, orig: [...lines], lines, changed: false })
    }
    return cache.get(rel)
  }
  /** Finds the line a ref names: at its line number if unchanged, else the one line in the note with the same text. */
  const locate = (ref) => {
    const r = parseRef(ref)
    if (!r) return { why: 'the line reference is unreadable' }
    if (COPY_RE.test(r.path) || r.path.split('/').some((p) => p === '..')) return { why: 'not a note this groom edits' }
    const f = open(r.path)
    if (!f) return { why: `${r.path} no longer exists` }
    let i = lineHash(f.orig[r.line] ?? '') === r.hash ? r.line : -1
    if (i < 0) {
      const hits = f.orig.map((l, j) => (lineHash(l) === r.hash ? j : -1)).filter((j) => j >= 0)
      if (hits.length === 1) i = hits[0]
    }
    if (i < 0) return { why: `the to-do in ${r.path} changed since the review` }
    return { f, i, rel: r.path }
  }
  const stampDone = new Set()

  for (const it of items) {
    if (it.kind === 'copy') {
      let rel
      try {
        rel = decodeURIComponent(it.ref)
      } catch {
        report.skipped.push({ item: it.ref, why: 'the copy reference is unreadable' })
        continue
      }
      const src = path.join(vault, ...rel.split('/'))
      if (!COPY_RE.test(rel) || rel.split('/').some((p) => p === '..' || p.startsWith('.'))) report.skipped.push({ item: rel, why: 'not a sync or backup copy' })
      else if (!fs.existsSync(src)) report.skipped.push({ item: rel, why: 'already gone' })
      else {
        const base = path.posix.basename(rel, '.md')
        let target = `.trash/${base}.md`
        for (let n = 2; fs.existsSync(path.join(vault, ...target.split('/'))); n++) target = `.trash/${base} ${n}.md`
        if (!o.dryRun) {
          fs.mkdirSync(path.join(vault, '.trash'), { recursive: true })
          fs.renameSync(src, path.join(vault, ...target.split('/')))
          if (fs.existsSync(src) || !fs.existsSync(path.join(vault, ...target.split('/')))) throw new Error(`Moving ${rel} to ${target} did not complete; stopped before doing more.`)
        }
        report.copiesMoved.push({ from: rel, to: target })
        stampDone.add(it.line)
      }
      continue
    }

    const at = locate(it.ref)
    if (at.why) {
      report.skipped.push({ item: it.ref, why: at.why })
      continue
    }
    const { f, i, rel } = at
    const m = TASK_RE.exec(f.lines[i])
    if (!m) {
      report.skipped.push({ item: `${rel}:${i + 1}`, why: 'no longer a checkbox' })
      continue
    }
    const text = m[4].trim()

    if (it.kind === 'checklist') {
      const count = Number(it.arg) || 0
      let n = 0
      for (let j = i; j < f.lines.length && n < count; j++) {
        const t = TASK_RE.exec(f.lines[j])
        if (!t || CLOSED.has(t[3])) break
        f.lines[j] = `${t[1]}${t[2]} ${t[4]}`.replace(/\s+$/, '')
        n++
      }
      f.changed = true
      report.checklists.push({ path: rel, line: i + 1, boxes: n })
      stampDone.add(it.line)
      continue
    }

    if (CLOSED.has(m[3])) {
      report.skipped.push({ item: text, why: 'already closed' })
      continue
    }
    if (it.kind === 'done') {
      let next = setStatus(f.lines[i], 'x').replace(/\s+$/, '')
      if (!/✅/u.test(next)) next += ` ✅ ${today}`
      f.lines[i] = next
      report.done.push({ path: rel, line: i + 1, text })
    } else if (it.kind === 'dup' || it.kind === 'overdue') {
      f.lines[i] = setStatus(f.lines[i], '-')
      report.cancelled.push({ path: rel, line: i + 1, text, why: it.kind === 'dup' ? 'repeated' : 'overdue' })
    } else if (it.kind === 'link') {
      if (!it.add) {
        report.skipped.push({ item: text, why: 'Add: still shows the placeholder' })
        continue
      }
      const toks = addTokens(it.add)
      if (!toks) {
        report.skipped.push({ item: text, why: 'Add: holds something other than [[links]] and #tags' })
        continue
      }
      f.lines[i] = addToLine(f.lines[i], toks)
      report.linked.push({ path: rel, line: i + 1, text, added: toks.join(' ') })
    }
    f.changed = true
    stampDone.add(it.line)
  }

  if (!o.dryRun) {
    for (const [rel, f] of cache) if (f.changed) writeText(path.join(vault, ...rel.split('/')), { ...f.t, text: f.lines.join('\n') })
    if (stampDone.size) {
      const lines = note.text.split('\n').map((l, i) => (stampDone.has(i) ? l.replace(MARK_RE, (mk) => `(applied ${today}) ${mk.replace('backlog:', 'backlog-done:')}`) : l))
      writeText(noteFile, { ...note, text: lines.join('\n') })
    }
  }
  return report
}

// Where review notes went before 0.7.1 made 00-Inbox/Backlog Grooms the default.
const LEGACY_REVIEW_FOLDER = '00-Inbox'

/**
 * The newest Backlog Groom note in the review folder, or null. When that folder has none and is the
 * default, a review left in 00-Inbox (the default before 0.7.1) is found instead, so it can still be applied.
 */
export function newestReview(vault, opts = {}) {
  const o = backlogOptions(vault, opts)
  const list = (folder) => {
    const dir = path.join(vault, ...folder.split('/').filter(Boolean))
    try {
      return { dir, names: fs.readdirSync(dir).filter((n) => /^Backlog Groom \d{4}-\d{2}-\d{2}(-\d+)?\.md$/.test(n)) }
    } catch {
      return { dir, names: [] }
    }
  }
  let { dir, names } = list(o.reviewFolder)
  if (!names.length && o.reviewFolder === DEFAULTS.reviewFolder) ({ dir, names } = list(LEGACY_REVIEW_FOLDER))
  if (!names.length) return null
  const order = (n) => {
    const m = /(\d{4}-\d{2}-\d{2})(?:-(\d+))?\.md$/.exec(n)
    return `${m[1]}-${String(m[2] || 1).padStart(4, '0')}`
  }
  names.sort((a, b) => order(b).localeCompare(order(a)))
  return names.length ? toPosix(path.relative(vault, path.join(dir, names[0]))) : null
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
      out[key] = key === 'exclude' ? [...(out[key] || []), next] : next
      i++
    }
  }
  return out
}

const USAGE = `Usage:
  node backlog-groom.mjs inventory --vault <path> [options]
  node backlog-groom.mjs review    --vault <path> [options]
  node backlog-groom.mjs apply     --vault <path> [--note <review note>] [--dry-run]

Options:
  --review-folder <folder>      where review notes go (default 00-Inbox/Backlog Grooms)
  --daily-folder <folder>       daily notes folder (default Daily Notes)
  --resources-folder <folder>   reference notes, checked for checklists (default 30-Resources)
  --tag-review-folder <folder>  tag review notes, never counted (default 00-Inbox/Tag Reviews)
  --tags-folder <folder>        tag pages, never counted (default Tags)
  --exclude <folder>            another folder whose boxes aren't backlog (repeatable)
  --checklist-min <n>           boxes in a row that make a checklist (default 3)
  --today <YYYY-MM-DD>          the date to judge overdue by (default today)`

export function main(argv) {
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
  const str = (v, d) => (typeof v === 'string' ? v : d)
  const opts = {
    reviewFolder: str(a.reviewFolder, DEFAULTS.reviewFolder),
    dailyFolder: str(a.dailyFolder, DEFAULTS.dailyFolder),
    resourcesFolder: str(a.resourcesFolder, DEFAULTS.resourcesFolder),
    tagReviewFolder: str(a.tagReviewFolder, DEFAULTS.tagReviewFolder),
    tagsFolder: str(a.tagsFolder, DEFAULTS.tagsFolder),
    exclude: [...DEFAULTS.exclude, ...(a.exclude || [])],
    checklistMin: Number(a.checklistMin) || DEFAULTS.checklistMin,
    today: typeof a.today === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(a.today) ? a.today : undefined,
    dryRun: !!a.dryRun,
  }
  let result
  if (cmd === 'inventory') result = inventory(vault, opts)
  else if (cmd === 'review') {
    const r = writeReview(vault, opts)
    const i = r.inventory
    result = {
      note: r.note,
      counts: i.counts,
      done: i.done.length,
      repeated: i.dup.length,
      overdue: i.overdue.length,
      checklists: i.checklists.length,
      copies: i.copies.length,
      bareToFill: i.bare.map((b) => ({ ref: b.ref, path: b.path, line: b.line + 1, text: b.text, heading: b.heading, noteTags: b.noteTags, siblingTags: b.siblingTags, candidates: b.candidates })),
    }
  } else {
    const note = typeof a.note === 'string' ? a.note : newestReview(vault, opts)
    if (!note) {
      console.error('No Backlog Groom note found; pass --note <review note>')
      return 2
    }
    result = apply(vault, note, opts)
  }
  process.stdout.write(JSON.stringify(result, null, 2) + '\n')
  return 0
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  try {
    process.exit(main(process.argv.slice(2)))
  } catch (e) {
    console.error(`backlog-groom: ${e.message}`)
    process.exit(1)
  }
}
