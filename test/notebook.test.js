'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { empty, validate, search, lines, brief } = require('../notebook');
function sample() {
  const b = empty();
  b.sources.push({ id: 'S', name: '访谈', text: '第一行\n📘 续借\n另有例外' });
  b.findings.push({
    id: 'F',
    claim: '保留记录',
    status: 'open',
    decision: '',
    citations: [{ source: 'S', start: 4, end: 9, quote: '📘 续借', role: 'supports' }],
  });
  return b;
}
test('重复出现的关键词分别定位，含代理对的引文可还原', () => {
  const b = validate(sample());
  b.sources[0].text += '\n续借';
  const hits = search(b.sources, '续借');
  assert.deepEqual(
    hits.map((h) => h.line),
    [2, 4]
  );
  for (const h of hits) assert.equal(b.sources[0].text.slice(h.start, h.end), h.text);
  assert.deepEqual(lines(b.sources[0], 4, 9), [2, 2]);
  assert.match(brief(b), /访谈（材料 1），第 2–2 行/);
});
test('原文不匹配、越界、丢失来源拒绝导入', () => {
  for (const change of [
    { end: 30 },
    { source: 'unknown' },
    { quote: '被替换' },
    { start: 2.5 },
    { role: 'unknown' },
  ]) {
    const b = sample();
    Object.assign(b.findings[0].citations[0], change);
    assert.throws(() => validate(b));
  }
});
test('已确认需要支持引文和说明，仍保留反例', () => {
  const b = sample(),
    f = b.findings[0];
  f.status = 'confirmed';
  assert.throws(() => validate(b), /确认说明/);
  f.decision = '已核对本馆续借';
  const c = { ...f.citations[0], role: 'challenges' };
  f.citations.push(c);
  assert.match(brief(b), /反例/);
  f.citations.shift();
  assert.throws(() => brief(b), /支持引文/);
});
test('重复编号与损坏结构会拒绝', () => {
  const b = sample();
  b.sources.push(b.sources[0]);
  assert.throws(() => validate(b), /重复/);
  for (const x of [
    null,
    {},
    { schema: 1, title: 'a', sources: {}, findings: [] },
    { ...empty(), findings: [null] },
  ])
    assert.throws(() => validate(x));
});
test('Markdown 中的原始 HTML 和链接以文本呈现', () => {
  const b = sample();
  b.findings[0].claim = '<b>[评审](x)</b>';
  const md = brief(b);
  assert.ok(!md.includes('<b>'));
  assert.ok(!md.includes('[评审](x)'));
});
