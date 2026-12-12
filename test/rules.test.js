'use strict';
const test = require('node:test'),
  assert = require('node:assert/strict');
const { validate, rulesMarkdown } = require('../notebook');
const source = { id: 's', name: '签收走查', text: '签收后归档。' };
const finding = {
  id: 'f',
  ruleId: 'BR_01',
  claim: '签收后归档 A|B',
  status: 'confirmed',
  decision: '负责人核对',
  citations: [{ source: 's', start: 0, end: 6, quote: source.text, role: 'supports' }],
};
const book = { schema: 1, title: '签收', sources: [source], findings: [finding] };
test('仅交接已确认且已编号规则，含引用和确认说明', () => {
  const report = rulesMarkdown({
    ...book,
    findings: [finding, { ...finding, id: 'f2', status: 'open', ruleId: '', claim: '未决说明' }],
  });
  assert.match(report, /BR_01/);
  assert.ok(report.includes('A\\|B'));
  assert.match(report, /签收走查 L1–1/);
  assert.ok(!report.includes('未决说明'));
});
test('未编号的已确认项需补齐，旧 JSON 仍能继续编辑', () => {
  const old = { ...book, findings: [{ ...finding, ruleId: undefined }] };
  assert.doesNotThrow(() => validate(old));
  assert.throws(() => rulesMarkdown(old), /编号/);
});
test('规则编号与其他判断冲突或格式不符会拒绝', () => {
  assert.throws(() => validate({ ...book, findings: [finding, { ...finding, id: 'f2' }] }), /重复/);
  assert.throws(() => validate({ ...book, findings: [{ ...finding, ruleId: 'A | B' }] }), /编号/);
});
