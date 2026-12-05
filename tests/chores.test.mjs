// Tests for plugins/obsidian-vault/scripts/chores.mjs. Run from the repo root:
//   node --test tests/
// Builds a throwaway personal vault and team vault under the OS temp folder; touches nothing else.
// Times are judged in UTC so the dates don't depend on the machine running the tests.

process.env.TZ = 'UTC'

import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import * as ch from '../plugins/obsidian-vault/scripts/chores.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const script = path.join(here, '..', 'plugins', 'obsidian-vault', 'scripts', 'chores.mjs')

function write(root, rel, text) {
  const file = path.join(root, ...rel.split('/'))
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, text, 'utf8')
  return file
}
const read = (file) => fs.readFileSync(file, 'utf8')

const chore = (fm, body) => `---\n${fm}\n---\n${body}`

function fixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'chores-'))
  const vault = path.join(root, 'My Vault')
  const team = path.join(root, 'Team Vault')
  fs.mkdirSync(path.join(vault, '.obsidian'), { recursive: true })
  fs.mkdirSync(path.join(team, '.obsidian'), { recursive: true })
  write(vault, '20-Areas/Chores/Water the plants.md', chore('recurrence: every 3 days\nduration: 10 minutes\ntags: [area/home]', '# Water the plants\n\nThe ferns by the window and the herbs.\n'))
  write(vault, '20-Areas/Chores/Inbox zero.md', '# Inbox zero\n\nRecurrence: weekdays\n\nUsually takes 20 minutes. Clear the inbox down to nothing.\n')
  write(vault, '20-Areas/Chores/Half written.md', '# Half written\n\nSomething I do now and then.\n')
  write(team, 'Chores/Check the backups.md', chore('recurrence: daily\nduration: 15\ntags: [area/work, with/team]', '# Check the backups\n\nLook at last night\'s backup report.\n\n## Steps\n1. Open the report.\n2. Check every job is green.\n'))
  write(team, 'Chores/Weekly report.md', chore('recurrence: every week on friday\nduration: 45 minutes\ndepends_on: ["[[Check the backups]]"]\nplugins: ["report-kit@team-tools"]', '# Weekly report\n\nWrite the weekly status report.\n'))
  write(team, 'Chores/Rotate the logs.md', chore('recurrence: monthly\nduration: 1h', '# Rotate the logs\n'))
  write(team, 'Team To Do.md', '# Team To Do\n\n- [ ] Order more toner #area/work\n- [/] Fix the printer (sam, 2026-12-04)\n- [ ] Ask facilities about the key #waiting\n- [x] Done thing\n```\n- [ ] not a to-do\n```\n')
  const plugins = write(root, 'installed_plugins.json', JSON.stringify({ version: 2, plugins: { 'other@team-tools': [{ scope: 'user' }] } }))
  return { root, vault, team, plugins }
}

const base = (f, extra = {}) => ({ vault: f.vault, teamVault: f.team, installedPlugins: f.plugins, member: 'dave', teamMarketplace: 'example-org/team-tools', ...extra })
const byKey = (s, key) => s.chores.find((c) => c.key === key)

test('parseRecurrence reads the ways people write it', () => {
  assert.deepEqual(ch.parseRecurrence('daily'), { unit: 'day', n: 1 })
  assert.deepEqual(ch.parseRecurrence('Every 2 days'), { unit: 'day', n: 2 })
  assert.deepEqual(ch.parseRecurrence('weekdays'), { unit: 'weekday', n: 1 })
  assert.deepEqual(ch.parseRecurrence('weekly'), { unit: 'week', n: 1, weekday: 1 })
  assert.deepEqual(ch.parseRecurrence('every week on Friday'), { unit: 'week', n: 1, weekday: 5 })
  assert.deepEqual(ch.parseRecurrence('every tuesday'), { unit: 'week', n: 1, weekday: 2 })
  assert.deepEqual(ch.parseRecurrence('every thurs'), { unit: 'week', n: 1, weekday: 4 })
  assert.deepEqual(ch.parseRecurrence('every month'), { unit: 'month', n: 1, day: 1 })
  assert.deepEqual(ch.parseRecurrence('every 2 weeks on wed'), { unit: 'week', n: 2, weekday: 3 })
  assert.deepEqual(ch.parseRecurrence('🔁 every month when done'), { unit: 'month', n: 1, day: 1 })
  assert.deepEqual(ch.parseRecurrence('every month on the 15th'), { unit: 'month', n: 1, day: 15 })
  assert.deepEqual(ch.parseRecurrence('every 3 months'), { unit: 'month', n: 3, day: 1 })
  assert.deepEqual(ch.parseRecurrence('yearly'), { unit: 'month', n: 12, day: null })
  assert.equal(ch.parseRecurrence('whenever I feel like it'), null)
  assert.equal(ch.parseRecurrence(''), null)
})

test('cycleStart finds the start of the current cycle', () => {
  // 2026-12-05 is a Saturday
  assert.equal(ch.cycleStart({ unit: 'day', n: 1 }, '2026-12-05'), '2026-12-05')
  assert.equal(ch.cycleStart({ unit: 'weekday', n: 1 }, '2026-12-05'), '2026-12-04')
  assert.equal(ch.cycleStart({ unit: 'weekday', n: 1 }, '2026-12-07'), '2026-12-07')
  assert.equal(ch.cycleStart({ unit: 'week', n: 1, weekday: 1 }, '2026-12-05'), '2026-11-30')
  assert.equal(ch.cycleStart({ unit: 'week', n: 1, weekday: 5 }, '2026-12-05'), '2026-12-04')
  assert.equal(ch.cycleStart({ unit: 'week', n: 1, weekday: 5 }, '2026-12-03'), '2026-11-27')
  assert.equal(ch.cycleStart({ unit: 'week', n: 2, weekday: 1 }, '2026-12-05', '2026-11-23'), '2026-11-23')
  assert.equal(ch.cycleStart({ unit: 'week', n: 2, weekday: 1 }, '2026-12-08', '2026-11-23'), '2026-12-07')
  assert.equal(ch.cycleStart({ unit: 'day', n: 3 }, '2026-12-05', '2026-12-01'), '2026-12-04')
  assert.equal(ch.cycleStart({ unit: 'month', n: 1, day: 1 }, '2026-12-05'), '2026-12-01')
  assert.equal(ch.cycleStart({ unit: 'month', n: 1, day: 15 }, '2026-12-05'), '2026-11-15')
  assert.equal(ch.cycleStart({ unit: 'month', n: 1, day: 31 }, '2026-11-30'), '2026-11-30')
  assert.equal(ch.cycleStart({ unit: 'month', n: 3, day: 1 }, '2026-12-05', '2026-01-10'), '2026-10-01')
  assert.equal(ch.cycleStart({ unit: 'month', n: 12, day: null }, '2026-12-05', '2025-03-10'), '2026-03-10')
  assert.equal(ch.cycleStart({ unit: 'month', n: 12, day: null }, '2026-02-05', '2025-03-10'), '2025-03-10')
})

test('parseMinutes', () => {
  assert.equal(ch.parseMinutes('15'), 15)
  assert.equal(ch.parseMinutes('20 minutes'), 20)
  assert.equal(ch.parseMinutes('1h 30m'), 90)
  assert.equal(ch.parseMinutes('2 hours'), 120)
  assert.equal(ch.parseMinutes('soon'), null)
})

test('parseChore reads front matter or the body, and warns instead of failing', () => {
  const body = ch.parseChore('Chores/Inbox zero.md', '# Inbox zero\n\n**How often:** weekdays\nDepends on: [[Sort the mail]], [[Coffee|coffee]]\n\nUsually takes about 1 hour. Clear it.\n')
  assert.deepEqual(body.recurrence, { unit: 'weekday', n: 1 })
  assert.equal(body.estimateMinutes, 60)
  assert.deepEqual(body.dependsOn, ['Sort the mail', 'Coffee'])
  assert.deepEqual(body.warnings, [])
  const loose = ch.parseChore('Chores/Loose.md', '# Loose\n\nDo it sometimes.\n')
  assert.equal(loose.recurrence, null)
  assert.equal(loose.estimateMinutes, 30)
  assert.equal(loose.warnings.length, 2)
  assert.equal(loose.description, 'Do it sometimes.')
})

test('list: personal chores first, states, dependencies, plugins and the time budget', () => {
  const f = fixture()
  const s = ch.survey(base(f, { now: '2026-12-05T09:00:00Z', minutes: '40' }))
  assert.equal(s.today, '2026-12-05')
  assert.deepEqual(s.chores.map((c) => c.vault), ['personal', 'personal', 'personal', 'team', 'team', 'team'])
  assert.equal(byKey(s, 'personal:Half written').state, 'needs-attention')
  assert.equal(byKey(s, 'personal:Inbox zero').cycle, '2026-12-04')
  assert.equal(byKey(s, 'personal:Inbox zero').estimateMinutes, 20)
  const report = byKey(s, 'team:Weekly report')
  assert.equal(report.state, 'blocked')
  assert.match(report.reasons.join(), /Check the backups/)
  // 40 minutes: Inbox zero (20) and Water the plants (10) fit, Check the backups (15) doesn't any more
  assert.deepEqual(s.offers, ['personal:Inbox zero', 'personal:Water the plants'])
  assert.equal(byKey(s, 'team:Check the backups').fits, false)
  assert.equal(byKey(s, 'team:Rotate the logs').estimateMinutes, 60)
  assert.deepEqual(s.teamTodos.todos.map((t) => [t.text, t.status, t.offer]), [
    ['Order more toner #area/work', 'open', true],
    ['Fix the printer (sam, 2026-12-04)', 'in-progress', false],
    ['Ask facilities about the key #waiting', 'waiting', false],
  ])
})

test('claim writes a run note only its claimant writes, and the log is append-only', () => {
  const f = fixture()
  const at = (t) => `2026-12-05T${t}:00Z`
  const r = ch.claim(base(f, { now: at('09:05'), chore: 'Check the backups', until: '09:30' }))
  assert.equal(r.status, 'claimed')
  assert.equal(r.run, 'Chores/Runs/Check the backups/2026-12-05-dave.md')
  const file = path.join(f.team, 'Chores', 'Runs', 'Check the backups', '2026-12-05-dave.md')
  const first = read(file)
  assert.match(first, /^---\nchore: "\[\[Chores\/Check the backups\|Check the backups\]\]"\ncycle: 2026-12-05\nclaimed_by: dave\nclaimed_at: 2026-12-05T09:05:00\+00:00\nestimate_minutes: 15\nonline_until: 09:30\n---/)
  assert.match(first, /- 2026-12-05 09:05 claimed: usually takes 15 minutes; online until 09:30\n$/)
  // the definition is never touched
  assert.doesNotMatch(read(path.join(f.team, 'Chores', 'Check the backups.md')), /dave/)

  // someone else sees it in progress and can't claim it
  const sam = ch.survey(base(f, { now: at('09:10'), member: 'sam' }))
  assert.equal(byKey(sam, 'team:Check the backups').state, 'in-progress')
  assert.equal(ch.claim(base(f, { now: at('09:10'), member: 'sam', chore: 'Check the backups' })).status, 'refused')
  assert.throws(() => ch.logStep(base(f, { now: at('09:10'), member: 'sam', run: file, text: 'hi' })), /belongs to dave/)

  assert.equal(ch.logStep(base(f, { now: at('09:12'), run: file, text: 'step 2 done' })).written, true)
  assert.equal(ch.finish(base(f, { now: at('09:20'), run: file })).status, 'finished')
  assert.ok(read(file).startsWith(first))
  assert.match(read(file), /09:12 step: step 2 done\n- 2026-12-05 09:20 finished\n$/)
  assert.equal(ch.finish(base(f, { now: at('09:21'), run: file })).written, false)

  const after = ch.survey(base(f, { now: at('09:30') }))
  assert.equal(byKey(after, 'team:Check the backups').state, 'done')
  // its dependent is unblocked now, but needs a plugin dave doesn't have
  const report = byKey(after, 'team:Weekly report')
  assert.equal(report.state, 'needs-plugins')
  assert.deepEqual(report.plugins[0].install, ['claude plugin marketplace add example-org/team-tools', 'claude plugin install report-kit@team-tools --scope user'])
  // tomorrow is a new cycle
  assert.equal(byKey(ch.survey(base(f, { now: '2026-12-06T08:00:00Z' })), 'team:Check the backups').state, 'open')
})

test('two claims that crossed: the earliest wins and the later run marks itself superseded', () => {
  const f = fixture()
  // sam's claim arrived by sync after dave had already checked
  const sam = write(f.team, 'Chores/Runs/Check the backups/2026-12-05-sam.md', '---\nchore: "[[Check the backups]]"\ncycle: 2026-12-05\nclaimed_by: sam\nclaimed_at: 2026-12-05T04:05:00-05:00\nestimate_minutes: 15\n---\n## Log\n- 2026-12-05 04:05 claimed\n')
  const dave = write(f.team, 'Chores/Runs/Check the backups/2026-12-05-dave.md', '---\nchore: "[[Check the backups]]"\ncycle: 2026-12-05\nclaimed_by: dave\nclaimed_at: 2026-12-05T09:05:30+00:00\nestimate_minutes: 15\n---\n## Log\n- 2026-12-05 09:05 claimed\n')
  const now = '2026-12-05T09:07:00Z'
  assert.equal(ch.check(base(f, { now, member: 'sam', run: sam })).status, 'yours')
  const d = ch.check(base(f, { now, run: dave }))
  assert.equal(d.status, 'superseded')
  assert.equal(d.by, 'sam')
  assert.match(read(dave), /- 2026-12-05 09:07 superseded: sam claimed it first \(2026-12-05T04:05:00-05:00\)\n$/)
  assert.equal(ch.logStep(base(f, { now, run: dave, text: 'x' })).written, false)
  assert.equal(byKey(ch.survey(base(f, { now })), 'team:Check the backups').state, 'in-progress')
})

test('a quiet claim goes stale, is offered again, and the newcomer takes it over', () => {
  const f = fixture()
  const old = ch.claim(base(f, { now: '2026-12-05T09:00:00Z', member: 'sam', chore: 'Check the backups' }))
  // 15 minute estimate + 30 minute margin: still live at 09:44, stale at 09:46
  assert.equal(byKey(ch.survey(base(f, { now: '2026-12-05T09:44:00Z' })), 'team:Check the backups').state, 'in-progress')
  const s = ch.survey(base(f, { now: '2026-12-05T09:46:00Z' }))
  assert.equal(byKey(s, 'team:Check the backups').state, 'stale')
  assert.ok(s.offers.includes('team:Check the backups'))
  // sam sees their own quiet claim as theirs, not as a new offer
  assert.equal(byKey(ch.survey(base(f, { now: '2026-12-05T09:46:00Z', member: 'sam' })), 'team:Check the backups').state, 'yours')

  const mine = ch.claim(base(f, { now: '2026-12-05T09:50:00Z', chore: 'Check the backups' }))
  assert.equal(mine.status, 'claimed')
  assert.deepEqual(mine.takesOverFrom, ['sam'])
  // sam comes back: their run was taken over, so no more steps, but a finish is still recorded
  const back = { now: '2026-12-05T09:55:00Z', member: 'sam', run: old.runFile }
  assert.equal(ch.check(base(f, back)).status, 'taken-over')
  assert.equal(ch.logStep(base(f, { ...back, text: 'step 2' })).written, false)
  assert.equal(ch.check(base(f, { now: '2026-12-05T09:55:00Z', run: mine.runFile })).status, 'yours')
  // a step keeps a claim live past its estimate
  assert.equal(ch.logStep(base(f, { now: '2026-12-05T10:30:00Z', run: mine.runFile, text: 'slow report' })).written, true)
  assert.equal(byKey(ch.survey(base(f, { now: '2026-12-05T10:50:00Z', member: 'kim' })), 'team:Check the backups').state, 'in-progress')
  // a stale-margin setting changes the threshold
  assert.equal(byKey(ch.survey(base(f, { now: '2026-12-05T10:50:00Z', member: 'kim', staleMarginMinutes: '10' })), 'team:Check the backups').state, 'stale')
})

test('release passes a chore back right away', () => {
  const f = fixture()
  const r = ch.claim(base(f, { now: '2026-12-05T09:00:00Z', chore: 'personal:Water the plants' }))
  assert.equal(r.status, 'claimed')
  assert.equal(ch.release(base(f, { now: '2026-12-05T09:02:00Z', run: r.runFile, text: 'have to leave' })).status, 'released')
  assert.match(read(r.runFile), /09:02 released: have to leave\n$/)
  assert.equal(byKey(ch.survey(base(f, { now: '2026-12-05T09:03:00Z' })), 'personal:Water the plants').state, 'open')
  // a second claim the same day gets its own note
  const again = ch.claim(base(f, { now: '2026-12-05T10:00:00Z', chore: 'Water the plants' }))
  assert.equal(path.basename(again.runFile), '2026-12-05-dave-2.md')
})

test('plugins that cannot be checked need a confirmation to claim', () => {
  const f = fixture()
  write(f.team, 'Chores/Runs/Check the backups/2026-12-04-sam.md', '---\nclaimed_by: sam\nclaimed_at: 2026-12-04T09:00:00Z\ncycle: 2026-12-04\n---\n- 2026-12-04 09:20 finished\n')
  write(f.team, 'Chores/Runs/Check the backups/2026-12-05-sam.md', '---\nclaimed_by: sam\nclaimed_at: 2026-12-05T09:00:00Z\ncycle: 2026-12-05\n---\n- 2026-12-05 09:20 finished\n')
  const opts = base(f, { now: '2026-12-05T10:00:00Z', installedPlugins: path.join(f.root, 'nope.json'), chore: 'Weekly report' })
  assert.equal(byKey(ch.survey(opts), 'team:Weekly report').plugins[0].status, 'unknown')
  assert.equal(ch.claim(opts).status, 'refused')
  assert.equal(ch.claim({ ...opts, pluginsConfirmed: true }).status, 'claimed')
})

test('take-todo marks a team to-do in progress if it has not changed', () => {
  const f = fixture()
  const s = ch.survey(base(f, { now: '2026-12-05T09:00:00Z' }))
  const ref = s.teamTodos.todos[0].ref
  const r = ch.takeTodo(base(f, { now: '2026-12-05T09:00:00Z', ref }))
  assert.equal(r.status, 'taken-by-you')
  assert.match(read(path.join(f.team, 'Team To Do.md')), /- \[\/\] Order more toner #area\/work \(dave, 2026-12-05\)\n/)
  assert.equal(ch.takeTodo(base(f, { ref })).status, 'changed')
})

test('init creates the folder, Runs and a guide that is not a chore', () => {
  const f = fixture()
  const r = ch.init({ vault: f.team, choresFolder: 'Shared/Chores' })
  assert.deepEqual(r.created, ['Shared/Chores', 'Shared/Chores/Runs', 'Shared/Chores/About chores.md'])
  assert.deepEqual(ch.init({ vault: f.team, choresFolder: 'Shared/Chores' }).created, [])
  const s = ch.survey({ teamVault: f.team, teamChoresFolder: 'Shared/Chores', now: '2026-12-05T09:00:00Z' })
  assert.deepEqual(s.chores, [])
  assert.throws(() => ch.init({ vault: f.team, choresFolder: '/elsewhere/Chores' }), /outside the vault/)
})

test('command line', () => {
  const f = fixture()
  const run = (...args) => spawnSync(process.execPath, [script, ...args], { encoding: 'utf8', env: { ...process.env, TZ: 'UTC' } })
  const list = run('list', '--vault', f.vault, '--team-vault', f.team, '--member', 'dave', '--installed-plugins', f.plugins, '--now', '2026-12-05T09:00:00Z')
  assert.equal(list.status, 0, list.stderr)
  const j = JSON.parse(list.stdout)
  assert.equal(j.chores.length, 6)
  assert.equal(j._all, undefined)
  const claim = run('claim', '--team-vault', f.team, '--member', 'dave', '--chore', 'Check the backups', '--now', '2026-12-05T09:00:00Z', '--dry-run')
  assert.equal(JSON.parse(claim.stdout).status, 'would-claim')
  assert.equal(fs.existsSync(path.join(f.team, 'Chores', 'Runs')), false)
  assert.equal(run('claim', '--team-vault', f.team).status, 2)
  assert.equal(run('list').status, 2)
  const bad = run('claim', '--team-vault', f.team, '--chore', 'Nope')
  assert.equal(bad.status, 1)
  assert.match(bad.stderr, /No chore named "Nope"/)
})
