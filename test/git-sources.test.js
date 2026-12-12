'use strict';
const test = require('node:test'),
  assert = require('node:assert/strict');
const fs = require('node:fs/promises'),
  os = require('node:os'),
  path = require('node:path');
const { execFileSync } = require('node:child_process');
const { readSources } = require('../git-sources');
const Notebook = require('../notebook'),
  Proposals = require('../proposals');
test('读取提交快照而非工作树，原文、提交、路径可随候选和评审稿传递', async (t) => {
  const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'research-source-'));
  t.after(async () => {
    if (path.dirname(temp) === os.tmpdir() && path.basename(temp).startsWith('research-source-'))
      await fs.rm(temp, { recursive: true, force: true });
  });
  const git = (...args) =>
    execFileSync('git', ['-C', temp, ...args], { encoding: 'utf8', windowsHide: true });
  git('init', '-q');
  const file = '审阅 [一].md';
  await fs.writeFile(path.join(temp, file), '\uFEFF签收前核对接收版本。\r\n保留未决项。');
  git('add', '--', file);
  git(
    '-c',
    'user.name=Fixture',
    '-c',
    'user.email=fixture@example.invalid',
    'commit',
    '-qm',
    'fixture'
  );
  const sha = git('rev-parse', 'HEAD').trim();
  await fs.writeFile(path.join(temp, file), '这是尚未提交的修改');
  const sources = await readSources(temp, 'HEAD', [file]),
    book = { schema: 1, title: '签收条件', sources, findings: [] };
  assert.equal(sources[0].text, '签收前核对接收版本。\n保留未决项。');
  assert.equal(sources[0].origin.commit, sha);
  const packet = await Proposals.task(book, ['S1']),
    scope = Proposals.readScope(packet);
  const response = {
    schema: 2,
    question: book.title,
    scope,
    proposals: [
      {
        claim: '签收前核对接收版本',
        followUp: '请接收方确认',
        citations: [{ sourceId: 'S1', line: 1, quote: '核对接收版本', role: 'supports' }],
      },
    ],
  };
  const [candidate] = await Proposals.preview(book, response, scope);
  book.findings.push({ ...candidate, id: 'F' });
  assert.ok(Notebook.brief(book).includes(sha));
  const changed = structuredClone(book);
  changed.sources[0].origin.commit = 'b'.repeat(40);
  await assert.rejects(Proposals.preview(changed, response), /快照已变化/);
  await assert.rejects(readSources(temp, 'missing', [file]), /解析提交/);
  await assert.rejects(readSources(temp, 'HEAD', ['../old.md']), /相对路径/);
  await assert.rejects(readSources(temp, 'HEAD', ['absent.md']), /找不到普通文件/);
  assert.equal(await fs.readFile(path.join(temp, file), 'utf8'), '这是尚未提交的修改');
});
