// Tests for plugins/obsidian-vault/scripts/vault-setup.mjs. Run from the repo root:
//   node --test tests/
// Works in a throwaway folder under the OS temp folder; touches nothing else.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import * as vs from '../plugins/obsidian-vault/scripts/vault-setup.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const script = path.join(here, '..', 'plugins', 'obsidian-vault', 'scripts', 'vault-setup.mjs')
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'vault-setup-'))
const read = (root, rel) => fs.readFileSync(path.join(root, ...rel.split('/')), 'utf8')
const exists = (root, rel) => fs.existsSync(path.join(root, ...rel.split('/')))
const run = (...args) => spawnSync(process.execPath, [script, ...args], { encoding: 'utf8' })

test('check: new and empty folders are ok', () => {
  const root = tmp()
  assert.equal(vs.check(path.join(root, 'New Vault')).state, 'new')
  assert.equal(vs.check(path.join(root, 'a', 'b', 'Deep Vault')).state, 'new')
  fs.mkdirSync(path.join(root, 'Empty'))
  const c = vs.check(path.join(root, 'Empty'))
  assert.equal(c.state, 'empty')
  assert.ok(c.ok)
})

test('check: refuses folders with content, vaults, files and nested vaults', () => {
  const root = tmp()
  fs.mkdirSync(path.join(root, 'Busy'))
  fs.writeFileSync(path.join(root, 'Busy', 'notes.md'), 'mine')
  assert.equal(vs.check(path.join(root, 'Busy')).state, 'not-empty')

  fs.mkdirSync(path.join(root, 'Hidden'))
  fs.writeFileSync(path.join(root, 'Hidden', '.keep'), '')
  assert.equal(vs.check(path.join(root, 'Hidden')).state, 'not-empty', 'a hidden file counts as content')

  fs.mkdirSync(path.join(root, 'Vault', '.obsidian'), { recursive: true })
  assert.equal(vs.check(path.join(root, 'Vault')).state, 'vault')
  const nested = vs.check(path.join(root, 'Vault', 'Inner'))
  assert.equal(nested.state, 'inside-vault')
  assert.equal(nested.vault, path.join(root, 'Vault'))

  fs.writeFileSync(path.join(root, 'a-file'), 'x')
  assert.equal(vs.check(path.join(root, 'a-file')).state, 'file')
  assert.equal(vs.check(path.join(root, 'a-file', 'Vault')).state, 'blocked')
  assert.equal(vs.check(path.parse(root).root).state, 'root')
  for (const p of ['Busy', 'Hidden', 'Vault', 'a-file']) assert.equal(vs.check(path.join(root, p)).ok, false)
})

test('create: the layout the plugin expects', () => {
  const root = tmp()
  const vault = path.join(root, 'Team Vault')
  const r = vs.create(vault, { today: '2026-11-28' })
  assert.equal(r.vault, vault)
  for (const f of ['00-Inbox', '10-Projects', '20-Areas', '30-Resources/Tools', '40-Archive', 'Daily Notes', 'Tags/_local/project', 'Tags/_local/tool', 'Templates']) {
    assert.ok(fs.statSync(path.join(vault, ...f.split('/'))).isDirectory(), f)
  }
  const daily = read(vault, 'Templates/Daily.md')
  assert.match(daily, /^---\ntags:\ndate: \{\{date:YYYY-MM-DD\}\}\nweek: "\[\[\{\{date:GGGG-\[W\]WW\}\}\]\]"\n---\n### ✅ Completed\n- TBD\n### 📋 To Do\n- TBD\n$/)
  assert.deepEqual(JSON.parse(read(vault, '.obsidian/daily-notes.json')), { folder: 'Daily Notes', format: 'YYYY-MM-DD', template: 'Templates/Daily' })
  assert.deepEqual(JSON.parse(read(vault, '.obsidian/templates.json')), { folder: 'Templates' })
  const index = read(vault, '30-Resources/Tools/Code Projects Index.md')
  assert.match(index, /^## Not documented$/m)
  assert.match(index, /updated: 2026-11-28/)
  assert.match(read(vault, 'Start Here.md'), /\[\[2026-11-28\]\]/)
  assert.ok(!/- \[ \]/.test(read(vault, 'Templates/Project.md') + read(vault, 'Templates/Tool.md') + read(vault, 'Start Here.md')), 'no checkboxes, so Task Board stays empty')
  assert.equal(r.settings.vault_path, vault)
  assert.equal(vs.check(vault).state, 'vault', 'the result is a vault')
})

test('create: honors the folder settings, relative or full paths inside the vault', () => {
  const root = tmp()
  const vault = path.join(root, 'V')
  const r = vs.create(vault, { dailyFolder: 'Journal/Days', toolsFolder: path.join(vault, 'Resources', 'Code'), proposedTagsFolder: 'Tags/mine' })
  assert.ok(exists(vault, 'Journal/Days'))
  assert.ok(exists(vault, 'Resources/Code/Code Projects Index.md'))
  assert.ok(exists(vault, 'Tags/mine/area'))
  assert.equal(JSON.parse(read(vault, '.obsidian/daily-notes.json')).folder, 'Journal/Days')
  assert.deepEqual(r.settings, { vault_path: vault, daily_notes_folder: 'Journal/Days', tools_folder: 'Resources/Code', proposed_tags_folder: 'Tags/mine' })
  assert.throws(() => vs.plan(path.join(root, 'W'), { toolsFolder: path.join(root, 'elsewhere') }), /outside the vault/)
  assert.throws(() => vs.plan(path.join(root, 'W'), { dailyFolder: '../up' }), /unusable folder name/)
})

test('create: dry run writes nothing; a folder with content is left untouched', () => {
  const root = tmp()
  const dry = vs.create(path.join(root, 'Dry'), { dryRun: true })
  assert.ok(dry.dryRun && dry.files.includes('Templates/Daily.md'))
  assert.ok(!exists(root, 'Dry'))

  fs.mkdirSync(path.join(root, 'Busy'))
  fs.writeFileSync(path.join(root, 'Busy', 'Templates'), 'a file named like a folder')
  assert.throws(() => vs.create(path.join(root, 'Busy')), /never writes into a folder with content/)
  assert.deepEqual(fs.readdirSync(path.join(root, 'Busy')), ['Templates'])
  assert.equal(read(root, 'Busy/Templates'), 'a file named like a folder')
})

test('create: fills an empty folder; a second run refuses', () => {
  const root = tmp()
  fs.mkdirSync(path.join(root, 'Empty'))
  assert.equal(vs.create(path.join(root, 'Empty')).state, 'empty')
  assert.ok(exists(root, 'Empty/Start Here.md'))
  const before = read(root, 'Empty/Start Here.md')
  assert.throws(() => vs.create(path.join(root, 'Empty')), /already an Obsidian vault/)
  assert.equal(read(root, 'Empty/Start Here.md'), before)
})

test('expandPath: ~ and %VAR%', () => {
  assert.equal(vs.expandPath('~/Vault'), path.join(os.homedir(), 'Vault'))
  process.env.OV_SETUP_TEST = path.join(os.tmpdir(), 'ov')
  assert.equal(vs.expandPath('%OV_SETUP_TEST%/Vault'), path.resolve(path.join(os.tmpdir(), 'ov'), 'Vault'))
  assert.equal(vs.expandPath('"' + path.join(os.tmpdir(), 'q') + '"'), path.join(os.tmpdir(), 'q'))
})

test('command line: check, create, refuse', () => {
  const root = tmp()
  const vault = path.join(root, 'CLI Vault')
  let r = run('check', '--path', vault)
  assert.equal(r.status, 0)
  assert.equal(JSON.parse(r.stdout).state, 'new')
  r = run('create', '--path', vault, '--dry-run')
  assert.equal(r.status, 0)
  assert.ok(!fs.existsSync(vault))
  r = run('create', '--path', vault)
  assert.equal(r.status, 0, r.stderr)
  assert.ok(exists(vault, 'Templates/Daily.md'))
  r = run('create', '--path', vault)
  assert.equal(r.status, 3)
  assert.equal(JSON.parse(r.stdout).created, false)
  assert.equal(run('create').status, 2)
})
