'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium, firefox } = require('playwright-core');
const root = path.resolve(__dirname, '..');
async function download(page, selector) {
  const ready = page.waitForEvent('download');
  await page.locator(selector).click();
  return fs.readFile(await (await ready).path(), 'utf8');
}
async function run(engine) {
  if (!['chromium', 'firefox'].includes(engine)) throw Error('请选择 chromium 或 firefox');
  const browser = await (engine === 'firefox' ? firefox : chromium).launch();
  try {
    const page = await browser.newPage({ offline: true, viewport: { width: 1100, height: 800 } });
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('dialog', (dialog) => dialog.accept());
    const entry = process.argv[3] ? path.resolve(process.argv[3]) : path.join(root, 'index.html');
    await page.goto(pathToFileURL(entry).href);
    await page.locator('#textFile').setInputFiles({
      name: 'broken.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from([0x61, 0xff]),
    });
    await page.getByText(/无法按 UTF-8 读取/).waitFor();
    assert.equal(await page.locator('#body').inputValue(), '');
    await page.locator('#textFile').setInputFiles({
      name: 'valid.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from('\uFEFF原文中已有的符号：\uFFFD', 'utf8'),
    });
    await page.waitForFunction(() => document.getElementById('body').value === '原文中已有的符号：\uFFFD');
    await page.locator('#sample').click();
    await page.locator('#assistantPanel > summary').click();
    await page.locator('#taskSources input').last().check();
    const packet = await download(page, '#taskDownload');
    assert.match(packet, /任务清单/);
    assert.ok(!packet.includes('我打开借阅详情时'));
    const original = {
      name: 'research-task.md',
      mimeType: 'text/markdown',
      buffer: Buffer.from(packet),
    };
    await page.locator('#originalTask').setInputFiles(original);
    await page
      .locator('#proposalFile')
      .setInputFiles(path.join(root, 'examples', 'candidate-findings.json'));
    await page.locator('#proposalPreview input').check();
    await page.locator('#acceptProposals').click();
    assert.equal(await page.locator('#disposition').inputValue(), 'open');
    await page.getByRole('button', { name: '定位原文' }).first().click();
    assert.equal(
      await page
        .locator('#reader')
        .evaluate((el) => el.value.slice(el.selectionStart, el.selectionEnd)),
      '遇到跨馆归还时，柜台会建立一条独立的转交流水。'
    );
    const saved = JSON.parse(await download(page, '#backup'));
    assert.equal(saved.findings.length, 2);
    const filterPage = await browser.newPage({offline:true, viewport:{width:390,height:844}});
    try {
      filterPage.on('dialog', dialog => dialog.accept());
      await filterPage.goto(pathToFileURL(entry).href);
      const quote = '按同一个编号继续处理续借。';
      const queue = {schema:1,title:'核对待确认规则',sources:[{id:'S',name:'研判材料',text:quote}],findings:[
        {id:'Q1',ruleId:'BR-801',claim:'续借沿用编号',status:'confirmed',decision:'已经核对原文',
          citations:[{source:'S',start:0,end:quote.length,quote,role:'supports'}]},
        {id:'Q2',ruleId:'BR-802',claim:'跨馆退回待查',status:'open',decision:'等待柜台答复',citations:[]},
      ]};
      const restoreQueue = (book) => filterPage.locator('#upload').setInputFiles({
        name:'review-queue.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(book)),
      });
      await restoreQueue(queue);
      await filterPage.locator('#editClaim').waitFor();
      await filterPage.locator('#decision').fill('尚未保存的补充意见');
      await filterPage.getByLabel('查找判断').fill('BR-802');
      await filterPage.getByLabel('筛选判断状态').selectOption('open');
      await filterPage.locator('#findingMatches').getByText(/找到 1 条判断/).waitFor();
      assert.equal(await filterPage.locator('#finding').inputValue(), 'Q1');
      assert.equal(await filterPage.locator('#finding option').count(), 2);
      await filterPage.locator('#finding').selectOption('Q2');
      assert.equal(await filterPage.locator('#finding').inputValue(), 'Q1');
      assert.equal(await filterPage.locator('#decision').inputValue(), '尚未保存的补充意见');
      await filterPage.getByRole('button', {name:'保存判断',exact:true}).click();
      await filterPage.locator('#finding').selectOption('Q2');
      assert.equal(await filterPage.locator('#editClaim').inputValue(), '跨馆退回待查');
      assert.equal(await filterPage.locator('#finding option').count(), 1);
      assert.ok(await filterPage.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await restoreQueue({...queue,title:'另一份核对笔记'});
      await filterPage.waitForFunction(() => document.querySelector('#title').value === '另一份核对笔记');
      assert.equal(await filterPage.getByLabel('查找判断').inputValue(), '');
      assert.equal(await filterPage.getByLabel('筛选判断状态').inputValue(), '');
    } finally {
      await filterPage.close();
    }
    const sendPanel = page.locator('#reviewBundlePanel');
    await sendPanel.locator('summary').click();
    const sendOptions = sendPanel.locator('input');
    assert.equal(await sendOptions.count(), 2);
    assert.ok(await page.locator('#copyReviewBundle').isDisabled());
    await sendOptions.first().check();
    await sendOptions.last().check();
    const shipment = JSON.parse(await download(page, '#copyReviewBundle'));
    assert.deepEqual(shipment.findings.map(f => f.id), saved.findings.map(f => f.id));
    assert.deepEqual(shipment.reviewHandoff.baseline.map(f => f.id), saved.findings.map(f => f.id));
    const batchRecipient = await browser.newPage({ offline: true });
    await batchRecipient.goto(pathToFileURL(entry).href);
    await batchRecipient.locator('#upload').setInputFiles({
      name: 'batch-review.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(shipment)),
    });
    await batchRecipient.getByRole('status').getByText(/笔记已导入/).waitFor();
    assert.equal(await batchRecipient.locator('#finding option').count(), 2);
    await batchRecipient.close();
    const active = await page.locator('#finding').inputValue();
    const oneFinding = await download(page, '#exportFinding');
    assert.match(oneFinding, /选定判断 1 条/);
    assert.ok(oneFinding.includes(saved.findings.find(f => f.id === active).claim));
    assert.ok(!oneFinding.includes(saved.findings.find(f => f.id !== active).claim));
    const editable = JSON.parse(await download(page, '#copyFinding'));
    assert.deepEqual(editable.findings.map(f => f.id), [active]);
    const referenced = new Set(editable.findings[0].citations.map(c => c.source));
    assert.deepEqual(editable.sources.map(s => s.id), saved.sources.filter(s => referenced.has(s.id)).map(s => s.id));
    const reviewer = await browser.newPage({offline:true});
    await reviewer.goto(pathToFileURL(entry).href);
    await reviewer.locator('#upload').setInputFiles({
      name:'review-copy.json', mimeType:'application/json', buffer:Buffer.from(JSON.stringify(editable)),
    });
    await reviewer.locator('#finding').selectOption(active);
    const sourceUsed = editable.sources.find(s => s.id === editable.findings[0].citations[0].source);
    const additional = sourceUsed.text;
    assert.ok(!editable.findings[0].citations.some(c => c.quote === additional));
    await reviewer.locator('#source').selectOption(sourceUsed.id);
    await reviewer.locator('#reader').evaluate((reader, quote) => {
      const start = reader.value.indexOf(quote);
      reader.focus();
      reader.setSelectionRange(start, start + quote.length);
    }, additional);
    await reviewer.locator('#role').selectOption('context');
    await reviewer.locator('#cite').click();
    await reviewer.locator('#editClaim').fill('跨馆归还须单独建立转交流水。');
    await reviewer.locator('#decision').fill('对方已核对转交流水。');
    await reviewer.getByRole('button', {name:'保存判断'}).click();
    const returned = await download(reviewer, '#backup');
    assert.ok(JSON.parse(returned).findings[0].citations.some(c => c.quote === additional && c.role === 'context'),
      '回传稿的引文应含新选取的背景原文，实际为 ' + JSON.stringify(JSON.parse(returned).findings[0].citations));
    await reviewer.close();
    await page.getByText('接收同事的评审反馈', {exact:true}).click();
    const pickFeedback = () => page.locator('#feedbackFile').setInputFiles({
      name:'feedback.json', mimeType:'application/json', buffer:Buffer.from(returned),
    });
    await pickFeedback();
    await page.getByText('核对修改内容', {exact:true}).click();
    const comparison = page.locator('#feedbackPreview details');
    const originalFinding = saved.findings.find(f => f.id === active);
    await comparison.getByText(originalFinding.claim, {exact:true}).waitFor();
    await comparison.getByText('跨馆归还须单独建立转交流水。', {exact:true}).waitFor();
    await comparison.getByText('对方已核对转交流水。', {exact:true}).waitFor();
    const displayed = await comparison.locator('blockquote').allTextContents();
    assert.ok(displayed.includes(additional), '回传对照应展示逐字引文，实际为 ' + JSON.stringify(displayed));
    assert.ok(await comparison.locator('blockquote').filter({hasText:additional}).first().isVisible());
    assert.match(await comparison.innerText(), /背景 · .* · L\d+/);
    assert.equal(await comparison.getByRole('heading', {name:'评审状态'}).count(), 0);
    await page.setViewportSize({width:390,height:800});
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.setViewportSize({width:1100,height:800});
    await page.locator('#feedbackPreview input').check();
    await page.getByRole('button', {name:'合入勾选的评审反馈'}).click();
    assert.equal(await page.locator('#decision').inputValue(), '对方已核对转交流水。');
    assert.equal(await page.locator('#finding option').count(), 2);
    const afterFeedback = JSON.parse(await download(page, '#backup'));
    assert.equal(afterFeedback.findings.find(f => f.id === active).history.at(-1).decision,
      saved.findings.find(f => f.id === active).decision);
    await page.locator('#decision').fill('主笔记又完成一轮走查。');
    await page.getByRole('button', {name:'保存判断'}).click();
    await pickFeedback();
    await page.locator('#feedbackPreview').getByText(/原判断在发出副本后已有变更/).waitFor();
    await page.getByText('核对冲突内容', {exact:true}).click();
    const conflictDetails = page.locator('#feedbackPreview details');
    await conflictDetails.getByText('主笔记又完成一轮走查。', {exact:true}).waitFor();
    await conflictDetails.getByText('对方已核对转交流水。', {exact:true}).waitFor();
    assert.ok(await page.locator('#applyFeedback').isHidden());
    const revisedPacket = JSON.parse(returned);
    revisedPacket.sources[0].name = '同事保留的独立走查快照';
    await page.locator('#feedbackFile').setInputFiles({
      name:'feedback-other-material.json', mimeType:'application/json',
      buffer:Buffer.from(JSON.stringify(revisedPacket)),
    });
    await page.locator('#feedbackPreview').getByText(/回评使用了主笔记中缺失或内容不同的材料/).waitFor();
    await page.getByText('核对冲突内容', {exact:true}).click();
    await conflictDetails.getByText(/同事保留的独立走查快照.*材料快照需核对/).first().waitFor();
    assert.ok(await page.locator('#applyFeedback').isHidden());
    assert.equal(await page.locator('#decision').inputValue(), '主笔记又完成一轮走查。');
    const lines = Array.from({length: 121}, (_, i) => '跨页样本 ' + (i + 1));
    saved.sources.push({id: 'long-record', name: '班次访谈', text: lines.join('\n')});
    await page.locator('#upload').setInputFiles({
      name: 'reviewed.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(saved)),
    });
    await page.waitForFunction(() =>
      document.getElementById('status').textContent.includes('已导入')
    );
    assert.equal(await page.locator('#finding option').count(), 2);
    assert.equal(await sendPanel.locator('input:checked').count(), 0);
    assert.ok(await page.locator('#copyReviewBundle').isDisabled());
    await page.locator('#query').fill('跨页样本');
    assert.equal(await page.locator('#hits button').count(), 60);
    await page.getByRole('button', {name: '下一页匹配'}).click();
    await page.getByRole('button', {name: '下一页匹配'}).click();
    assert.ok(await page.getByRole('button', {name: '下一页匹配'}).isDisabled());
    await page.getByRole('button', {name: '班次访谈 · L121 · 跨页样本 121'}).click();
    assert.equal(await page.locator('#reader').evaluate(el => el.value.slice(el.selectionStart, el.selectionEnd)), lines.at(-1));
    await page.getByRole('button', {name: '上一页匹配'}).click();
    assert.match(await page.locator('#hitRange').innerText(), /61–120/);
    await page.locator('#query').fill('跨页样本 1');
    assert.equal(await page.locator('#hits button').first().innerText(), '班次访谈 · L1 · 跨页样本 1');
    await page.locator('#query').fill('不匹配字符');
    assert.equal(await page.locator('#hitRange').innerText(), '无匹配行。');
    // Different notebooks can use the same local material IDs.
    if (await page.locator('#assistantPanel').getAttribute('open') === null)
      await page.locator('#assistantPanel > summary').click();
    const chosen = page.locator('#taskSources input').first();
    await chosen.check();
    await page.locator('#originalTask').setInputFiles(original);
    const other = {
      schema: 1, title: '另一份调研', findings: [],
      sources: [
        {id: await chosen.inputValue(), name: '评审.md', text: '仅供本课题选择',
          origin:{kind:'git', path:'评审.md', commit:'a'.repeat(40)}},
        {id: 'revised', revisionOf: await chosen.inputValue(), name:'评审.md', text:'改版后的不同内容',
          origin:{kind:'git', path:'评审.md', commit:'b'.repeat(40)}},
      ],
    };
    await page.locator('#upload').setInputFiles({ name: 'another.json', mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(other)) });
    await page.waitForFunction(() => document.querySelector('#title').value === '另一份调研');
    assert.equal(await page.locator('#taskSources input:checked').count(), 0);
    assert.equal(await page.locator('#originalTask').evaluate(el => el.files.length), 0);
    assert.ok(await page.locator('#clearTask').isHidden());
    assert.deepEqual(await page.locator('#source option').allTextContents(),
      ['评审.md @ aaaaaaaaaa', '评审.md @ bbbbbbbbbb']);
    await page.getByLabel('评审.md @ aaaaaaaaaa', {exact:true}).check();
    const freshTask = await download(page, '#taskDownload');
    assert.match(freshTask, /仅供本课题选择/);
    assert.ok(!freshTask.includes('跨页样本'));
    const originalSource = other.sources[0];
    other.sources.push({
      id: 'third', name: '评审.md', revisionOf: 'revised',
      text: '第三版重新收录：' + originalSource.text,
      origin: {kind: 'git', path: '评审.md', commit: 'c'.repeat(40)},
    });
    other.findings.push({
      id: 'F-old', ruleId: 'BR-15', status: 'confirmed', claim: '仍依赖第一版的判断',
      decision: '调研负责人曾核对第一版', citations: [{
        source: originalSource.id, start: 0, end: originalSource.text.length,
        quote: originalSource.text, role: 'supports',
      }],
    });
    await page.locator('#upload').setInputFiles({
      name: 'three-revisions.json', mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(other)),
    });
    await page.waitForFunction(() => document.querySelector('#source').options.length === 3);
    await page.locator('#source').selectOption('third');
    const summary = page.locator('#revisionTitle');
    if ((await page.locator('#revisionPanel').getAttribute('open')) === null) await summary.click();
    assert.match(await summary.innerText(), /1 条判断引用前序版本/);
    assert.match(await page.locator('#revisionImpact').innerText(), /评审.md @ aaaaaaaaaa · L1–1 · 唯一匹配/);
    const impactReport = await download(page, '#exportRevisionImpact');
    assert.match(impactReport, /仍依赖第一版的判断/);
    assert.match(impactReport, /a{40}/);
    assert.match(impactReport, /c{40}/);
    assert.match(impactReport, /当前修订位置　L1–1/);
    await page.getByRole('button', {name: '换用新版引文，重新确认'}).click();
    const afterRevision = JSON.parse(await download(page, '#backup')).findings[0];
    assert.equal(afterRevision.status, 'open');
    assert.equal(afterRevision.citations[0].source, 'third');
    assert.equal(afterRevision.history[0].citations[0].source, originalSource.id);
    assert.equal(afterRevision.history[0].decision, '调研负责人曾核对第一版');
    await page.locator('#disposition').selectOption('rejected');
    await page.locator('#decision').fill('保留走查发现的例外');
    await page.getByRole('button', {name:'保存判断'}).click();
    await page.getByRole('status').getByText(/需要反例引文和评审说明/).waitFor();
    await page.locator('#disposition').selectOption('open');
    await page.locator('#decision').fill('');
    await page.locator('#source').selectOption('revised');
    await page.locator('#reader').evaluate(el => el.setSelectionRange(0, el.value.length));
    await page.locator('#role').selectOption('challenges');
    await page.locator('#cite').click();
    await page.locator('#disposition').selectOption('rejected');
    await page.locator('#decision').fill('保留走查发现的例外');
    await page.getByRole('button', {name:'保存判断'}).click();
    const rejected = await download(page, '#exportFinding');
    assert.match(rejected, /不采纳 · 仍依赖第一版的判断/);
    assert.match(rejected, /保留走查发现的例外/);
    await page.locator('#citations article').last().getByRole('button', {name:'移除此引用'}).click();
    assert.equal(await page.locator('#disposition').inputValue(), 'open');
    const reconsider = JSON.parse(await download(page, '#backup')).findings[0];
    assert.equal(reconsider.decision, '');
    assert.equal(reconsider.history.at(-1).status, 'rejected');
    assert.equal(reconsider.history.at(-1).decision, '保留走查发现的例外');
    assert.equal(reconsider.history.at(-1).citations.at(-1).role, 'challenges');
    await page.locator('#decision').fill('需要下一班确认原始记录');
    await page.getByRole('button', {name:'保存判断'}).click();
    await page.locator('#reader').evaluate(el => el.setSelectionRange(0, el.value.length));
    await page.locator('#cite').click();
    const reopened = JSON.parse(await download(page, '#backup')).findings[0];
    assert.equal(reopened.status, 'open');
    assert.equal(reopened.decision, '需要下一班确认原始记录');
    for (const width of [320, 390]) {
      await page.setViewportSize({ width, height: 844 });
      const overflow = await page.evaluate(() => [...document.querySelectorAll('body *')]
        .filter(element => element.getBoundingClientRect().right > innerWidth + 1)
        .map(element => [element.id || element.tagName, element.getBoundingClientRect().right]));
      assert.deepEqual(overflow, [], '窄屏内容须留在可见区域内');
    }
    assert.deepEqual(errors, []);
    console.log(engine, browser.version(), 'offline workflow passed');
  } finally {
    await browser.close();
  }
}
run(process.argv[2] || 'chromium').catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
