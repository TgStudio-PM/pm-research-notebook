'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { task, preview } = require('../proposals');
const book = {
  schema: 1,
  title: '调研',
  sources: [
    { id: 'A', name: '访谈', text: '归还归还\n📘记录\n旧记录' },
    { id: 'B', name: '内部', text: '其他材料内容' },
  ],
  findings: [],
};
const cite = { sourceId: 'A', line: 2, quote: '记录\n旧记录', role: 'supports' };
const proposal = { claim: '保留原记录', followUp: '请经办人确认', citations: [cite] };
function response(...items) {
  return { schema: 1, question: '调研', proposals: items };
}
test('导出仅含选定的原文，保留行号', () => {
  const packet = task(book, ['A']);
  assert.match(packet, /📘记录/);
  assert.ok(!packet.includes('其他材料内容'));
  assert.throws(() => task(book, []), /选择/);
});
test('多行引文逐字定位，候选永远待确认', () => {
  const [f] = preview(book, response({ ...proposal, status: 'confirmed' }));
  assert.equal(f.status, 'open');
  const c = f.citations[0];
  assert.equal(book.sources[0].text.slice(c.start, c.end), cite.quote);
});
test('同一行出现多次、错误行号、不实引文均拒绝，不部分导入', () => {
  for (const patch of [
    { quote: '归还', line: 1 },
    { line: 3 },
    { quote: '新内容' },
    { sourceId: 'X' },
  ]) {
    assert.throws(
      () => preview(book, response(proposal, { ...proposal, citations: [{ ...cite, ...patch }] })),
      /第 2 条/
    );
  }
  assert.deepEqual(book.findings, []);
});
test('重复导入同一判断不重复建卡，题目不匹配时拒绝', () => {
  const draft = preview(book, response(proposal, proposal));
  assert.equal(draft.length, 1);
  assert.deepEqual(
    preview({ ...book, findings: [{ ...draft[0], id: 'F' }] }, response(proposal)),
    []
  );
  assert.throws(() => preview(book, { ...response(proposal), question: '旧版' }), /题目/);
});
