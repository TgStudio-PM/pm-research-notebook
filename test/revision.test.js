'use strict';
const test = require('node:test'),
  assert = require('node:assert/strict');
const { validate, reviewRevision, revisionImpactMarkdown, moveReferences, keepHistory, reviewCopy, reviewFeedback, applyReviewFeedback } = require('../notebook');
function book(text = '补充说明\n同馆保留原编号') {
  const sources = [
    { id: 's1', name: '访谈初稿', text: '同馆保留原编号' },
    { id: 's2', name: '访谈核对稿', text, revisionOf: 's1' },
  ];
  return {
    schema: 1,
    title: '续借',
    sources,
    findings: [
      {
        id: 'f1',
        ruleId: 'BR-01',
        claim: '同馆续借保留编号',
        status: 'confirmed',
        decision: '当班负责人确认',
        citations: [
          {
            source: 's1',
            start: 0,
            end: sources[0].text.length,
            quote: sources[0].text,
            role: 'supports',
          },
        ],
      },
    ],
  };
}
test('原文移位后可以人工换版，旧判断与原引用保存在历史中', () => {
  const b = book(),
    old = structuredClone(b.findings[0]);
  assert.equal(reviewRevision(b, 's1', 's2')[0].refs[0].start, 5);
  moveReferences(b, 'f1', 's1', 's2');
  keepHistory(old, b.findings[0], '换用新版材料', '2026-12-12T00:00:00Z');
  validate(b);
  const f = b.findings[0];
  assert.equal(f.status, 'open');
  assert.equal(f.decision, '');
  assert.equal(f.citations[0].source, 's2');
  assert.equal(f.history[0].citations[0].source, 's1');
  assert.equal(f.history[0].status, 'confirmed');
});
test('新文缺失或重复时不替选位置，原判断仍保持原版', () => {
  for (const [text, state] of [
    ['改为新编号', '原文已变化'],
    ['同馆保留原编号，同馆保留原编号', '原文重复'],
  ]) {
    const b = book(text);
    assert.equal(reviewRevision(b, 's1', 's2')[0].refs[0].state, state);
    assert.throws(() => moveReferences(b, 'f1', 's1', 's2'), /人工重选/);
    assert.equal(b.findings[0].status, 'confirmed');
  }
});
test('无变化的重复保存不追加历史，历史引文同样受原文校验', () => {
  const b = book(),
    f = b.findings[0];
  keepHistory(f, structuredClone(f), '重复保存');
  assert.equal(f.history, undefined);
  f.history = [{ ...structuredClone(f), at: '2026-12-12T00:00:00Z', reason: '测试' }];
  f.history[0].citations[0].quote = '不存在';
  assert.throws(() => validate(b), /位置不一致/);
});
test('修订关系不能回指自身或指向缺失版本', () => {
  const b = book();
  b.sources[0].revisionOf = 's2';
  assert.throws(() => validate(b), /成环/);
  b.sources[0].revisionOf = 'unknown';
  assert.throws(() => validate(b), /上一版/);
});

test('最新修订能发现还留在更早版本的引文，并区分同源的其他修订分支', () => {
  const b = book('中间版本没有保留原句');
  b.sources.push(
    {id: 's3', name: '第三版', text: '新记录\n同馆保留原编号', revisionOf: 's2'},
    {id: 'other', name: '另一支修订', text: b.sources[0].text, revisionOf: 's1'},
  );
  b.findings[0].citations.push({...b.findings[0].citations[0], source: 'other', role: 'context'});
  b.findings[0].citations.push({...b.findings[0].citations[0], source: 's3', start: 4, end: b.sources[2].text.length});
  const old = structuredClone(b.findings[0]);
  const [impact] = reviewRevision(b, 's2', 's3');
  assert.equal(impact.id, 'f1');
  assert.deepEqual(impact.refs.map(r => [r.source, r.state, r.start]), [['s1', '唯一匹配', 4]]);
  moveReferences(b, 'f1', 's2', 's3');
  keepHistory(old, b.findings[0], '以第三版重审');
  assert.deepEqual(b.findings[0].citations.map(c => c.source), ['s3', 'other']);
  assert.equal(b.findings[0].history[0].citations[0].source, 's1');
  assert.equal(b.findings[0].status, 'open');
  validate(b);
});

test('可编辑评审副本保留引用与历史，不纳入其他判断或未引用材料', () => {
  const b = book();
  const previous = structuredClone(b.findings[0]);
  moveReferences(b, 'f1', 's1', 's2');
  keepHistory(previous, b.findings[0], '切换材料版本');
  b.sources.push({id:'unrelated', name:'另一份材料', text:'未选材料'});
  b.findings.push({id:'f2', claim:'另一个判断', status:'open', decision:'', citations:[]});
  b.findings[0].extra = '备忘扩展';
  b.sources[1].extra = '无关数据';
  const copy = reviewCopy(b, ['f1']);
  assert.equal(copy.findings.length, 1);
  assert.deepEqual(copy.sources.map(s => s.id), ['s1', 's2']);
  assert.equal(copy.sources[1].revisionOf, 's1');
  assert.equal(copy.findings[0].history[0].decision, previous.decision);
  assert.equal(copy.findings[0].history[0].citations[0].source, 's1');
  assert.ok(!JSON.stringify(copy).includes('无关数据'));
  assert.ok(!JSON.stringify(copy).includes('备忘扩展'));
  assert.throws(() => reviewCopy(b, ['f1', 'f1']), /重复/);
  b.findings[0].history = [];
  const currentOnly = reviewCopy(b, ['f1']);
  assert.deepEqual(currentOnly.sources.map(s => s.id), ['s2']);
  assert.equal(currentOnly.sources[0].revisionOf, undefined);
  assert.equal(b.sources[1].revisionOf, 's1');
  validate(currentOnly);
});

test('回传只合入未冲突且明确选择的判断，并保留主笔记的其他工作', () => {
  const original = book();
  original.findings.push({id:'f2', claim:'另一条待确认事项', status:'open', decision:'', citations:[]});
  const returned = reviewCopy(original, ['f1', 'f2']);
  returned.findings[0].decision = '第二位评审人核对通过';
  returned.findings[1].decision = '副本里的意见';
  original.findings[1].decision = '主笔记另有结论';
  assert.deepEqual(reviewFeedback(original, returned).map(row => row.state), ['ready', 'conflict']);
  assert.throws(() => applyReviewFeedback(original, returned, ['f1', 'f2']), /重新预览/);
  assert.equal(original.findings[0].decision, '当班负责人确认');
  const accepted = applyReviewFeedback(structuredClone(original), returned, ['f1']);
  assert.equal(accepted.findings[0].decision, '第二位评审人核对通过');
  assert.equal(accepted.findings[1].decision, '主笔记另有结论');
  assert.equal(reviewFeedback(accepted, returned)[0].state, 'unchanged');
});

test('回传引用了新材料和不同的原文时提示核对', () => {
  const original = book();
  const feedback = reviewCopy(original, ['f1']);
  feedback.sources[0].text += '另一段补充';
  feedback.findings[0].decision = '需要复核';
  assert.match(reviewFeedback(original, feedback)[0].detail, /缺失或内容不同/);
  delete feedback.reviewHandoff;
  assert.throws(() => reviewFeedback(original, feedback), /评审基线/);
});

test('修订影响报告列出早期来源和唯一新位置，避免把无关材料写入', () => {
  const b = book('中间版本没有保留原句');
  b.sources[0].origin = {kind:'git',path:'docs/before.md',commit:'a'.repeat(40)};
  b.sources.push(
    {id:'s3',name:'第三版',text:'新版说明\n同馆保留原编号',revisionOf:'s2'},
    {id:'other',name:'无关材料',text:'不在发送范围内'},
  );
  const before = structuredClone(b);
  const report = revisionImpactMarkdown(b,'s3');
  assert.match(report,/docs\/before\\\.md @ a{40}/);
  assert.match(report,/访谈核对稿/);
  assert.match(report,/当前修订位置　L2–2/);
  assert.match(report,/> 同馆保留原编号/);
  assert.ok(!report.includes('不在发送范围内'));
  assert.deepEqual(b,before);
  b.sources[2].text += '。同馆保留原编号';
  const ambiguous = revisionImpactMarkdown(b,'s3');
  assert.match(ambiguous,/原文重复/);
  assert.ok(!ambiguous.includes('当前修订位置'));
  assert.throws(() => revisionImpactMarkdown(b,'s1'), /带有前一版/);
});
