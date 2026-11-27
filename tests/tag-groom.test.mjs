// Tests for plugins/obsidian-vault/scripts/tag-groom.mjs. Run from the repo root:
//   node --test tests/
// Builds a throwaway vault and registry under the OS temp folder; touches nothing else.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import * as tg from '../plugins/obsidian-vault/scripts/tag-groom.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const script = path.join(here, '..', 'plugins', 'obsidian-vault', 'scripts', 'tag-groom.mjs')

function write(root, rel, text) {
  const file = path.join(root, ...rel.split('/'))
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, text, 'utf8')
}
const read = (root, rel) => fs.readFileSync(path.join(root, ...rel.split('/')), 'utf8')

const page = (tag, extra = '') => `---\ntag: ${tag}\naliases: ["#${tag}"]\nfacet: ${tag.split('/')[0]}\nstatus: active\nreplaced_by:\nowner: core\n${extra}---\n\n# ${tag}\n\nDefinition: Something.\n`

function fixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tag-groom-'))
  const vault = path.join(root, 'Vault With Spaces')
  const reg = path.join(root, 'registry')
  // registry clone: manifest plus notes
  const manifest = {
    version: 2,
    facets: ['area', 'with', 'objective', 'project', 'technique', 'tool'],
    teams: [
      { id: 'org', name: 'Org', parent: null, example: false },
      { id: 'org/data', name: 'Data', parent: 'org', example: false },
    ],
    tags: [
      { tag: 'area/home', source: 'core', status: 'active', replaced_by: null },
      { tag: 'area/work', source: 'core', status: 'active', replaced_by: null },
      { tag: 'tool/git', source: 'core', status: 'active', replaced_by: null },
      { tag: 'tool/claude-code', source: 'core', status: 'active', replaced_by: null },
      { tag: 'technique/old-way', source: 'core', status: 'deprecated', replaced_by: 'technique/new-way' },
      { tag: 'technique/new-way', source: 'core', status: 'active', replaced_by: null },
      { tag: 'project/team-thing', source: 'org/data', status: 'active', replaced_by: null },
    ],
  }
  write(reg, 'registry.json', JSON.stringify(manifest))
  write(reg, 'core/area/home.md', page('area/home'))
  write(reg, 'teams/org/team.md', '---\nname: Org\n---\n')
  write(reg, 'teams/org/data/team.md', '---\nname: Data\n---\n')
  write(reg, 'teams/org/data/project/team-thing.md', page('project/team-thing'))

  // imported registry pages (stamped)
  for (const t of ['area/home', 'area/work', 'tool/git', 'tool/claude-code', 'technique/old-way', 'technique/new-way']) {
    write(vault, `Tags/core/${t}.md`, page(t, 'glossary_hash: "abc"\n'))
  }
  // a local page, already there
  write(vault, 'Tags/example-org/example-component/project/christmas-2026.md', page('project/christmas-2026').replace('owner: core', 'owner: local'))
  // a local page that a rename will deprecate
  write(vault, 'Tags/_local/tool/gits.md', page('tool/gits').replace('owner: core', 'owner: local'))

  // daily notes
  for (let d = 1; d <= 6; d++) {
    const day = `2026-11-0${d}`
    write(
      vault,
      `Daily Notes/${day}.md`,
      `---\ntags:\ndate: ${day}\n---\n### ✅ Completed\n- Rotated the Splunk indexes. #area/work #tool/splunk\n- Fixed a bug. #tools/git #area/work\n` +
        (d <= 2 ? `- Planned gifts. #project/christmas-2026 #with/family\n` : '') +
        (d === 1 ? '- Old habit. #technique/old-way\n- Odd one. #MyIdea #waiting\n' : '') +
        '### 📋 To Do\n- [ ] Read docs #tool/splunk\n',
    )
  }
  // copies and excluded folders don't count
  write(vault, 'Daily Notes/2026-11-01 (1).md', '- dup #tool/splunk #tool/splunk-copy\n')
  write(vault, 'Daily Notes/2026-11-01 (previous).md', '- dup #tool/splunk-copy\n')
  write(vault, 'Templates/Daily.md', '- template #tools/git\n')
  write(vault, 'Scheduled Agents/2026-W45 Digest.md', '- digest #tool/splunk #tools/git\n')
  // code, links and comments never count
  write(
    vault,
    '10-Projects/P/P.md',
    '---\ntags: [tool/notepad, "#area/home"]\n---\n# P\n\nSee [[Note#heading]] and [x](https://e.com/#frag) and `#tool/not-a-tag`.\n\n```\n#tool/in-code\n```\n<!-- #tool/in-comment -->\nColor 1#2 and #123 are not tags. Done #tool/notepad.\n',
  )
  write(vault, '10-Projects/Q/Q.md', '---\r\ntags:\r\n  - tools/git\r\n  - area/work\r\n---\r\nBody #tools/git/sub stays.\r\n')
  // client settings pointing at nothing reachable: the explicit --registry is used in tests
  return { root, vault, reg }
}

test('bodyTags skips code, comments, links and numbers', () => {
  const tags = tg.bodyTags('a #x/y b`#no` [[n#h]] ](u#f) <!-- #c --> #12 #ok/1\n```\n#fence\n```\n#last')
  assert.deepEqual(tags, ['x/y', 'ok/1', 'last'])
})

test('variantOf fixes plural facets and names', () => {
  const known = new Set(['tool/git', 'project/home-lab'])
  const facets = ['tool', 'project']
  assert.equal(tg.variantOf('tools/git', known, facets), 'tool/git')
  assert.equal(tg.variantOf('tool/gits', known, facets), 'tool/git')
  assert.equal(tg.variantOf('project/home_lab', known, facets), 'project/home-lab')
  assert.equal(tg.variantOf('tool/svn', known, facets), null)
})

test('inventory classifies tags against the registry and pages', async () => {
  const { root, vault, reg } = fixture()
  try {
    const inv = await tg.inventory(vault, { registry: reg, pageFolder: 'Tags/_local' })
    assert.deepEqual(inv.registry.sources, [path.join(reg, 'registry.json')])
    const pages = inv.pages.map((p) => p.tag)
    assert.ok(pages.includes('tool/splunk'))
    assert.ok(pages.includes('tool/notepad'))
    assert.ok(!pages.includes('tool/splunk-copy'), 'copies are not counted')
    assert.ok(!pages.includes('tool/in-code') && !pages.includes('tool/not-a-tag') && !pages.includes('tool/in-comment'))
    assert.ok(!pages.includes('project/christmas-2026'), 'already has a local page')
    const splunk = inv.pages.find((p) => p.tag === 'tool/splunk')
    assert.equal(splunk.notes, 6, 'daily notes only; digest, copies excluded')
    assert.equal(splunk.days, 6)
    assert.ok(splunk.samples[0].includes('Splunk'))
    const renames = Object.fromEntries(inv.renames.map((r) => [r.tag, r.to]))
    assert.equal(renames['tools/git'], 'tool/git')
    assert.equal(renames['technique/old-way'], 'technique/new-way')
    assert.ok(inv.nonconforming.some((n) => n.tag === 'myidea'))
    assert.ok(!inv.nonconforming.some((n) => n.tag === 'waiting'), 'Task Board tags are ignored')
    assert.ok(inv.notImported.some((n) => n.tag === 'with/family') === false)
    assert.deepEqual(inv.share.map((s) => s.tag), ['tool/splunk'])
    assert.ok(!inv.share.some((s) => s.tag.startsWith('with/')))
    assert.deepEqual(inv.registry.teams, ['org', 'org/data'])
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})

test('without a reachable registry the imported pages stand in', async () => {
  const { root, vault } = fixture()
  try {
    const inv = await tg.inventory(vault, {})
    assert.match(inv.registry.sources[0], /imported tag pages/)
    assert.ok(inv.renames.some((r) => r.tag === 'tools/git' && r.to === 'tool/git'))
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})

test('review writes a note that changes nothing else, and apply only does ticked lines', async () => {
  const { root, vault, reg } = fixture()
  try {
    const before = read(vault, 'Daily Notes/2026-11-01.md')
    const { note } = await tg.writeReview(vault, { registry: reg, pageFolder: 'Tags/_local' })
    assert.match(note, /^00-Inbox\/Tag Reviews\/Tag Review \d{4}-\d{2}-\d{2}\.md$/)
    assert.equal(read(vault, 'Daily Notes/2026-11-01.md'), before)
    let text = read(vault, note)
    assert.match(text, /type: tag-review/)
    // the note explains the workflow itself: front matter properties and a guide callout
    const fm = text.split('\n---\n')[0]
    assert.match(fm, /\nnext_step: ".*\/obsidian-vault:groom-tags apply.*"/)
    assert.match(fm, /\nchanges_registry: "No\./)
    assert.match(text, /> \[!info\] How this review works/)
    assert.match(text, /only add pages under `Tags\/_local`/)
    assert.match(text, /registry server is never changed/)
    assert.match(text, /- \[ \] `tool\/splunk` .*<!-- groom:page tool\/splunk -->/)
    assert.match(text, /<!-- groom:rename tools\/git tool\/git -->/)
    assert.match(text, /<!-- groom:promote tool\/splunk TEAM -->/)
    // the review note itself never counts as usage
    const again = await tg.inventory(vault, { registry: reg, pageFolder: 'Tags/_local' })
    assert.equal(again.pages.find((p) => p.tag === 'tool/splunk').notes, 6)

    // nothing ticked: nothing happens
    let r = await tg.apply(vault, note, { registry: reg, pageFolder: 'Tags/_local' })
    assert.equal(r.pages.length + r.renames.length + r.promotions.length, 0)

    // tick: splunk page with a definition, the tools/git rename, and the promotion
    text = text
      .replace('- [ ] `tool/splunk` (', '- [x] `tool/splunk` (')
      .replace(/(- \[x\] `tool\/splunk` .*?Definition: )_\(fill in\)_/, '$1Log search and indexing platform.')
      .replace('- [ ] `tools/git` →', '- [x] `tools/git` →')
      .replace(/- \[ \] (`tool\/splunk` \(\d+ notes on \d+ days\) to team `)TEAM(`\. Definition: )_\(fill in\)_ <!-- groom:promote tool\/splunk TEAM -->/, '- [x] $1org/data$2Log search platform the data team runs. <!-- groom:promote tool/splunk org/data -->')
    write(vault, note, text)

    const dry = await tg.apply(vault, note, { registry: reg, pageFolder: 'Tags/_local', registryClone: reg, dryRun: true })
    assert.equal(dry.pages.length, 1)
    assert.ok(!fs.existsSync(path.join(vault, 'Tags', '_local', 'tool', 'splunk.md')), 'dry run writes nothing')

    r = await tg.apply(vault, note, { registry: reg, pageFolder: 'Tags/_local', registryClone: reg })
    assert.deepEqual(r.skipped, [])
    assert.equal(read(vault, 'Tags/_local/tool/splunk.md'), '---\ntag: tool/splunk\naliases: ["#tool/splunk"]\nfacet: tool\nstatus: proposed\nreplaced_by:\nowner: local\n---\n\n# tool/splunk\n\nDefinition: Log search and indexing platform.\n')
    const ren = r.renames[0]
    assert.equal(ren.from, 'tools/git')
    assert.equal(read(vault, 'Daily Notes/2026-11-03.md').includes('#tool/git #area/work'), true)
    assert.equal(read(vault, 'Templates/Daily.md'), '- template #tool/git\n', 'templates are renamed too')
    assert.match(read(vault, 'Scheduled Agents/2026-W45 Digest.md'), /#tools\/git/, 'plugin output is left alone')
    const q = read(vault, '10-Projects/Q/Q.md')
    assert.match(q, /\r\n {2}- tool\/git\r\n/)
    assert.match(q, /#tools\/git\/sub stays\.\r\n$/, 'nested tag untouched, CRLF kept')
    assert.match(read(vault, 'Tags/core/tool/git.md'), /glossary_hash/)
    // promotion written into the clone, LF only, team owner
    const promoted = read(reg, 'teams/org/data/tool/splunk.md')
    assert.match(promoted, /status: proposed/)
    assert.match(promoted, /owner: org\/data/)
    assert.match(promoted, /Definition: Log search platform the data team runs\./)
    assert.ok(!promoted.includes('\r'))
    // the note records what was applied, so a second run does nothing
    const after = read(vault, note)
    assert.match(after, /\(applied \d{4}-\d{2}-\d{2}\) <!-- groom-done:page tool\/splunk -->/)
    r = await tg.apply(vault, note, { registry: reg, pageFolder: 'Tags/_local', registryClone: reg })
    assert.equal(r.pages.length + r.renames.length + r.promotions.length, 0)
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})

test('rename deprecates the old local tag page and handles inline front matter', async () => {
  const { root, vault, reg } = fixture()
  try {
    write(vault, '10-Projects/R/R.md', '---\ntags: [tool/gits, area/home]\n---\nUsing #tool/gits here.\n')
    write(vault, 'review.md', '---\ntype: tag-review\n---\n- [x] `tool/gits` → `tool/git` <!-- groom:rename tool/gits tool/git -->\n')
    const r = await tg.apply(vault, 'review.md', { registry: reg })
    assert.equal(r.renames[0].deprecatedPage, 'Tags/_local/tool/gits.md')
    assert.equal(read(vault, '10-Projects/R/R.md'), '---\ntags: [tool/git, area/home]\n---\nUsing #tool/git here.\n')
    const old = read(vault, 'Tags/_local/tool/gits.md')
    assert.match(old, /status: deprecated/)
    assert.match(old, /replaced_by: tool\/git/)
    assert.match(old, /aliases: \["#tool\/gits"\]/)
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})

test('apply refuses unsafe or unfinished items', async () => {
  const { root, vault, reg } = fixture()
  try {
    write(
      vault,
      'review.md',
      [
        '- [x] page <!-- groom:page area/home -->',
        '- [x] page <!-- groom:page project/team-thing -->',
        '- [x] page <!-- groom:page MyIdea -->',
        '- [x] promote Definition: x <!-- groom:promote tool/splunk TEAM -->',
        '- [x] promote Definition: x <!-- groom:promote with/family org/data -->',
        '- [x] promote Definition: x <!-- groom:promote project/team-thing org/data -->',
        '- [x] promote Definition: _(fill in)_ <!-- groom:promote tool/notepad org/data -->',
        '- [x] promote Definition: x <!-- groom:promote tool/notepad nobody -->',
      ].join('\n'),
    )
    const r = await tg.apply(vault, 'review.md', { registry: reg, registryClone: reg })
    assert.equal(r.pages.length, 0)
    assert.equal(r.promotions.length, 0)
    assert.equal(r.skipped.length, 8)
    assert.ok(!fs.existsSync(path.join(reg, 'teams', 'org', 'data', 'with')))
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})

test('client settings supply the registry URL, never a token', () => {
  const { root, vault } = fixture()
  try {
    write(vault, '.obsidian/plugins/tag-registry-client/data.json', JSON.stringify({ sources: [{ repoUrl: 'https://user:secret@github.com/o/r', ref: 'dev', authMethod: 'https', token: 't' }, { repoUrl: 'https://github.com/o/private', authMethod: 'token' }] }))
    const locs = tg.registryLocations(vault)
    assert.equal(locs.length, 1)
    assert.equal(tg.manifestUrl(locs[0]), 'https://raw.githubusercontent.com/o/r/dev/registry.json')
    assert.equal(tg.manifestUrl('https://gitlab.example.com/g/r.git'), 'https://gitlab.example.com/g/r/-/raw/main/registry.json')
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})

test('command line prints usage and JSON', async () => {
  const { root, vault, reg } = fixture()
  try {
    const { execFileSync } = await import('node:child_process')
    const out = execFileSync(process.execPath, [script, 'inventory', '--vault', vault, '--registry', reg], { encoding: 'utf8' })
    const inv = JSON.parse(out)
    assert.ok(inv.pages.length > 0)
    let code = 0
    try {
      execFileSync(process.execPath, [script, 'bogus'], { stdio: 'pipe' })
    } catch (e) {
      code = e.status
    }
    assert.equal(code, 2)
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})

test('folder settings may be full paths inside the vault, never outside it', () => {
  const v = path.resolve('/home/me/My Vault')
  assert.equal(tg.vaultFolder(v, 'Tags/_local'), 'Tags/_local')
  assert.equal(tg.vaultFolder(v, 'Tags\\_local\\'), 'Tags/_local')
  assert.equal(tg.vaultFolder(v, path.join(v, 'Tags')), 'Tags')
  assert.equal(tg.vaultFolder(v, v), '')
  assert.throws(() => tg.vaultFolder(v, '/home/me/Other/Tags'), /outside the vault/)
  assert.throws(() => tg.vaultFolder(v, 'Tags/../../x'), /unusable folder name/)
  // A Windows path to another vault, or one with a drive letter in the middle, is refused rather than nested.
  assert.throws(() => tg.vaultFolder(v, 'H:/My Drive/second_brain/vault/Tags'), /outside the vault/)
  assert.throws(() => tg.vaultFolder(v, 'Tags/H:/x'), /unusable folder name "H:"/)
})

test('apply writes pages under a full-path page folder inside the vault, and refuses one outside', async () => {
  const { root, vault, reg } = fixture()
  try {
    write(vault, 'review.md', '- [x] page Definition: A thing. <!-- groom:page project/new-thing -->')
    const r = await tg.apply(vault, 'review.md', { registry: reg, pageFolder: path.join(vault, 'Tags') + path.sep })
    assert.deepEqual(r.pages.map((p) => p.path), ['Tags/project/new-thing.md'])
    assert.match(read(vault, 'Tags/project/new-thing.md'), /Definition: A thing\./)
    write(vault, 'review2.md', '- [x] page Definition: B. <!-- groom:page project/other-thing -->')
    await assert.rejects(tg.apply(vault, 'review2.md', { registry: reg, pageFolder: path.join(root, 'elsewhere') }), /outside the vault/)
    assert.ok(!fs.existsSync(path.join(root, 'elsewhere')))
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})
