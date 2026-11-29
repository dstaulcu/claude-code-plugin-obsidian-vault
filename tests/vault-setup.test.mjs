// Tests for plugins/obsidian-vault/scripts/vault-setup.mjs. Run from the repo root:
//   node --test tests/
// Works in a throwaway folder under the OS temp folder; touches nothing else.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import http from 'node:http'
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

test('create: the layout the plugin expects', async () => {
  const root = tmp()
  const vault = path.join(root, 'Team Vault')
  const r = await vs.create(vault, { today: '2026-11-28' })
  assert.equal(r.vault, vault)
  for (const f of ['00-Inbox', '00-Inbox/Tag Reviews', '00-Inbox/Backlog Grooms', '10-Projects', '20-Areas', '30-Resources/Tools', '40-Archive', 'Daily Notes', 'Tags/_local/project', 'Tags/_local/tool', 'Templates']) {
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

test('create: honors the folder settings, relative or full paths inside the vault', async () => {
  const root = tmp()
  const vault = path.join(root, 'V')
  const r = await vs.create(vault, {
    dailyFolder: 'Journal/Days',
    toolsFolder: path.join(vault, 'Resources', 'Code'),
    proposedTagsFolder: 'Tags/mine',
    tagReviewFolder: 'Reviews/Tags',
    backlogReviewFolder: '00-Inbox',
  })
  assert.ok(exists(vault, 'Journal/Days'))
  assert.ok(exists(vault, 'Reviews/Tags'))
  assert.ok(!exists(vault, '00-Inbox/Backlog Grooms'))
  assert.match(read(vault, 'Start Here.md'), /\| Reviews\/Tags \| Dated tag review notes/)
  assert.ok(exists(vault, 'Resources/Code/Code Projects Index.md'))
  assert.ok(exists(vault, 'Tags/mine/area'))
  assert.equal(JSON.parse(read(vault, '.obsidian/daily-notes.json')).folder, 'Journal/Days')
  assert.deepEqual(r.settings, {
    vault_path: vault,
    daily_notes_folder: 'Journal/Days',
    tools_folder: 'Resources/Code',
    proposed_tags_folder: 'Tags/mine',
    tag_review_folder: 'Reviews/Tags',
    backlog_review_folder: '00-Inbox',
  })
  assert.throws(() => vs.plan(path.join(root, 'W'), { toolsFolder: path.join(root, 'elsewhere') }), /outside the vault/)
  assert.throws(() => vs.plan(path.join(root, 'W'), { dailyFolder: '../up' }), /unusable folder name/)
})

test('create: dry run writes nothing; a folder with content is left untouched', async () => {
  const root = tmp()
  const dry = await vs.create(path.join(root, 'Dry'), { dryRun: true })
  assert.ok(dry.dryRun && dry.files.includes('Templates/Daily.md'))
  assert.ok(!exists(root, 'Dry'))

  fs.mkdirSync(path.join(root, 'Busy'))
  fs.writeFileSync(path.join(root, 'Busy', 'Templates'), 'a file named like a folder')
  await assert.rejects(vs.create(path.join(root, 'Busy')), /never writes into a folder with content/)
  assert.deepEqual(fs.readdirSync(path.join(root, 'Busy')), ['Templates'])
  assert.equal(read(root, 'Busy/Templates'), 'a file named like a folder')
})

test('create: fills an empty folder; a second run refuses', async () => {
  const root = tmp()
  fs.mkdirSync(path.join(root, 'Empty'))
  assert.equal((await vs.create(path.join(root, 'Empty'))).state, 'empty')
  assert.ok(exists(root, 'Empty/Start Here.md'))
  const before = read(root, 'Empty/Start Here.md')
  await assert.rejects(vs.create(path.join(root, 'Empty')), /already an Obsidian vault/)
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

// ---------- community plugins ----------

/** Serves fake plugin releases at http://127.0.0.1:<port>/<owner>/<repo>/releases/download/<tag>/<file>. */
async function releaseServer(releases) {
  const hits = []
  const server = http.createServer((req, res) => {
    hits.push(req.url)
    const body = releases[req.url]
    if (body === undefined) {
      res.writeHead(404)
      return res.end('Not Found')
    }
    res.writeHead(200)
    res.end(body)
  })
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  return { base: `http://127.0.0.1:${server.address().port}`, hits, close: () => new Promise((r) => server.close(r)) }
}

function writeList(dir, base, extra = {}) {
  const file = path.join(dir, 'my-plugins.json')
  fs.writeFileSync(
    file,
    JSON.stringify({
      placeholderHost: 'github.internal.example',
      plugins: [
        { id: 'task-board', name: 'Task Board', why: 'boards', version: '1.0.0', repos: { public: `${base}/pub/Task-Board`, internal: `${base}/mirror/Task-Board` } },
        { id: 'smart-composer', name: 'Smart Composer', why: 'chat', version: '2.0.0', repos: { public: `${base}/pub/composer`, internal: 'https://github.internal.example/x/composer' } },
      ],
      ...extra,
    }),
  )
  return file
}

const manifest = (id, version) => JSON.stringify({ id, name: id, version })

test('plugins: the built-in list suggests Task Board, Smart Composer and Tag Registry Client; internal addresses are placeholders', () => {
  const pub = vs.listPlugins(undefined, 'public')
  assert.deepEqual(pub.plugins.map((p) => p.id), ['task-board', 'smart-composer', 'tag-registry-client'])
  assert.ok(pub.plugins.every((p) => p.ready && p.repo.startsWith('https://github.com/') && /^\d+\.\d+\.\d+$/.test(p.version)))
  assert.equal(pub.plugins[0].link, 'obsidian://show-plugin?id=task-board')
  const trc = pub.plugins.find((p) => p.id === 'tag-registry-client')
  assert.equal(trc.inPluginBrowser, false)
  assert.equal(trc.link, `https://github.com/dstaulcu/obsidian-tag-registry-client/releases/tag/${trc.version}`)
  const internal = vs.listPlugins(undefined, 'internal')
  assert.ok(internal.plugins.every((p) => !p.ready && /placeholder/.test(p.problem) && p.repo.includes('github.internal.example')))
  assert.throws(() => vs.listPlugins(undefined, 'gitlab'), /public or internal/)
})

test('create: without --plugins, Start Here suggests every plugin and nothing is installed', async () => {
  const root = tmp()
  const vault = path.join(root, 'V')
  const r = await vs.create(vault, { fetch: () => assert.fail('nothing should be downloaded') })
  assert.deepEqual(r.plugins, [])
  assert.ok(!exists(vault, '.obsidian/community-plugins.json'))
  assert.ok(!exists(vault, '.obsidian/plugins'))
  const start = read(vault, 'Start Here.md')
  assert.match(start, /## Community plugins/)
  assert.match(start, /\| \[Task Board\]\(obsidian:\/\/show-plugin\?id=task-board\) \| .+ \| Not installed \|/)
  assert.match(start, /\[Smart Composer\]\(obsidian:\/\/show-plugin\?id=smart-composer\)/)
  assert.match(start, /\[Tag Registry Client\]\(https:\/\/github\.com\/dstaulcu\/obsidian-tag-registry-client\/releases\/tag\/0\.1\.2\)/)
  assert.match(start, /Tag Registry Client isn't in Obsidian's plugin browser/)
})

test('create: installs picked plugins from their releases, pinned, and turns them on', async () => {
  const root = tmp()
  const srv = await releaseServer({
    '/pub/Task-Board/releases/download/1.0.0/manifest.json': manifest('task-board', '1.0.0'),
    '/pub/Task-Board/releases/download/1.0.0/main.js': 'module.exports = "board"',
    '/pub/Task-Board/releases/download/1.0.0/styles.css': '.board{}',
    '/pub/composer/releases/download/2.0.0/manifest.json': manifest('smart-composer', '2.0.0'),
    '/pub/composer/releases/download/2.0.0/main.js': 'module.exports = "composer"',
  })
  try {
    const list = writeList(root, srv.base)
    const vault = path.join(root, 'Plugged')
    const dry = await vs.create(vault, { plugins: 'all', pluginList: list, dryRun: true })
    assert.equal(srv.hits.length, 0, 'a dry run downloads nothing')
    assert.ok(dry.files.includes('.obsidian/plugins/smart-composer/main.js'))
    assert.ok(!fs.existsSync(vault))

    const r = await vs.create(vault, { plugins: 'task-board, smart-composer', pluginList: list })
    assert.deepEqual(JSON.parse(read(vault, '.obsidian/community-plugins.json')), ['task-board', 'smart-composer'])
    assert.equal(read(vault, '.obsidian/plugins/task-board/main.js'), 'module.exports = "board"')
    assert.equal(read(vault, '.obsidian/plugins/task-board/styles.css'), '.board{}')
    assert.equal(JSON.parse(read(vault, '.obsidian/plugins/smart-composer/manifest.json')).version, '2.0.0')
    assert.ok(!exists(vault, '.obsidian/plugins/smart-composer/styles.css'), 'styles.css is optional')
    assert.deepEqual(r.plugins.map((p) => [p.id, p.version, p.source]), [['task-board', '1.0.0', 'public'], ['smart-composer', '2.0.0', 'public']])
    assert.match(r.trustPrompt, /trust/)
    const start = read(vault, 'Start Here.md')
    assert.match(start, /Installed, version 1\.0\.0, from public GitHub/)
    assert.match(start, /Trust author and enable plugins/)
    assert.equal(vs.check(vault).state, 'vault')
  } finally {
    await srv.close()
  }
})

test('create: internal source pulls from the mirror and refuses placeholder addresses', async () => {
  const root = tmp()
  const srv = await releaseServer({
    '/mirror/Task-Board/releases/download/1.0.0/manifest.json': manifest('task-board', '1.0.0'),
    '/mirror/Task-Board/releases/download/1.0.0/main.js': 'mirror',
  })
  try {
    const list = writeList(root, srv.base)
    await assert.rejects(vs.create(path.join(root, 'A'), { plugins: 'smart-composer', pluginSource: 'internal', pluginList: list }), /still a placeholder/)
    await assert.rejects(vs.create(path.join(root, 'A'), { plugins: 'task-board', pluginSource: 'internal' }), /still a placeholder/, 'the built-in list ships placeholders')
    await assert.rejects(vs.create(path.join(root, 'A'), { plugins: 'nope', pluginList: list }), /isn't in the plugin list/)
    assert.ok(!exists(root, 'A'))

    const vault = path.join(root, 'Internal')
    await vs.create(vault, { plugins: 'task-board', pluginSource: 'internal', pluginList: list })
    assert.equal(read(vault, '.obsidian/plugins/task-board/main.js'), 'mirror')
    assert.ok(srv.hits.every((h) => h.startsWith('/mirror/')))
    assert.match(read(vault, 'Start Here.md'), /from your internal GitHub[\s\S]*won't open/)
  } finally {
    await srv.close()
  }
})

test('create: a failed or wrong download writes nothing', async () => {
  const root = tmp()
  const srv = await releaseServer({
    '/pub/Task-Board/releases/download/1.0.0/manifest.json': manifest('task-board', '0.9.0'),
    '/pub/Task-Board/releases/download/1.0.0/main.js': 'x',
  })
  try {
    const list = writeList(root, srv.base)
    const wrong = path.join(root, 'Wrong')
    await assert.rejects(vs.create(wrong, { plugins: 'task-board', pluginList: list }), (e) => e.download?.plugin === 'task-board' && /not task-board 1\.0\.0/.test(e.message))
    assert.ok(!fs.existsSync(wrong))
    const missing = path.join(root, 'Missing')
    await assert.rejects(vs.create(missing, { plugins: 'smart-composer', pluginList: list }), /answered 404/)
    assert.ok(!fs.existsSync(missing))
  } finally {
    await srv.close()
  }
})

test('plugin list: bad entries are refused', () => {
  const root = tmp()
  const bad = (plugins) => {
    const f = path.join(root, `l${Math.random()}.json`)
    fs.writeFileSync(f, JSON.stringify({ plugins }))
    return () => vs.loadPluginList(f)
  }
  assert.throws(bad([{ id: 'Bad Id', version: '1.0.0', repos: {} }]), /"id"/)
  assert.throws(bad([{ id: 'a', version: 'latest', repos: {} }]), /"version"/)
  assert.throws(bad([{ id: 'a', version: '1.0.0', repos: { public: 'http://github.com/o/r' } }]), /https/)
  assert.throws(bad([{ id: 'a', version: '1.0.0', repos: { public: 'https://u:p@github.com/o/r' } }]), /plain repo address/)
  assert.throws(bad([{ id: 'a', version: '1.0.0' }, { id: 'a', version: '1.0.0' }]), /twice/)
})

test('command line: plugins, and a placeholder source stops create', () => {
  const root = tmp()
  let r = run('plugins')
  assert.equal(r.status, 0, r.stderr)
  assert.equal(JSON.parse(r.stdout).plugins.length, 3)
  r = run('create', '--path', path.join(root, 'X'), '--plugins', 'task-board', '--plugin-source', 'internal')
  assert.equal(r.status, 1)
  assert.match(r.stderr, /placeholder/)
  assert.ok(!fs.existsSync(path.join(root, 'X')))
  r = run('create', '--path', path.join(root, 'Y'), '--plugins', 'all', '--dry-run')
  assert.equal(r.status, 0, r.stderr)
  assert.equal(JSON.parse(r.stdout).plugins.length, 3)
})
