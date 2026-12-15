'use strict';
const test = require('node:test'),
  assert = require('node:assert/strict');
const { validate, brief, rulesMarkdown } = require('../notebook');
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

test('有反例和理由的不采纳判断可分享，且不进入已确认规则表', () => {
  const rejected = {...finding, id: 'f2', ruleId: 'BR_02', claim: '可在签收前归档',
    status: 'rejected', decision: '走查验证必须先签收'};
  const review = {...book, findings: [finding, rejected]};
  assert.throws(() => validate(review), /反例引文和评审说明/);
  rejected.citations = [{...rejected.citations[0], role: 'challenges'}];
  assert.throws(() => validate({...review, findings: [{...rejected, decision: ''}]}), /反例引文和评审说明/);
  const report = brief(review, ['f2']);
  assert.match(report, /不采纳 · 可在签收前归档/);
  assert.match(report, /走查验证必须先签收/);
  assert.match(report, /反例.*签收走查/);
  assert.match(rulesMarkdown(review), /BR_01/);
  assert.doesNotMatch(rulesMarkdown(review), /BR_02/);
});
