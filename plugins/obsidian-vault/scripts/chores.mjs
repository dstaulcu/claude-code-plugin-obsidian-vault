#!/usr/bin/env node
// Personal and team chores for an Obsidian vault: recurring to-dos that someone claims, runs and finishes.
//
//   node chores.mjs list     [vault options] [--minutes <n>]       JSON: every chore, its state this cycle, what to offer
//   node chores.mjs claim    [vault options] --chore <name> [--until <HH:MM>] [--dry-run]
//                                                                   re-reads the runs, writes a run note, re-checks for a collision
//   node chores.mjs check    [vault options] --run <run note>       collision and staleness check for one run
//   node chores.mjs log      [vault options] --run <run note> --text <what happened>
//   node chores.mjs finish   [vault options] --run <run note> [--text <note>]
//   node chores.mjs release  [vault options] --run <run note> --text <why>
//   node chores.mjs take-todo [vault options] --ref <ref>           marks a team to-do in progress for the member
//   node chores.mjs init     --vault <path> --chores-folder <folder> [--dry-run]
//                                                                   creates the chores folder, its Runs folder and a guide note
//
// Vault options: --vault <personal vault> --chores-folder <folder> --team-vault <team vault>
//   --team-chores-folder <folder> --team-todo-note <note> --member <name> --stale-margin <minutes>
//   --team-marketplace <source> --installed-plugins <installed_plugins.json> --now <ISO time>
//
// The chore definitions are never written. Each run is its own note (<chores>/Runs/<chore>/<date>-<member>.md),
// written only by the member who claimed it, and its log is only ever appended to, so teammates on a
// shared or synced vault never edit the same file. Node 18+ only, no dependencies beyond tag-groom.mjs.

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { vaultFolder, splitFrontmatter, parseFrontmatter, readText, writeText, walk } from './tag-groom.mjs'

export const DEFAULTS = {
  choresFolder: '20-Areas/Chores',
  teamChoresFolder: 'Chores',
  teamTodoNote: 'Team To Do.md',
  staleMarginMinutes: 30,
  // A chore that doesn't say how long it takes is planned at this many minutes.
  defaultEstimateMinutes: 30,
  // every N days / weeks / months counts cycles from this date unless the chore gives a start:
  anchor: '2026-01-05',
}

export const RUNS = 'Runs'
const GUIDE_TYPE = 'chores-guide'
const EVENTS = ['claimed', 'step', 'note', 'finished', 'released', 'superseded']
const LOG_RE = /^\s*[-*]\s+(\d{4}-\d{2}-\d{2})[ T](\d{1,2}:\d{2})\s+([a-z]+)\b:?\s*(.*)$/
const TASK_RE = /^(\s*)([-*+]|\d+[.)])\s+\[(.)\](?=\s|$)\s?(.*)$/
const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday']

// ---------- dates and times ----------

const pad = (n) => String(n).padStart(2, '0')
/** Whole days since 1970-01-01 for a YYYY-MM-DD date (calendar math only, no time zone). */
export const dayNum = (s) => {
  const [y, m, d] = s.split('-').map(Number)
  return Math.round(Date.UTC(y, m - 1, d) / 86400000)
}
export const dayStr = (n) => {
  const d = new Date(n * 86400000)
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`
}
const weekday = (s) => new Date(dayNum(s) * 86400000).getUTCDay()
const daysInMonth = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate() // m is 1-12
export const localDate = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
export const localTime = (d) => `${pad(d.getHours())}:${pad(d.getMinutes())}`
export function offsetOf(d) {
  const o = -d.getTimezoneOffset()
  return `${o >= 0 ? '+' : '-'}${pad(Math.floor(Math.abs(o) / 60))}:${pad(Math.abs(o) % 60)}`
}
/** Local time with its UTC offset, to the second: 2026-12-05T09:05:12-05:00. */
export const isoLocal = (d) => `${localDate(d)}T${localTime(d)}:${pad(d.getSeconds())}${offsetOf(d)}`
/** A log line's local date and time, read in the offset of the note's claimed_at. */
function logTime(date, time, offset) {
  const t = Date.parse(`${date}T${time.length === 4 ? '0' + time : time}:00${offset || ''}`)
  return Number.isNaN(t) ? null : t
}
const offsetFromIso = (s) => (/([+-]\d{2}:\d{2}|Z)$/.exec(String(s || '')) || [])[1] || ''

// ---------- recurrence ----------

const ORD = '(\\d{1,2})(?:st|nd|rd|th)?'
// a weekday, written out (mondays too) or shortened (mon, tues, thurs)
const DAY = '(sun|mon|tue|wed|thu|fri|sat)(?:day|days|s|rs|sday|sdays|nesday|nesdays|rsday|rsdays|urday|urdays)?'

/**
 * Reads a recurrence written the way a person would: daily, weekdays, every 2 days, weekly,
 * every week on friday, every monday, every 2 weeks on tuesday, monthly, every month on the 15th,
 * every 3 months, yearly. "when done" and other trailing words in parentheses are ignored.
 * Returns { unit, n, weekday?, day? } or null when it can't be read.
 */
export function parseRecurrence(text) {
  let s = String(text || '').toLowerCase().replace(/🔁/gu, '').replace(/\(.*?\)/g, ' ').replace(/\bwhen done\b/g, ' ')
  s = s.replace(/[.,;]+/g, ' ').replace(/\s+/g, ' ').trim()
  if (!s) return null
  let m
  if (/^(daily|every day|each day)$/.test(s)) return { unit: 'day', n: 1 }
  if (/^(every )?weekdays?$|^every weekday$|^(on )?work ?days$/.test(s)) return { unit: 'weekday', n: 1 }
  if ((m = /^every (\d+) days?$/.exec(s))) return { unit: 'day', n: Number(m[1]) }
  const wd = (w) => WEEKDAYS.findIndex((d) => d.startsWith(w.slice(0, 3)))
  if ((m = new RegExp(`^(?:every |each |on )?${DAY}$`).exec(s))) return { unit: 'week', n: 1, weekday: wd(m[1]) }
  if ((m = new RegExp(`^(?:weekly|every week|each week|every (\\d+) weeks?)(?: on (?:a |the )?${DAY})?$`).exec(s))) {
    return { unit: 'week', n: m[1] ? Number(m[1]) : 1, weekday: m[2] ? wd(m[2]) : 1 }
  }
  if ((m = new RegExp(`^(?:monthly|every month|each month|every (\\d+) months?)(?: on (?:the )?${ORD})?$`).exec(s))) {
    return { unit: 'month', n: m[1] ? Number(m[1]) : 1, day: m[2] ? Math.min(31, Math.max(1, Number(m[2]))) : 1 }
  }
  if ((m = /^(?:yearly|annually|every year|each year|every (\d+) years?)$/.exec(s))) return { unit: 'month', n: 12 * (m[1] ? Number(m[1]) : 1), day: null }
  return null
}

/**
 * The first day of the cycle that today falls in, as YYYY-MM-DD. A chore is due once per cycle;
 * a cycle that wasn't finished stays due until the next one starts. `start` (a chore's start: date)
 * anchors every N days/weeks/months and yearly chores.
 */
export function cycleStart(rec, today, start = DEFAULTS.anchor) {
  const t = dayNum(today)
  const anchor = /^\d{4}-\d{2}-\d{2}$/.test(String(start || '')) ? String(start) : DEFAULTS.anchor
  if (rec.unit === 'day') {
    if (rec.n === 1) return today
    const a = dayNum(anchor)
    return dayStr(a + Math.floor((t - a) / rec.n) * rec.n)
  }
  if (rec.unit === 'weekday') {
    const w = weekday(today)
    return dayStr(t - (w === 0 ? 2 : w === 6 ? 1 : 0))
  }
  if (rec.unit === 'week') {
    // the anchor moved to the chore's weekday, then whole multiples of n weeks
    let a = dayNum(anchor)
    a += (rec.weekday - weekday(dayStr(a)) + 7) % 7
    if (a > t) a -= 7 * rec.n * Math.ceil((a - t) / (7 * rec.n))
    return dayStr(a + Math.floor((t - a) / (7 * rec.n)) * 7 * rec.n)
  }
  // months: count whole months from the anchor's month, on the given day (clamped to the month's length)
  const [ay, am, ad] = anchor.split('-').map(Number)
  const [ty, tm] = today.split('-').map(Number)
  const day = rec.day ?? ad
  const at = (k) => {
    const mm = am - 1 + k
    const y = ay + Math.floor(mm / 12)
    const mo = (((mm % 12) + 12) % 12) + 1
    return `${y}-${pad(mo)}-${pad(Math.min(day, daysInMonth(y, mo)))}`
  }
  let k = Math.floor(((ty - ay) * 12 + (tm - am)) / rec.n) * rec.n
  while (dayNum(at(k)) > t) k -= rec.n
  return at(k)
}

// ---------- chore definitions ----------

const unlink = (s) => String(s).trim().replace(/^\[\[|\]\]$/g, '').replace(/\|.*$/, '').replace(/\.md$/i, '').trim()
const listOf = (v) => (Array.isArray(v) ? v : typeof v === 'string' && v.trim() ? v.split(/,(?![^[]*\]\])/) : []).map((x) => String(x).trim()).filter(Boolean)
const first = (fm, keys) => {
  for (const k of keys) if (fm[k] !== undefined && fm[k] !== '') return fm[k]
  return undefined
}

/** Minutes from "15", "15 minutes", "1 hour", "1h 30m", "90 min". */
export function parseMinutes(v) {
  const s = String(v ?? '').toLowerCase().trim()
  if (!s) return null
  if (/^\d+(\.\d+)?$/.test(s)) return Math.round(Number(s))
  let total = 0
  let found = false
  for (const m of s.matchAll(/(\d+(?:\.\d+)?)\s*(hours?|hrs?|h|minutes?|mins?|m)\b/g)) {
    found = true
    total += Number(m[1]) * (m[2].startsWith('h') ? 60 : 1)
  }
  return found ? Math.round(total) : null
}

/** A body line such as "Recurrence: every week" or "**How often:** daily". */
function bodyField(body, names) {
  const re = new RegExp(`^\\s*(?:[-*]\\s+)?(?:\\*\\*)?(?:${names.join('|')})(?:\\*\\*)?\\s*:(?:\\*\\*)?\\s*(.+)$`, 'im')
  const m = re.exec(body)
  return m ? m[1].trim() : undefined
}

/**
 * Reads one chore definition note. Front matter keys are preferred; the same facts written in
 * the body ("Recurrence: weekly", "Usually takes 20 minutes", "Depends on: [[Other chore]]")
 * are read too, since the notes are meant for people first. Problems become warnings, not errors.
 */
export function parseChore(rel, text) {
  const { fm, body } = splitFrontmatter(text.replace(/\r\n/g, '\n').replace(/^\uFEFF/, ''))
  const f = parseFrontmatter(fm)
  const id = path.posix.basename(rel, '.md')
  const warnings = []
  const title = (/^#\s+(.+)$/m.exec(body) || [])[1]?.trim() || id

  const recText = first(f, ['recurrence', 'repeats', 'every', 'schedule']) ?? bodyField(body, ['recurrence', 'repeats', 'how often', 'schedule'])
  const recurrence = recText ? parseRecurrence(recText) : null
  if (!recText) warnings.push('says nothing about how often it recurs (add recurrence: weekly, for example), so it is never offered')
  else if (!recurrence) warnings.push(`recurrence "${recText}" isn't understood (try daily, weekdays, every 2 days, every week on friday, monthly, every month on the 15th), so it is never offered`)

  let estimate = parseMinutes(first(f, ['duration', 'estimate', 'minutes', 'usually_takes']))
  if (estimate === null) {
    const m = /usually takes (?:about |around |roughly )?(\d+(?:\.\d+)?\s*(?:hours?|hrs?|h|minutes?|mins?|m)\b(?:\s*\d+\s*(?:minutes?|mins?|m)\b)?)/i.exec(body)
    if (m) estimate = parseMinutes(m[1])
  }
  const estimateGiven = estimate !== null
  if (!estimateGiven) {
    warnings.push(`doesn't say how long it usually takes, so it is planned at ${DEFAULTS.defaultEstimateMinutes} minutes`)
    estimate = DEFAULTS.defaultEstimateMinutes
  }

  let deps = listOf(first(f, ['depends_on', 'depends', 'after', 'chore_dependencies']))
  if (!deps.length) {
    const line = bodyField(body, ['depends on', 'after', 'chore dependencies'])
    if (line && !/^(nothing|none|-|n\/a)$/i.test(line)) deps = [...line.matchAll(/\[\[([^\]]+)\]\]/g)].map((m) => m[1])
  }
  const plugins = listOf(first(f, ['plugins', 'plugin_dependencies', 'requires_plugins'])).map((p) => p.replace(/^`|`$/g, ''))
  let description = first(f, ['description', 'summary'])
  if (!description) {
    const para = body.replace(/^#.*$/gm, '').split(/\n\s*\n/).map((p) => p.trim()).find((p) => p && !/^(\w[\w ]*):/.test(p) && !/^[-*\d]/.test(p))
    description = para ? para.replace(/\s+/g, ' ') : ''
  }
  const start = first(f, ['start', 'starts', 'anchor'])
  return {
    id,
    title,
    description: String(description || ''),
    recurrenceText: recText ? String(recText) : '',
    recurrence,
    start: /^\d{4}-\d{2}-\d{2}$/.test(String(start || '')) ? String(start) : null,
    estimateMinutes: estimate,
    estimateGiven,
    dependsOn: deps.map(unlink).filter(Boolean),
    plugins,
    tags: listOf(f.tags).map((t) => t.replace(/^#/, '')),
    warnings,
  }
}

// ---------- run notes ----------

export const memberSlug = (s) => String(s || '').trim().toLowerCase().replace(/[^a-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '') || 'someone'

/** Reads a run note: who claimed it, when, for which cycle, and its log. */
export function parseRun(rel, text) {
  const { fm, body } = splitFrontmatter(text.replace(/\r\n/g, '\n').replace(/^\uFEFF/, ''))
  const f = parseFrontmatter(fm)
  const claimedAtText = String(f.claimed_at || '')
  const offset = offsetFromIso(claimedAtText)
  const claimedAt = Date.parse(claimedAtText)
  const entries = []
  for (const line of body.split('\n')) {
    const m = LOG_RE.exec(line)
    if (!m || !EVENTS.includes(m[3])) continue
    entries.push({ at: logTime(m[1], m[2], offset), date: m[1], time: m[2], event: m[3], text: m[4].trim() })
  }
  let status = 'open'
  let finishedAt = null
  for (const e of entries) {
    if (e.event === 'finished') {
      status = 'finished'
      finishedAt = e.at
    } else if (e.event === 'released') status = 'released'
    else if (e.event === 'superseded') status = 'superseded'
  }
  return {
    path: rel,
    chore: unlink(f.chore || ''),
    member: memberSlug(f.claimed_by),
    claimedBy: String(f.claimed_by || ''),
    claimedAt: Number.isNaN(claimedAt) ? null : claimedAt,
    claimedAtText,
    cycle: /^\d{4}-\d{2}-\d{2}$/.test(String(f.cycle || '')) ? String(f.cycle) : null,
    estimateMinutes: parseMinutes(f.estimate_minutes) ?? DEFAULTS.defaultEstimateMinutes,
    entries,
    status,
    finishedAt,
    lastUpdate: entries.reduce((t, e) => (e.at && e.at > t ? e.at : t), Number.isNaN(claimedAt) ? 0 : claimedAt),
  }
}

/** When an open run counts as stale, judged on what its note said by time t (default: everything). */
export function staleAt(run, marginMinutes, t = Infinity) {
  const last = run.entries.reduce((x, e) => (e.at && e.at <= t && e.at > x ? e.at : x), run.claimedAt || 0)
  return Math.max((run.claimedAt || 0) + run.estimateMinutes * 60000, last) + marginMinutes * 60000
}

/**
 * Sorts out the runs of one chore in one cycle. A finished run closes the cycle. Among open runs,
 * one that had already gone stale when another was claimed lost to it (the chore was offered
 * again and taken over); of the rest, the earliest claim wins and later ones are superseded.
 */
export function resolveCycle(runs, margin, now) {
  const finished = runs.filter((r) => r.status === 'finished').sort((a, b) => (a.finishedAt ?? 0) - (b.finishedAt ?? 0))
  const open = runs.filter((r) => r.status === 'open' && r.claimedAt)
  const takenOver = new Set()
  for (const r of open) {
    for (const s of open) if (s !== r && s.claimedAt > r.claimedAt && s.claimedAt > staleAt(r, margin, s.claimedAt)) takenOver.add(r)
  }
  const live = open.filter((r) => !takenOver.has(r))
  const order = (a, b) => a.claimedAt - b.claimedAt || a.member.localeCompare(b.member) || a.path.localeCompare(b.path)
  const contenders = live.filter((r) => staleAt(r, margin) > now).sort(order)
  const winner = finished.length ? null : contenders[0] || null
  const stale = live.filter((r) => staleAt(r, margin) <= now)
  return { finished, winner, losers: finished.length ? contenders : contenders.slice(1), takenOver: [...takenOver], stale }
}

// ---------- installed plugins ----------

export function installedPlugins(file) {
  const f = file || path.join(process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude'), 'plugins', 'installed_plugins.json')
  try {
    const j = JSON.parse(fs.readFileSync(f, 'utf8'))
    const p = j.plugins || j
    return { known: true, file: f, ids: Object.keys(p).map((k) => k.toLowerCase()) }
  } catch {
    return { known: false, file: f, ids: [] }
  }
}

function pluginCheck(spec, installed) {
  const want = spec.toLowerCase().replace(/\s.*$/, '')
  if (!installed.known) return 'unknown'
  if (want.includes('@')) return installed.ids.includes(want) ? 'installed' : 'missing'
  return installed.ids.some((id) => id.split('@')[0] === want) ? 'installed' : 'missing'
}

// ---------- the vaults ----------

function vaultsOf(o) {
  const out = []
  if (o.vault) out.push({ which: 'personal', root: path.resolve(o.vault), folder: vaultFolder(path.resolve(o.vault), o.choresFolder, 'chores folder') })
  if (o.teamVault) out.push({ which: 'team', root: path.resolve(o.teamVault), folder: vaultFolder(path.resolve(o.teamVault), o.teamChoresFolder, 'team chores folder') })
  for (const v of out) v.exists = fs.existsSync(path.join(v.root, ...v.folder.split('/').filter(Boolean)))
  return out
}

const abs = (v, rel) => path.join(v.root, ...rel.split('/'))

function loadVault(v) {
  const chores = []
  const runs = []
  if (!v.exists) return { chores, runs }
  const base = abs(v, v.folder)
  for (const r of walk(base)) {
    const rel = v.folder ? `${v.folder}/${r}` : r
    if (/ \((previous( \d+)?|\d+)\)\.md$/i.test(r)) continue
    const text = readText(abs(v, rel)).text
    if (r.split('/')[0] === RUNS) runs.push({ ...parseRun(rel, text), vault: v.which })
    else {
      const f = parseFrontmatter(splitFrontmatter(text).fm)
      if (f.type === GUIDE_TYPE) continue
      chores.push({ ...parseChore(rel, text), path: rel, vault: v.which })
    }
  }
  return { chores, runs }
}

function readTodos(o) {
  if (!o.teamVault || !o.teamTodoNote) return { note: null, todos: [] }
  const root = path.resolve(o.teamVault)
  let rel = vaultFolder(root, o.teamTodoNote, 'team to-do note')
  if (!/\.md$/i.test(rel)) rel += '.md'
  const file = path.join(root, ...rel.split('/'))
  if (!fs.existsSync(file)) return { note: rel, exists: false, todos: [] }
  const lines = readText(file).text.split('\n')
  const todos = []
  let fence = false
  lines.forEach((line, i) => {
    if (/^\s*(```|~~~)/.test(line)) fence = !fence
    const m = fence ? null : TASK_RE.exec(line)
    if (!m || ![' ', '<', '/'].includes(m[3])) return
    const taken = m[3] === '/'
    const waiting = /(^|\s)#waiting\b/.test(m[4])
    todos.push({ ref: `${i + 1}:${lineHash(line)}`, line: i + 1, text: m[4].trim(), status: taken ? 'in-progress' : waiting ? 'waiting' : 'open', offer: !taken && !waiting })
  })
  return { note: rel, exists: true, todos }
}

export function lineHash(s) {
  let h = 0x811c9dc5
  for (const ch of String(s).trim()) {
    h ^= ch.codePointAt(0)
    h = Math.imul(h, 0x01000193) >>> 0
  }
  return h.toString(16).padStart(8, '0')
}

/** Options with defaults and the clock. */
export function options(o = {}) {
  const now = o.now ? new Date(o.now) : new Date()
  if (Number.isNaN(now.getTime())) throw new Error(`--now "${o.now}" isn't a date and time`)
  const margin = o.staleMarginMinutes === undefined || o.staleMarginMinutes === '' ? NaN : Number(o.staleMarginMinutes)
  return {
    ...DEFAULTS,
    ...Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)),
    now,
    member: String(o.member || os.userInfo().username || 'someone'),
    staleMarginMinutes: Number.isFinite(margin) && margin >= 0 ? margin : DEFAULTS.staleMarginMinutes,
  }
}

/** Everything about every chore in both vaults, as of now. */
export function survey(opts = {}) {
  const o = options(opts)
  const now = o.now.getTime()
  const today = localDate(o.now)
  const me = memberSlug(o.member)
  const vaults = vaultsOf(o)
  const installed = installedPlugins(o.installedPlugins)
  const all = []
  const runsByVault = {}
  for (const v of vaults) {
    const { chores, runs } = loadVault(v)
    runsByVault[v.which] = runs
    for (const c of chores) all.push({ ...c, vaultRoot: v.root, choresFolder: v.folder })
  }
  const find = (name, from) => {
    const n = name.toLowerCase()
    const match = (c) => c.id.toLowerCase() === n || c.path.toLowerCase().replace(/\.md$/, '') === n || c.path.toLowerCase().replace(/\.md$/, '').endsWith('/' + n)
    return all.find((c) => c.vault === from && match(c)) || all.find(match)
  }
  // first pass: cycle and runs of this cycle
  for (const c of all) {
    c.cycle = c.recurrence ? cycleStart(c.recurrence, today, c.start || undefined) : null
    const mine = (runsByVault[c.vault] || []).filter((r) => r.path.split('/').slice(-2, -1)[0]?.toLowerCase() === c.id.toLowerCase() || r.chore.toLowerCase().split('/').pop() === c.id.toLowerCase())
    c.runsThisCycle = c.cycle ? mine.filter((r) => (r.cycle ? r.cycle === c.cycle : r.claimedAt && localDate(new Date(r.claimedAt)) >= c.cycle)) : []
    c.lastFinished = mine.filter((r) => r.status === 'finished' && r.finishedAt).map((r) => r.finishedAt).sort((a, b) => a - b).pop() ?? null
    c.resolved = resolveCycle(c.runsThisCycle, o.staleMarginMinutes, now)
  }
  // second pass: state
  for (const c of all) {
    const reasons = []
    const r = c.resolved
    const who = (x) => x.claimedBy || x.member
    const myStale = r.stale.find((x) => x.member === me)
    let state
    c.yourRun = null
    if (!c.recurrence) state = 'needs-attention'
    else if (r.finished.length) state = 'done'
    else if (r.winner && r.winner.member === me) {
      state = 'yours'
      c.yourRun = r.winner.path
    } else if (r.winner) {
      state = 'in-progress'
      reasons.push(`${who(r.winner)} claimed it at ${r.winner.claimedAtText}`)
    } else if (myStale) {
      state = 'yours'
      c.yourRun = myStale.path
      reasons.push(`your claim has had no update since ${isoLocal(new Date(myStale.lastUpdate))}, so teammates are offered it again; log a step to keep it`)
    } else if (r.stale.length) {
      state = 'stale'
      reasons.push(...r.stale.map((x) => `${who(x)}'s claim went quiet (last update ${isoLocal(new Date(x.lastUpdate))})`))
    } else state = 'open'
    if (state === 'open' || state === 'stale') {
      const blockers = []
      for (const d of c.dependsOn) {
        const dep = find(d, c.vault)
        if (!dep) blockers.push(`depends on "${d}", which isn't a chore in either chores folder`)
        else if (!dep.resolved.finished.length) blockers.push(`waits for "${dep.id}" to be finished this cycle`)
      }
      if (blockers.length) state = 'blocked'
      reasons.push(...blockers)
    }
    c.pluginStatus = c.plugins.map((p) => ({ plugin: p, status: pluginCheck(p, installed) }))
    const missing = c.pluginStatus.filter((p) => p.status === 'missing')
    if ((state === 'open' || state === 'stale') && missing.length) {
      state = 'needs-plugins'
      reasons.push(`needs ${missing.map((p) => p.plugin).join(', ')}`)
    }
    c.state = state
    c.reasons = reasons
    c.offer = state === 'open' || state === 'stale'
  }
  const minutes = o.minutes !== undefined && o.minutes !== true && o.minutes !== '' ? Number(o.minutes) : null
  let budget = minutes
  const ordered = [...all].sort((a, b) => (a.vault === b.vault ? 0 : a.vault === 'personal' ? -1 : 1) || a.cycle?.localeCompare(b.cycle || '') || a.id.localeCompare(b.id))
  const offers = []
  for (const c of ordered) {
    if (!c.offer) continue
    c.fits = budget === null || c.estimateMinutes <= budget
    if (c.fits) {
      offers.push(`${c.vault}:${c.id}`)
      if (budget !== null) budget -= c.estimateMinutes
    }
  }
  const installHint = (p) => [o.teamMarketplace ? `claude plugin marketplace add ${o.teamMarketplace}` : null, `claude plugin install ${p} --scope user`].filter(Boolean)
  const todos = readTodos(o)
  return {
    now: isoLocal(o.now),
    today,
    member: o.member,
    staleMarginMinutes: o.staleMarginMinutes,
    minutes,
    vaults: vaults.map((v) => ({ which: v.which, vault: v.root, choresFolder: v.folder, exists: v.exists })),
    pluginsChecked: installed.known ? installed.file : null,
    chores: ordered.map((c) => ({
      key: `${c.vault}:${c.id}`,
      vault: c.vault,
      id: c.id,
      title: c.title,
      path: c.path,
      description: c.description,
      recurrence: c.recurrenceText,
      cycle: c.cycle,
      estimateMinutes: c.estimateMinutes,
      dependsOn: c.dependsOn,
      plugins: c.pluginStatus.map((p) => ({ ...p, install: p.status === 'missing' ? installHint(p.plugin) : undefined })),
      tags: c.tags,
      state: c.state,
      offer: c.offer,
      fits: c.offer ? c.fits : undefined,
      reasons: c.reasons,
      yourRun: c.yourRun || undefined,
      lastFinished: c.lastFinished ? isoLocal(new Date(c.lastFinished)) : null,
      runs: c.runsThisCycle.map((r) => ({ path: r.path, member: r.claimedBy || r.member, status: r.status, claimedAt: r.claimedAtText, lastEntry: r.entries.at(-1) ? `${r.entries.at(-1).time} ${r.entries.at(-1).event}${r.entries.at(-1).text ? ': ' + r.entries.at(-1).text : ''}` : null, stale: r.status === 'open' && staleAt(r, o.staleMarginMinutes) <= now })),
      warnings: c.warnings,
    })),
    offers,
    teamTodos: todos,
    _all: all,
    _opts: o,
  }
}

const publicSurvey = (s) => {
  const { _all, _opts, ...rest } = s
  return rest
}

// ---------- writing runs ----------

function findChore(s, name) {
  const n = unlink(name).toLowerCase()
  const [which, id] = n.includes(':') && ['personal', 'team'].includes(n.split(':')[0]) ? [n.split(':')[0], n.split(':').slice(1).join(':')] : [null, n]
  const hits = s._all.filter((c) => (!which || c.vault === which) && (c.id.toLowerCase() === id || c.title.toLowerCase() === id))
  if (hits.length > 1) throw new Error(`"${name}" is a chore in both vaults; say personal:${hits[0].id} or team:${hits[0].id}`)
  if (!hits.length) throw new Error(`No chore named "${name}" in the chores folders`)
  return hits[0]
}

function appendLine(file, line) {
  const { text, crlf } = readText(file)
  const eol = crlf ? '\r\n' : '\n'
  fs.appendFileSync(file, (text.endsWith('\n') || text === '' ? '' : eol) + line + eol, 'utf8')
}

const stamp = (d) => `${localDate(d)} ${localTime(d)}`
const oneLine = (s) => String(s || '').replace(/\s+/g, ' ').trim()

export function runNoteText(c, member, now, { until } = {}) {
  const link = `[[${c.path.replace(/\.md$/, '')}|${c.id}]]`
  const lines = [
    '---',
    `chore: "${link}"`,
    `cycle: ${c.cycle}`,
    `claimed_by: ${/^[\w .-]+$/.test(member) ? member : JSON.stringify(member)}`,
    `claimed_at: ${isoLocal(now)}`,
    `estimate_minutes: ${c.estimateMinutes}`,
    ...(until ? [`online_until: ${until}`] : []),
    '---',
    `# ${c.id}, ${localDate(now)} (${member})`,
    '',
    `A run of ${link} for the cycle that started ${c.cycle}. Only ${member} writes in this note, and only by adding lines to the end of the log; teammates read it to see where the chore stands.`,
    '',
    '## Log',
    `- ${stamp(now)} claimed: usually takes ${c.estimateMinutes} minutes${until ? `; online until ${until}` : ''}`,
  ]
  return lines.join('\n') + '\n'
}

/**
 * Claims a chore for the member: re-reads the runs (refusing if the cycle is done, someone else's
 * claim is live, a dependency isn't finished or a plugin is missing), writes the run note, then
 * reads the runs again and supersedes its own run if an earlier claim turned up.
 */
export function claim(opts = {}) {
  const s = survey(opts)
  const o = s._opts
  const c = findChore(s, String(opts.chore || ''))
  const me = memberSlug(o.member)
  const refuse = (why) => ({ status: 'refused', chore: `${c.vault}:${c.id}`, state: c.state, reason: why })
  if (c.state === 'yours') return { status: 'already-yours', chore: `${c.vault}:${c.id}`, run: c.yourRun, runFile: abs({ root: c.vaultRoot }, c.yourRun) }
  if (!c.offer) return refuse(c.state === 'needs-attention' ? c.warnings.join('; ') : c.state === 'done' ? `already finished this cycle (since ${c.cycle})` : c.reasons.join('; '))
  if (c.plugins.length && c.pluginStatus.some((p) => p.status === 'unknown') && !opts.pluginsConfirmed) {
    return refuse(`can't tell whether ${c.plugins.join(', ')} ${c.plugins.length === 1 ? 'is' : 'are'} installed; check with claude plugin list and pass --plugins-confirmed`)
  }
  const dir = path.join(c.vaultRoot, ...c.choresFolder.split('/').filter(Boolean), RUNS, c.id)
  const name = `${localDate(o.now)}-${me}`
  let n = 1
  while (fs.existsSync(path.join(dir, `${name}${n > 1 ? '-' + n : ''}.md`))) n++
  const file = path.join(dir, `${name}${n > 1 ? '-' + n : ''}.md`)
  const rel = [c.choresFolder, RUNS, c.id, path.basename(file)].filter(Boolean).join('/')
  const text = runNoteText(c, o.member, o.now, { until: opts.until })
  if (opts.dryRun) return { status: 'would-claim', chore: `${c.vault}:${c.id}`, run: rel, runFile: file, cycle: c.cycle, estimateMinutes: c.estimateMinutes, takesOverFrom: c.resolved.stale.map((r) => r.claimedBy || r.member) }
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(file, text, { encoding: 'utf8', flag: 'wx' })
  const after = check({ ...opts, run: file })
  return { ...after, status: after.status === 'yours' ? 'claimed' : after.status, chore: `${c.vault}:${c.id}`, cycle: c.cycle, estimateMinutes: c.estimateMinutes, takesOverFrom: c.resolved.stale.map((r) => r.claimedBy || r.member) }
}

function locateRun(s, runPath) {
  const full = path.resolve(String(runPath || ''))
  for (const c of s._all) {
    for (const r of c.runsThisCycle) if (path.resolve(abs({ root: c.vaultRoot }, r.path)) === full) return { c, r, full }
  }
  if (!fs.existsSync(full)) throw new Error(`Run note not found: ${runPath}`)
  // a run from an earlier cycle, or one whose chore is gone: it can still be logged and closed
  const r = parseRun(path.basename(full), readText(full).text)
  return { c: null, r, full }
}

/**
 * Where a run stands: yours (keep going), superseded (an earlier claim won; this run's note gets a
 * superseded line unless dryRun), done-by-other (someone finished the cycle), taken-over (it went
 * stale and someone else claimed it), stale (quiet too long, nobody else yet), or closed.
 */
export function check(opts = {}, { mark = true } = {}) {
  const s = survey(opts)
  const o = s._opts
  const { c, r, full } = locateRun(s, opts.run)
  const me = memberSlug(o.member)
  const base = { run: c ? r.path : full, runFile: full, member: r.claimedBy || r.member }
  if (r.status !== 'open') return { ...base, status: r.status === 'finished' ? 'finished' : 'closed', detail: r.status }
  if (!c) return { ...base, status: 'yours', detail: 'not in the current cycle of any chore' }
  const res = c.resolved
  const isMine = r.member === me
  const by = (x) => x.claimedBy || x.member
  if (res.finished.length) {
    const f = res.finished[0]
    if (mark && isMine && !opts.dryRun) appendLine(full, `- ${stamp(o.now)} superseded: ${by(f)} already finished this cycle`)
    return { ...base, status: 'done-by-other', by: by(f), detail: `${by(f)} finished it (${f.path})` }
  }
  if (res.takenOver.includes(r)) {
    const t = res.winner || res.stale.find((x) => x !== r)
    return { ...base, status: 'taken-over', by: t ? by(t) : null, detail: `this run went quiet past its estimate plus ${o.staleMarginMinutes} minutes and ${t ? by(t) : 'someone'} claimed the chore` }
  }
  if (res.winner === r) return { ...base, status: 'yours', staleAt: isoLocal(new Date(staleAt(r, o.staleMarginMinutes))) }
  if (res.winner && res.winner.claimedAt > r.claimedAt) {
    // this run claimed first but went quiet, and the other claim is now the live one
    return { ...base, status: 'taken-over', by: by(res.winner), detail: `this run went quiet past its estimate plus ${o.staleMarginMinutes} minutes and ${by(res.winner)}'s claim is the live one` }
  }
  if (res.winner) {
    if (mark && isMine && !opts.dryRun) appendLine(full, `- ${stamp(o.now)} superseded: ${by(res.winner)} claimed it first (${res.winner.claimedAtText})`)
    return { ...base, status: 'superseded', by: by(res.winner), detail: `${by(res.winner)} claimed it first at ${res.winner.claimedAtText}` }
  }
  return { ...base, status: 'stale', detail: `no update since ${isoLocal(new Date(r.lastUpdate))}; teammates are offered the chore again. Log a step to keep it.` }
}

function writeEvent(opts, event, text) {
  const s = survey(opts)
  const o = s._opts
  const { r, full } = locateRun(s, opts.run)
  if (r.member !== memberSlug(o.member)) throw new Error(`This run belongs to ${r.claimedBy || r.member}; only they write in it`)
  if (r.status !== 'open') return { run: full, status: r.status === 'finished' ? 'finished' : 'closed', written: false, detail: `the run is already ${r.status}` }
  const before = check(opts)
  // a run that lost the claim may still record that its owner finished (the who-did-what record),
  // but nothing else is written in it
  if (before.status !== 'yours' && before.status !== 'stale' && !(event === 'finished' && before.status === 'taken-over')) return { ...before, written: false }
  if (opts.dryRun) return { ...before, written: false, wouldWrite: `- ${stamp(o.now)} ${event}${text ? ': ' + text : ''}` }
  appendLine(full, `- ${stamp(o.now)} ${event}${text ? ': ' + oneLine(text) : ''}`)
  return { ...before, status: event === 'finished' ? 'finished' : event === 'released' ? 'released' : 'yours', written: true }
}

export const logStep = (opts) => writeEvent(opts, opts.event === 'note' ? 'note' : 'step', opts.text)
export const finish = (opts) => writeEvent(opts, 'finished', opts.text)
export const release = (opts) => writeEvent(opts, 'released', opts.text || 'passed on')

/** Marks one open team to-do as in progress for the member, if it hasn't changed since it was listed. */
export function takeTodo(opts = {}) {
  const o = options(opts)
  const t = readTodos(o)
  if (!t.note || !t.exists) throw new Error('There is no team to-do note')
  const [line, hash] = String(opts.ref || '').split(':')
  const file = path.join(path.resolve(o.teamVault), ...t.note.split('/'))
  const doc = readText(file)
  const lines = doc.text.split('\n')
  const raw = lines[Number(line) - 1]
  if (raw === undefined || lineHash(raw) !== hash) return { status: 'changed', note: t.note, detail: 'the to-do changed since it was listed; list again' }
  const m = TASK_RE.exec(raw)
  if (!m || (m[3] !== ' ' && m[3] !== '<')) return { status: 'taken', note: t.note, detail: 'someone already took it' }
  const next = raw.replace(/\[(.)\]/, '[/]') + ` (${o.member}, ${localDate(o.now)})`
  if (!opts.dryRun) {
    lines[Number(line) - 1] = next
    writeText(file, { ...doc, text: lines.join('\n') })
  }
  return { status: opts.dryRun ? 'would-take' : 'taken-by-you', note: t.note, line: Number(line), text: next.trim() }
}

// ---------- init ----------

export function guideText() {
  return `---
type: ${GUIDE_TYPE}
---
# About chores

Each note in this folder (outside \`Runs\`) is a **chore**: a to-do that comes back on a schedule. Claude offers the chores that are due when you run \`/obsidian-vault:morning\`, and runs one with \`/obsidian-vault:chores\`.

## Writing a chore

Write it for a teammate who has never done it. The fields below are what Claude reads; everything else is for people. Front matter is easiest, but a body line such as \`Recurrence: weekly\` or "Usually takes 20 minutes" works too.

| Field | Example | Notes |
|---|---|---|
| \`recurrence\` | \`daily\`, \`weekdays\`, \`every 2 days\`, \`every week on friday\`, \`monthly\`, \`every month on the 15th\`, \`every 3 months\`, \`yearly\` | Required. A chore is due once per cycle. |
| \`duration\` | \`15\`, \`20 minutes\`, \`1h 30m\` | How long it usually takes. Claude asks whether you can stay that long before you claim it. |
| \`depends_on\` | \`["[[Check the backups]]"]\` | Chores that must be finished this cycle first. |
| \`plugins\` | \`["backup-tools@team-tools"]\` | Claude Code plugins it needs, as \`name@marketplace\`. |
| \`start\` | \`2026-01-05\` | Counts \`every N ...\` and \`yearly\` cycles from this date. |
| \`tags\` | \`[area/work, with/team]\` | Facet tags, as on any note. |

Use numbered steps, not checkboxes: a checkbox here would show on everyone's Task Board.

\`\`\`markdown
---
recurrence: every week on monday
duration: 20 minutes
depends_on: []
plugins: []
tags: [area/work, with/team]
---
# Rotate the on-call notes

Usually takes 20 minutes. Moves last week's on-call notes to the archive and starts a fresh page.

## Steps
1. ...
2. ...

## Done when
The new page is linked from the team home note.
\`\`\`

## Runs

Nobody edits a chore note to mark it done. Each time someone claims a chore, a new note is written for that run in \`Runs/<chore>/<date>-<who>.md\`. Only the person who claimed it writes in it, by adding lines to its log (claimed, steps, finished), so two people never edit the same file. Finished runs are the record of who did what.

- If two people claim the same chore at once, the earlier claim wins and the later one marks its own run superseded.
- A claim that goes quiet for longer than the chore usually takes, plus a margin, is stale: the chore is offered to the team again.
- Leave the run notes where they are; they're history.
`
}

export function init(opts = {}) {
  const vault = path.resolve(String(opts.vault || ''))
  if (!fs.existsSync(vault)) throw new Error(`Vault folder not found: ${vault}`)
  const folder = vaultFolder(vault, opts.choresFolder ?? DEFAULTS.choresFolder, 'chores folder')
  const dir = path.join(vault, ...folder.split('/').filter(Boolean))
  const guide = path.join(dir, 'About chores.md')
  const runs = path.join(dir, RUNS)
  const created = []
  if (!fs.existsSync(dir)) created.push(folder || '.')
  if (!fs.existsSync(runs)) created.push([folder, RUNS].filter(Boolean).join('/'))
  if (!fs.existsSync(guide)) created.push([folder, 'About chores.md'].filter(Boolean).join('/'))
  if (!opts.dryRun) {
    fs.mkdirSync(runs, { recursive: true })
    if (!fs.existsSync(guide)) fs.writeFileSync(guide, guideText(), { encoding: 'utf8', flag: 'wx' })
  }
  return { status: opts.dryRun ? 'dry-run' : 'done', folder, created }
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
  node chores.mjs list      [vault options] [--minutes <n>]
  node chores.mjs claim     [vault options] --chore <name> [--until <HH:MM>] [--plugins-confirmed] [--dry-run]
  node chores.mjs check     [vault options] --run <run note>
  node chores.mjs log       [vault options] --run <run note> --text <what happened> [--event note]
  node chores.mjs finish    [vault options] --run <run note> [--text <note>]
  node chores.mjs release   [vault options] --run <run note> --text <why>
  node chores.mjs take-todo [vault options] --ref <ref from list> [--dry-run]
  node chores.mjs init      --vault <path> --chores-folder <folder> [--dry-run]

Vault options:
  --vault <path>                 the personal vault
  --chores-folder <folder>       its chores folder (default 20-Areas/Chores)
  --team-vault <path>            the shared team vault
  --team-chores-folder <folder>  its chores folder (default Chores)
  --team-todo-note <note>        the team's to-do note in the team vault (default Team To Do.md)
  --member <name>                who you are in run notes (default your user name)
  --stale-margin <minutes>       minutes past the estimate before a quiet claim is stale (default 30)
  --team-marketplace <source>    the team plugin marketplace, for install hints
  --installed-plugins <file>     Claude Code's installed_plugins.json (default ~/.claude/plugins/)
  --now <ISO time>               the time to judge by (default now)`

export function main(argv) {
  const a = parseArgs(argv)
  const cmd = a._[0]
  const cmds = ['list', 'claim', 'check', 'log', 'finish', 'release', 'take-todo', 'init']
  const str = (v) => (typeof v === 'string' ? v : undefined)
  if (!cmd || a.help || !cmds.includes(cmd)) {
    console.error(USAGE)
    return 2
  }
  for (const k of ['vault', 'teamVault']) {
    if (str(a[k]) && !(fs.existsSync(a[k]) && fs.statSync(a[k]).isDirectory())) {
      console.error(`Vault folder not found: ${a[k]}`)
      return 2
    }
  }
  if (cmd !== 'init' && !str(a.vault) && !str(a.teamVault)) {
    console.error('Give --vault, --team-vault or both.\n\n' + USAGE)
    return 2
  }
  const need = { claim: 'chore', check: 'run', log: 'run', finish: 'run', release: 'run', 'take-todo': 'ref' }[cmd]
  if (need && !str(a[need])) {
    console.error(`${cmd} needs --${need}.\n\n${USAGE}`)
    return 2
  }
  if (cmd === 'log' && !str(a.text)) {
    console.error('log needs --text.')
    return 2
  }
  const opts = {
    vault: str(a.vault),
    choresFolder: str(a.choresFolder),
    teamVault: str(a.teamVault),
    teamChoresFolder: str(a.teamChoresFolder),
    teamTodoNote: a.teamTodoNote === true ? undefined : str(a.teamTodoNote),
    member: str(a.member),
    staleMarginMinutes: str(a.staleMargin),
    teamMarketplace: str(a.teamMarketplace),
    installedPlugins: str(a.installedPlugins),
    now: str(a.now),
    minutes: str(a.minutes),
    chore: str(a.chore),
    run: str(a.run),
    text: str(a.text),
    event: str(a.event),
    until: str(a.until),
    ref: str(a.ref),
    pluginsConfirmed: !!a.pluginsConfirmed,
    dryRun: !!a.dryRun,
  }
  let result
  if (cmd === 'list') result = publicSurvey(survey(opts))
  else if (cmd === 'claim') result = claim(opts)
  else if (cmd === 'check') result = check(opts)
  else if (cmd === 'log') result = logStep(opts)
  else if (cmd === 'finish') result = finish(opts)
  else if (cmd === 'release') result = release(opts)
  else if (cmd === 'take-todo') result = takeTodo(opts)
  else {
    if (!str(a.vault)) {
      console.error('init needs --vault.')
      return 2
    }
    result = init(opts)
  }
  process.stdout.write(JSON.stringify(result, null, 2) + '\n')
  return 0
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  try {
    process.exit(main(process.argv.slice(2)))
  } catch (e) {
    console.error(`chores: ${e.message}`)
    process.exit(1)
  }
}
