'use strict';
const test = require('node:test'),
  assert = require('node:assert/strict');
const cp = require('node:child_process'),
  fs = require('node:fs/promises'),
  path = require('node:path'),
  os = require('node:os');
const cli = path.resolve(__dirname, '../cli.js');
function run(args, cwd) {
  return cp.spawnSync(process.execPath, [cli, ...args], { cwd, encoding: 'utf8' });
}
test('从 UTF-8 文件建笔记、限制材料范围、核对候选并生成交接稿', async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'notebook-cli-'));
  t.after(async () => {
    if (
      path.dirname(path.resolve(dir)) === path.resolve(os.tmpdir()) &&
      path.basename(dir).startsWith('notebook-cli-')
    )
      await fs.rm(dir, { recursive: true, force: true });
  });
  await fs.writeFile(path.join(dir, '原文.md'), '\uFEFF借阅记录\r\n同馆沿用编号');
  await fs.writeFile(path.join(dir, '另一个.md'), '未选材料');
  assert.equal(run(['init', '续借', 'book.json', '原文.md', '另一个.md'], dir).status, 0);
  assert.match(run(['list', 'book.json'], dir).stdout, /S1\s+原文.md/);
  assert.equal(run(['prepare', 'book.json', 'task.md', 'S1'], dir).status, 0);
  assert.ok(!(await fs.readFile(path.join(dir, 'task.md'), 'utf8')).includes('未选材料'));
  assert.equal(run(['prepare', 'book.json', 'task.md', '不存在'], dir).status, 2);
  const response = {
    schema: 1,
    question: '续借',
    proposals: [
      {
        claim: '同馆保留编号',
        followUp: '核对跨馆情形',
        citations: [{ sourceId: 'S1', line: 2, quote: '同馆沿用编号', role: 'supports' }],
      },
    ],
  };
  await fs.writeFile(path.join(dir, 'proposal.json'), JSON.stringify(response));
  assert.match(run(['preview', 'book.json', 'proposal.json'], dir).stdout, /原文.md L2–2/);
  assert.equal(run(['add', 'book.json', 'proposal.json', 'next.json'], dir).status, 0);
  assert.equal(run(['add', 'book.json', 'proposal.json', 'next.json'], dir).status, 2);
  const next = JSON.parse(await fs.readFile(path.join(dir, 'next.json'), 'utf8'));
  assert.equal(next.findings[0].status, 'open');
  assert.equal(next.findings.length, 1);
  const withRevision = structuredClone(next);
  withRevision.sources.push({id:'S3',name:'核对稿',text:'同馆沿用编号',revisionOf:'S1'});
  await fs.writeFile(path.join(dir,'revision.json'), JSON.stringify(withRevision));
  assert.equal(run(['revision-impact','revision.json','impact.md','S3'],dir).status, 0);
  const impact = await fs.readFile(path.join(dir,'impact.md'),'utf8');
  assert.match(impact,/L2–2/);
  assert.match(impact,/当前修订位置　L1–1/);
  assert.ok(!impact.includes('未选材料'));
  assert.equal(run(['revision-impact','revision.json','bad.md','S1'],dir).status, 2);
  assert.equal(run(['brief', 'next.json', 'brief.md'], dir).status, 0);
  assert.match(await fs.readFile(path.join(dir, 'brief.md'), 'utf8'), /待确认/);
  assert.match(run(['list', 'next.json', '--findings'], dir).stdout, /同馆保留编号/);
  assert.equal(run(['brief', 'next.json', 'selected.md', '--findings', next.findings[0].id], dir).status, 0);
  assert.equal(run(['brief', 'next.json', 'absent.md', '--findings', 'missing'], dir).status, 2);
  assert.equal(run(['brief', 'next.json', 'absent.md', '--findings'], dir).status, 2);
  assert.equal(run(['rules', 'next.json', 'rules.md'], dir).status, 2);
  assert.equal(run(['review-copy', 'next.json', 'review.json', next.findings[0].id], dir).status, 0);
  const copied = JSON.parse(await fs.readFile(path.join(dir, 'review.json'), 'utf8'));
  assert.deepEqual(copied.sources.map(item => item.id), ['S1']);
  assert.deepEqual(copied.findings.map(item => item.id), [next.findings[0].id]);
  assert.equal(run(['review-copy', 'next.json', 'review.json', next.findings[0].id], dir).status, 2);
  copied.findings[0].decision = '请复核跨馆退回的情况';
  await fs.writeFile(path.join(dir, 'feedback.json'), JSON.stringify(copied));
  assert.match(run(['review-feedback', 'next.json', 'feedback.json'], dir).stdout, /待确认/);
  assert.equal(run(['review-feedback', 'next.json', 'feedback.json', 'accepted.json', next.findings[0].id], dir).status, 0);
  const accepted = JSON.parse(await fs.readFile(path.join(dir, 'accepted.json'), 'utf8'));
  assert.equal(accepted.findings[0].decision, '请复核跨馆退回的情况');
  assert.equal(accepted.findings[0].history.at(-1).decision, next.findings[0].decision);
  assert.deepEqual(accepted.sources, next.sources);
  assert.equal(run(['add', 'next.json', 'proposal.json', 'next.json', '--replace'], dir).status, 0);
  assert.equal(
    JSON.parse(await fs.readFile(path.join(dir, 'next.json'), 'utf8')).findings.length,
    1
  );
});
