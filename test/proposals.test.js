'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { task, preview, readScope } = require('../proposals');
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
test('同题同引文但上下文已改、引用范围外材料或回复错批时拒绝', async () => {
  const scope = readScope(await task(book, ['A']));
  const fresh = { ...response(proposal), schema: 2, scope };
  assert.equal((await preview(book, fresh, scope)).length, 1);
  const revised = structuredClone(book);
  revised.sources[0].text += '\n这条规则已于下月取消';
  await assert.rejects(preview(revised, fresh), /快照已变化/);
  const wrongBatch = readScope(await task(book, ['B', 'A']));
  await assert.rejects(preview(book, fresh, wrongBatch), /另一份调研任务/);
  await assert.rejects(preview(book, response(proposal), scope), /旧版候选/);
  await assert.rejects(
    preview(book, {
      ...fresh,
      proposals: [
        { ...proposal, citations: [{ ...cite, sourceId: 'B', line: 1, quote: '其他材料内容' }] },
      ],
    }),
    /找不到引用/
  );
  assert.deepEqual(readScope(await task(book, ['A', 'B'])), wrongBatch);
  const unrelated = structuredClone(book);
  unrelated.sources[1].text = '新的内部材料';
  assert.equal((await preview(unrelated, fresh, scope)).length, 1);
});
test('导出仅含选定的原文，保留行号', async () => {
  const packet = await task(book, ['A']);
  assert.match(packet, /📘记录/);
  assert.ok(!packet.includes('其他材料内容'));
  await assert.rejects(() => task(book, []), /选择/);
});
test('多行引文逐字定位，候选永远待确认', async () => {
  const [f] = await preview(book, response({ ...proposal, status: 'confirmed' }));
  assert.equal(f.status, 'open');
  const c = f.citations[0];
  assert.equal(book.sources[0].text.slice(c.start, c.end), cite.quote);
});
test('同一行出现多次、错误行号、不实引文均拒绝，不部分导入', async () => {
  for (const patch of [
    { quote: '归还', line: 1 },
    { line: 3 },
    { quote: '新内容' },
    { sourceId: 'X' },
  ]) {
    await assert.rejects(
      () => preview(book, response(proposal, { ...proposal, citations: [{ ...cite, ...patch }] })),
      /第 2 条/
    );
  }
  assert.deepEqual(book.findings, []);
});
test('重复导入同一判断不重复建卡，题目不匹配时拒绝', async () => {
  const draft = await preview(book, response(proposal, proposal));
  assert.equal(draft.length, 1);
  assert.deepEqual(
    await preview({ ...book, findings: [{ ...draft[0], id: 'F' }] }, response(proposal)),
    []
  );
  await assert.rejects(() => preview(book, { ...response(proposal), question: '旧版' }), /题目/);
});
