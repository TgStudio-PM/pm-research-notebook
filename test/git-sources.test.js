'use strict';
const test = require('node:test'),
  assert = require('node:assert/strict');
const fs = require('node:fs/promises'),
  os = require('node:os'),
  path = require('node:path');
const { execFileSync } = require('node:child_process');
const { readSources, reviseSources } = require('../git-sources');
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
  const saved = structuredClone(book);
  const same = await reviseSources(book, temp, 'HEAD', ['S1']);
  assert.equal(same.changes[0].state, '正文相同');
  assert.deepEqual(same.book, saved);
  await fs.writeFile(path.join(temp, file), '下一轮走查。\n签收前核对接收版本。');
  git('add', '--', file);
  git('-c','user.name=Fixture','-c','user.email=fixture@example.invalid','commit','-qm','revise');
  await fs.writeFile(path.join(temp, file), '尚未提交的下一版');
  const newer = await reviseSources(book, temp, 'HEAD', ['S1']);
  assert.deepEqual(book, saved);
  assert.deepEqual(newer.book.findings, saved.findings);
  assert.equal(newer.changes[0].affected, 1);
  const revised = newer.book.sources[1];
  assert.equal(revised.revisionOf, 'S1');
  assert.equal(revised.origin.commit, git('rev-parse','HEAD').trim());
  assert.equal(revised.text, '下一轮走查。\n签收前核对接收版本。');
  assert.ok(Notebook.reviewRevision(newer.book, 'S1', revised.id)[0].ready);
  const again = await reviseSources(newer.book, temp, 'HEAD', ['S1']);
  assert.deepEqual(again.book, newer.book);
  assert.equal(again.changes[0].state, '已有修订');
  const tampered = structuredClone(book);
  tampered.sources[0].text += '改写';
  await assert.rejects(reviseSources(tampered,temp,'HEAD',['S1']), /与记录的提交不一致/);
  await assert.rejects(reviseSources(book,temp,'HEAD',['S1','S1']), /不重复/);

  const movedPath = 'review/交付 规则.md';
  await fs.mkdir(path.join(temp, 'review'));
  await fs.writeFile(path.join(temp, file), revised.text);
  git('mv', '--', file, movedPath);
  git('-c','user.name=Fixture','-c','user.email=fixture@example.invalid','commit','-qm','rename unchanged material');
  await fs.writeFile(path.join(temp, movedPath), '尚未提交的新路径修改');
  await assert.rejects(reviseSources(newer.book, temp, 'HEAD', [revised.id]), /找不到普通文件/);
  await assert.rejects(reviseSources(newer.book, temp, 'HEAD', [revised.id], {newPath:'../other.md'}), /相对路径/);
  await assert.rejects(reviseSources(newer.book, temp, 'HEAD', ['S1', revised.id], {newPath:movedPath}), /请选择一份/);

  const input = path.join(temp, 'before-rename.json');
  const output = path.join(temp, 'after-rename.json');
  await fs.writeFile(input, JSON.stringify(newer.book));
  const cli = path.resolve(__dirname, '..', 'cli.js');
  const log = execFileSync(process.execPath, ['--', cli, 'revise-git', input, output, temp, 'HEAD',
    revised.id, '--new-path', movedPath], { encoding: 'utf8', windowsHide: true });
  assert.ok(log.includes(file + ' → ' + movedPath));
  const moved = JSON.parse(await fs.readFile(output, 'utf8'));
  const reopened = moved.sources.at(-1);
  assert.deepEqual(moved.sources.slice(0, -1), newer.book.sources);
  assert.deepEqual(moved.findings, newer.book.findings);
  assert.deepEqual(reopened.origin, {kind:'git', path:movedPath, commit:git('rev-parse','HEAD').trim()});
  assert.equal(reopened.text, revised.text);
  assert.equal(reopened.revisionOf, revised.id);
  assert.equal(Notebook.reviewRevision(moved, revised.id, reopened.id).length, 1);
  assert.deepEqual((await reviseSources(moved, temp, 'HEAD', [revised.id], {newPath:movedPath})).book, moved);
  assert.equal(await fs.readFile(path.join(temp, movedPath), 'utf8'), '尚未提交的新路径修改');

});
