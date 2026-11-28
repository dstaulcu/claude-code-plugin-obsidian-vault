// Tests for plugins/obsidian-vault/scripts/backlog-groom.mjs. Run from the repo root:
//   node --test tests/
// Builds a throwaway vault under the OS temp folder; touches nothing else.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import * as bg from '../plugins/obsidian-vault/scripts/backlog-groom.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const script = path.join(here, '..', 'plugins', 'obsidian-vault', 'scripts', 'backlog-groom.mjs')
const TODAY = '2026-11-27'

function write(root, rel, text) {
  const file = path.join(root, ...rel.split('/'))
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, text, 'utf8')
}
const read = (root, rel) => fs.readFileSync(path.join(root, ...rel.split('/')), 'utf8')
const exists = (root, rel) => fs.existsSync(path.join(root, ...rel.split('/')))

const daily = (day, todos, done = '') => `---\ntags:\ndate: ${day}\n---\n### ✅ Completed\n${done || '- TBD\n'}### 📋 To Do\n${todos}`

function fixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'backlog-groom-'))
  const vault = path.join(root, 'Vault With Spaces')
  write(vault, 'Daily Notes/2026-11-20.md', daily('2026-11-20', '- [ ] Order sealant for the driveway\n- [ ] Book the dinner after the concert 📅 2026-11-22\n- [ ] Call the plumber #area/home\n'))
  write(vault, 'Daily Notes/2026-11-24.md', daily('2026-11-24', '- [ ] Order sealant for the driveway\n- [ ] Test the Wi-Fi Router Transition setup\n- [x] Renew the domain #area/home\n'))
  write(vault, 'Daily Notes/Week of 2026-11-15/2026-11-16.md', daily('2026-11-16', '- [ ] renew the domain\n- [ ] Read the docs [[Splunk]] 📅 2026-12-15\n'))
  write(vault, '10-Projects/Driveway Crack Repair/Driveway Crack Repair.md', '---\ntags: [project/driveway-crack-repair, area/home]\n---\n# Driveway Crack Repair\n\n## Steps\n- [ ] Order sealant for the driveway #project/driveway-crack-repair\n- [ ] Clean the cracks\n- [ ] Fill the cracks\n- [ ] Seal the edges\n')
  write(vault, '10-Projects/Wi-Fi Router Transition/Wi-Fi Router Transition.md', '# Wi-Fi Router Transition\n')
  write(vault, '30-Resources/Treadmill Console Steps.md', '# Treadmill Console Steps\n\n## How to start\n- [ ] Press Start\n- [ ] Pick a program\n- [ ] Set the incline\n\n```\n- [ ] not a box\n```\n')
  write(vault, '30-Resources/Tools/my-repo/readme.md', '# my-repo\n\n## Next ideas\n- [ ] Add a CLI flag\n- [ ] Write docs\n- [ ] Ship 1.0\n')
  write(vault, 'Daily Notes/2026-11-24 (1).md', daily('2026-11-24', '- [ ] Order sealant for the driveway\n'))
  write(vault, '10-Projects/Orphan (previous).md', '- [ ] Something only here\n')
  write(vault, '00-Inbox/Tag Reviews/Tag Review 2026-11-20.md', '---\ntype: tag-review\n---\n- [ ] `tool/x` page <!-- groom:page tool/x -->\n')
  write(vault, '00-Inbox/Quick capture.md', '- [ ] Look into the new library\n')
  write(vault, 'Templates/Daily.md', '- [ ] template box\n')
  write(vault, 'Scheduled Agents/Digest.md', '- [ ] agent box\n')
  write(vault, 'Tags/_local/project/driveway-crack-repair.md', '---\naliases: ["#project/driveway-crack-repair"]\n---\n- [ ] not backlog\n')
  return { root, vault }
}

test('normText and isBare', () => {
  assert.equal(bg.normText('Renew the [[Domain|domain]] #area/home 📅 2026-12-01 ⏫'), 'renew the domain')
  assert.equal(bg.normText('renew   the domain!'), 'renew the domain')
  assert.ok(bg.isBare('Call the plumber #waiting'))
  assert.ok(!bg.isBare('Call the plumber #area/home'))
  assert.ok(!bg.isBare('Read [[Splunk]]'))
  assert.ok(!bg.isBare('See https://example.com'))
})

test('refs round-trip paths with spaces', () => {
  const ref = bg.makeRef('Daily Notes/2026-11-20.md', 6, '- [ ] Order sealant')
  assert.ok(!/\s/.test(ref))
  const r = bg.parseRef(ref)
  assert.equal(r.path, 'Daily Notes/2026-11-20.md')
  assert.equal(r.line, 6)
  assert.equal(r.hash, bg.lineHash('- [ ] Order sealant'))
})

test('addToLine puts links and tags before dates and skips ones already there', () => {
  assert.equal(bg.addToLine('- [ ] Call the plumber 📅 2026-12-01', ['#area/home', '[[Plumbing]]']), '- [ ] Call the plumber #area/home [[Plumbing]] 📅 2026-12-01')
  assert.equal(bg.addToLine('- [ ] Call #area/home', ['#area/home']), '- [ ] Call #area/home')
  assert.deepEqual(bg.addTokens('[[Wi-Fi Router Transition]] #project/x'), ['[[Wi-Fi Router Transition]]', '#project/x'])
  assert.equal(bg.addTokens('#area/home and some words'), null)
})

test('inventory sorts the backlog into suggestions', () => {
  const { root, vault } = fixture()
  try {
    const inv = bg.inventory(vault, { today: TODAY })
    // Looks done: ticked in another note
    assert.deepEqual(inv.done.map((t) => t.path), ['Daily Notes/Week of 2026-11-15/2026-11-16.md'])
    // Repeated: the project hub copy is kept, daily copies are suggested
    assert.deepEqual(inv.dup.map((t) => t.path).sort(), ['Daily Notes/2026-11-20.md', 'Daily Notes/2026-11-24.md'])
    assert.ok(inv.dup.every((t) => t.keepPath === '10-Projects/Driveway Crack Repair/Driveway Crack Repair.md'))
    // Overdue: due before today; a future date is not
    assert.deepEqual(inv.overdue.map((t) => t.text), ['Book the dinner after the concert 📅 2026-11-22'])
    // Bare: no link and no facet tag
    const bare = inv.bare.map((t) => t.text)
    assert.ok(bare.includes('Test the Wi-Fi Router Transition setup'))
    assert.ok(bare.includes('Clean the cracks'))
    assert.ok(bare.includes('Look into the new library'))
    assert.ok(!bare.includes('Call the plumber #area/home'))
    assert.ok(!bare.includes('Press Start'), 'checklist steps are not listed as bare')
    assert.ok(!bare.includes('Book the dinner after the concert 📅 2026-11-22'), 'one suggestion per to-do')
    const wifi = inv.bare.find((t) => t.text.startsWith('Test the Wi-Fi'))
    assert.deepEqual(wifi.candidates, ['[[Wi-Fi Router Transition]]'])
    const clean = inv.bare.find((t) => t.text === 'Clean the cracks')
    assert.deepEqual(clean.siblingTags, ['project/driveway-crack-repair'])
    // Checklists: only in resources, not under a to-do heading, not in code
    assert.equal(inv.checklists.length, 1)
    assert.equal(inv.checklists[0].path, '30-Resources/Treadmill Console Steps.md')
    assert.equal(inv.checklists[0].count, 3)
    // Copies: one with an original, one without
    assert.deepEqual(inv.copies.map((c) => c.path), ['Daily Notes/2026-11-24 (1).md'])
    assert.equal(inv.copies[0].same, false)
    assert.deepEqual(inv.copiesWithoutOriginal.map((c) => c.path), ['10-Projects/Orphan (previous).md'])
    // Noise is counted, never suggested
    assert.equal(inv.counts.inReviewNotes, 1)
    assert.equal(inv.counts.inCopies, 2)
    const all = [...inv.done, ...inv.dup, ...inv.overdue, ...inv.bare].map((t) => t.path)
    assert.ok(!all.some((p) => p.startsWith('Templates') || p.startsWith('Scheduled Agents') || p.startsWith('Tags') || p.includes('Tag Review')))
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})

test('review writes a dated note in 00-Inbox/Backlog Grooms and changes nothing else', () => {
  const { root, vault } = fixture()
  try {
    const before = read(vault, 'Daily Notes/2026-11-20.md')
    const r = bg.writeReview(vault, { today: TODAY })
    assert.equal(r.note, '00-Inbox/Backlog Grooms/Backlog Groom 2026-11-27.md')
    const text = read(vault, r.note)
    assert.match(text, /^---\ntags:\ndate: 2026-11-27\ntype: backlog-groom\nnext_step: "/)
    assert.match(text, /How this review works/)
    for (const h of ['## Looks done', '## Repeated', '## Overdue', '## Bare to-dos', "## Checklists that aren't to-dos", '## Old copies', '## For your information']) assert.ok(text.includes(h), h)
    assert.match(text, /- \[ \] `Test the Wi-Fi Router Transition setup` in \[\[Daily Notes\/2026-11-24\|2026-11-24\]\] line \d+\. Add: _\(fill in\)_ <!-- backlog:link \S+ -->/)
    assert.match(text, /Orphan \(previous\).*may be the only version/)
    assert.match(text, /- \[ \] `Book the dinner after the concert` in .* due 2026-11-22\. <!--/, 'no dates or tags in a review line, so Task Board does not read them as the card\'s own')
    assert.ok(!/^- \[ \] `[^`]*#/m.test(text))
    assert.equal(read(vault, 'Daily Notes/2026-11-20.md'), before)
    // the review note itself is never counted as backlog, and a second one doesn't look like a sync copy
    const r2 = bg.writeReview(vault, { today: TODAY })
    assert.equal(r2.note, '00-Inbox/Backlog Grooms/Backlog Groom 2026-11-27-2.md')
    assert.equal(r2.inventory.counts.reviewNotes, 2)
    assert.ok(!r2.inventory.copies.some((c) => c.path.includes('Backlog Groom')))
    assert.equal(bg.newestReview(vault, {}), '00-Inbox/Backlog Grooms/Backlog Groom 2026-11-27-2.md')
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})

function tickAll(vault, note, { add } = {}) {
  let text = read(vault, note)
  text = text.replace(/^- \[ \] (.*<!-- backlog:)/gm, '- [x] $1')
  if (add) for (const [frag, val] of Object.entries(add)) text = text.replace(new RegExp(`(${frag}.*?Add: )_\\(fill in\\)_`), `$1${val}`)
  write(vault, note, text)
}

test('apply does only ticked lines, never deletes, and stamps them', () => {
  const { root, vault } = fixture()
  try {
    const { note } = bg.writeReview(vault, { today: TODAY })
    // nothing ticked: nothing happens
    assert.deepEqual(bg.apply(vault, note, { today: TODAY }).done, [])
    tickAll(vault, note, { add: { 'Test the Wi-Fi': '[[Wi-Fi Router Transition]] #area/home', 'Clean the cracks': 'some words #x/y' } })
    const linesBefore = read(vault, 'Daily Notes/2026-11-20.md').split('\n').length

    const dry = bg.apply(vault, note, { today: TODAY, dryRun: true })
    assert.equal(dry.done.length, 1)
    assert.equal(read(vault, 'Daily Notes/2026-11-20.md').includes('[-]'), false, 'dry run writes nothing')
    assert.ok(exists(vault, 'Daily Notes/2026-11-24 (1).md'))

    const rep = bg.apply(vault, note, { today: TODAY })
    assert.equal(rep.done.length, 1)
    assert.equal(rep.cancelled.length, 3) // two repeats, one overdue
    assert.equal(rep.linked.length, 1)
    assert.ok(rep.skipped.some((s) => /placeholder/.test(s.why)))
    assert.ok(rep.skipped.some((s) => /something other than/.test(s.why)))
    assert.equal(rep.checklists.length, 1)
    assert.deepEqual(rep.copiesMoved, [{ from: 'Daily Notes/2026-11-24 (1).md', to: '.trash/2026-11-24 (1).md' }])

    const d20 = read(vault, 'Daily Notes/2026-11-20.md')
    assert.match(d20, /- \[-\] Order sealant for the driveway/)
    assert.match(d20, /- \[-\] Book the dinner after the concert 📅 2026-11-22/)
    assert.equal(d20.split('\n').length, linesBefore, 'no line removed')
    assert.match(read(vault, 'Daily Notes/Week of 2026-11-15/2026-11-16.md'), /- \[x\] renew the domain ✅ 2026-11-27/)
    assert.match(read(vault, 'Daily Notes/2026-11-24.md'), /- \[ \] Test the Wi-Fi Router Transition setup \[\[Wi-Fi Router Transition\]\] #area\/home/)
    assert.match(read(vault, '10-Projects/Driveway Crack Repair/Driveway Crack Repair.md'), /- \[ \] Order sealant for the driveway #project/, 'the kept copy stays open')
    const steps = read(vault, '30-Resources/Treadmill Console Steps.md')
    assert.match(steps, /^- Press Start$/m)
    assert.match(steps, /^- Set the incline$/m)
    assert.match(steps, /```\n- \[ \] not a box\n```/)
    assert.ok(!exists(vault, 'Daily Notes/2026-11-24 (1).md'))
    assert.ok(exists(vault, '.trash/2026-11-24 (1).md'))
    assert.ok(exists(vault, '10-Projects/Orphan (previous).md'), 'a copy without an original is never offered')

    const after = read(vault, note)
    assert.match(after, /\(applied 2026-11-27\) <!-- backlog-done:done /)
    assert.match(after, /Clean the cracks.*<!-- backlog:link /, 'skipped lines keep their marker')
    // a second run does nothing new
    const again = bg.apply(vault, note, { today: TODAY })
    assert.equal(again.done.length + again.cancelled.length + again.linked.length + again.checklists.length + again.copiesMoved.length, 0)
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})

test('apply finds a to-do that moved and skips one that changed', () => {
  const { root, vault } = fixture()
  try {
    const { note } = bg.writeReview(vault, { today: TODAY })
    tickAll(vault, note)
    // a line inserted above shifts the overdue to-do; the 11-24 repeat is reworded
    const d20 = read(vault, 'Daily Notes/2026-11-20.md').replace('### 📋 To Do\n', '### 📋 To Do\n- [ ] A new one\n')
    write(vault, 'Daily Notes/2026-11-20.md', d20)
    write(vault, 'Daily Notes/2026-11-24.md', read(vault, 'Daily Notes/2026-11-24.md').replace('- [ ] Order sealant for the driveway', '- [ ] Order sealant (two tubes)'))
    const rep = bg.apply(vault, note, { today: TODAY })
    assert.ok(rep.cancelled.some((c) => c.why === 'overdue'))
    assert.ok(rep.skipped.some((s) => /changed since the review/.test(s.why)))
    assert.match(read(vault, 'Daily Notes/2026-11-24.md'), /- \[ \] Order sealant \(two tubes\)/)
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})

test('apply keeps CRLF line endings', () => {
  const { root, vault } = fixture()
  try {
    write(vault, 'Daily Notes/2026-11-20.md', read(vault, 'Daily Notes/2026-11-20.md').replace(/\n/g, '\r\n'))
    const { note } = bg.writeReview(vault, { today: TODAY })
    tickAll(vault, note)
    bg.apply(vault, note, { today: TODAY })
    const raw = fs.readFileSync(path.join(vault, 'Daily Notes', '2026-11-20.md'), 'utf8')
    assert.ok(raw.includes('- [-] Book the dinner after the concert 📅 2026-11-22\r\n'))
    assert.ok(!/[^\r]\n/.test(raw))
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})

test('the command line writes a review and applies the newest one', () => {
  const { root, vault } = fixture()
  try {
    const run = (...args) => spawnSync(process.execPath, [script, ...args], { encoding: 'utf8' })
    const r = run('review', '--vault', vault, '--today', TODAY)
    assert.equal(r.status, 0, r.stderr)
    const out = JSON.parse(r.stdout)
    assert.equal(out.note, '00-Inbox/Backlog Grooms/Backlog Groom 2026-11-27.md')
    assert.ok(out.bareToFill.some((b) => b.candidates.includes('[[Wi-Fi Router Transition]]')))
    tickAll(vault, out.note)
    const a = run('apply', '--vault', vault, '--today', TODAY, '--dry-run')
    assert.equal(a.status, 0, a.stderr)
    assert.equal(JSON.parse(a.stdout).dryRun, true)
    assert.equal(run('review').status, 2)
    const full = run('review', '--vault', vault, '--review-folder', path.join(root, 'elsewhere'))
    assert.equal(full.status, 1)
    assert.match(full.stderr, /outside the vault/)
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})

test('apply still finds a review left in 00-Inbox before 0.7.1', () => {
  const { root, vault } = fixture()
  try {
    write(vault, '00-Inbox/Backlog Groom 2026-11-20.md', '---\ntype: backlog-groom\n---\n')
    assert.equal(bg.newestReview(vault, {}), '00-Inbox/Backlog Groom 2026-11-20.md')
    write(vault, '00-Inbox/Backlog Grooms/Backlog Groom 2026-11-21.md', '---\ntype: backlog-groom\n---\n')
    assert.equal(bg.newestReview(vault, {}), '00-Inbox/Backlog Grooms/Backlog Groom 2026-11-21.md')
    assert.equal(bg.newestReview(vault, { reviewFolder: 'Elsewhere' }), null, 'a folder you chose is never swapped for 00-Inbox')
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})
