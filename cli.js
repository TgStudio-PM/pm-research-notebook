#!/usr/bin/env node
'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const Notebook = require('./notebook');
const Proposals = require('./proposals');
const help = `需求调研笔记 · 本地命令行
  node cli.js init <调研题目> <新笔记.json> <材料.txt或.md> [...]
  node cli.js init-git <调研题目> <新笔记.json> <本地仓库> <提交或标签> <仓库内文档路径> [...]
  node cli.js revise-git <原笔记.json> <新笔记.json> <本地仓库> <提交或标签> <原材料编号> [...] [--new-path 新路径]
  node cli.js revision-impact <笔记.json> <影响报告.md> <修订材料编号>
  node cli.js list <笔记.json> [--findings]
  node cli.js prepare <笔记.json> <调研任务.md> <材料编号> [...]
  node cli.js preview <笔记.json> <候选.json> [--task 调研任务.md]
  node cli.js add <笔记.json> <候选.json> <新笔记.json> [--task 调研任务.md]
  node cli.js brief <笔记.json> <评审稿.md> [--findings 判断编号 ...]
  node cli.js review-copy <笔记.json> <评审副本.json> <判断编号> [...]
  node cli.js review-feedback <原笔记.json> <回传副本.json> [<输出.json> <判断编号> ...]
  node cli.js rules <笔记.json> <业务规则.md>

输出文件默认须为新路径。显式添加 --replace 可替换输出。
prepare 只使用列出的材料。add 纳入通过引文核验的候选，状态为待确认。
所有命令在本机处理文件。退出码为 0（完成）或 2（输入或输出错误）。`;
async function read(file) {
  try {
    const bytes = await fs.readFile(file);
    return new TextDecoder('utf-8', { fatal: true })
      .decode(bytes)
      .replace(/^\uFEFF/, '')
      .replace(/\r\n?/g, '\n');
  } catch (error) {
    throw Error(file + ' · ' + error.message);
  }
}
async function json(file) {
  try {
    return JSON.parse(await read(file));
  } catch (error) {
    throw Error('读取 JSON 失败 · ' + error.message);
  }
}
async function write(file, text, replace) {
  if (!replace) {
    let handle;
    try {
      handle = await fs.open(file, 'wx');
    } catch (error) {
      if (error.code === 'EEXIST') throw Error('输出已存在，请换用新文件名或指定 --replace');
      throw error;
    }
    try {
      await handle.writeFile(text, 'utf8');
    } catch (error) {
      await handle.close();
      await fs.unlink(file).catch(() => {});
      throw error;
    }
    await handle.close();
    return;
  }
  const temporary = path.join(
    path.dirname(path.resolve(file)),
    '.research-' + randomUUID() + '.tmp'
  );
  try {
    await fs.writeFile(temporary, text, { flag: 'wx' });
    await fs.rename(temporary, file);
  } finally {
    await fs.unlink(temporary).catch((error) => {
      if (error.code !== 'ENOENT') throw error;
    });
  }
}
function count(args, min, max = min) {
  if (args.length < min || args.length > max)
    throw Error('参数数量有误，运行 node cli.js --help 查看用法');
}
const stringify = (obj) => JSON.stringify(obj, null, 2) + '\n';
async function main(argv) {
  const [command, ...rest] = argv;
  if (!command || command === '--help' || command === '-h') {
    console.log(help);
    return;
  }
  const replace = rest.at(-1) === '--replace';
  const args = replace ? rest.slice(0, -1) : rest;
  let expected;
  if (['preview', 'add'].includes(command) && args.at(-2) === '--task') {
    expected = Proposals.readScope(await read(args.pop()));
    args.pop();
  }
  if (command === 'init') {
    count(args, 3, Infinity);
    const [title, dest, ...files] = args,
      book = Notebook.empty();
    book.title = title;
    for (const [i, file] of files.entries())
      book.sources.push({ id: 'S' + (i + 1), name: path.basename(file), text: await read(file) });
    await write(dest, stringify(Notebook.validate(book)), replace);
    console.log('已创建 ' + dest + '，含 ' + book.sources.length + ' 份材料。');
    return;
  }
  if (command === 'init-git') {
    count(args, 5, Infinity);
    const [title, dest, repo, ref, ...paths] = args;
    const book = Notebook.empty();
    book.title = title;
    book.sources = await require('./git-sources').readSources(repo, ref, paths);
    await write(dest, stringify(Notebook.validate(book)), replace);
    console.log('已从提交 ' + book.sources[0].origin.commit + ' 创建 ' + dest);
    return;
  }
  if (command === 'revise-git') {
    count(args, 5, Infinity);
    const [input, dest, repo, ref, ...ids] = args;
    let newPath;
    if (ids.at(-2) === '--new-path') {
      newPath = ids.pop();
      ids.pop();
    } else if (ids.includes('--new-path')) throw Error('请在原材料编号后填写 --new-path 和新路径');
    const result = await require('./git-sources').reviseSources(await json(input), repo, ref, ids, { newPath });
    await write(dest, stringify(result.book), replace);
    console.log('已核对提交 ' + result.commit + '，输出 ' + dest);
    for (const item of result.changes) {
      const detail = item.to ? ' → ' + item.to + '，影响 ' + item.affected + ' 条判断' : '';
      const location = item.previousPath ? item.previousPath + ' → ' + item.path : item.path;
      console.log(location + ' · ' + item.state + ' · ' + item.from + detail);
    }
    return;
  }
  if (!['list', 'prepare', 'preview', 'add', 'brief', 'review-copy', 'review-feedback', 'rules', 'revision-impact'].includes(command))
    throw Error('未知命令 ' + command);
  const limits = {
    list: [1, 2],
    prepare: [3, Infinity],
    preview: [2, 2],
    add: [3, 3],
    brief: [2, Infinity],
    'review-copy': [3, Infinity],
    'review-feedback': [2, Infinity],
    rules: [2, 2],
    'revision-impact': [3, 3],
  };
  count(args, ...limits[command]);
  const book = Notebook.validate(await json(args[0]));
  if (command === 'list') {
    console.log(book.title + ' · ' + book.findings.length + ' 条判断');
    if (args.length === 2) {
      if (args[1] !== '--findings') throw Error('查看判断编号请使用 --findings');
      for (const f of book.findings) console.log(f.id + '\t' + f.claim);
      return;
    }
    for (const s of book.sources)
      console.log(
        s.id +
          '\t' +
          s.name +
          '\t' +
          s.text.split('\n').length +
          ' 行' +
          (s.origin ? '\t' + Notebook.originLabel(s) : '')
      );
    return;
  }
  if (command === 'prepare') {
    const ids = args.slice(2);
    if (ids.some((id) => !book.sources.some((s) => s.id === id)))
      throw Error('选择了不存在的材料编号，请先用 list 核对');
    await write(args[1], await Proposals.task(book, ids), replace);
    console.log('已写入任务 ' + args[1]);
    return;
  }
  if (command === 'review-copy') {
    const copy = Notebook.reviewCopy(book, args.slice(2));
    await write(args[1], stringify(copy), replace);
    console.log('已写入 ' + args[1] + '，含 ' + copy.findings.length + ' 条判断及 ' + copy.sources.length + ' 份所引材料。');
    return;
  }
  if (command === 'review-feedback') {
    const returned = await json(args[1]);
    if (args.length === 2) {
      for (const row of Notebook.reviewFeedback(book, returned))
        console.log(row.id + '\t' + row.claim + '\t' + row.detail);
      return;
    }
    const ids = args.slice(3);
    const next = Notebook.applyReviewFeedback(structuredClone(book), returned, ids);
    for (const id of ids) Notebook.keepHistory(
      book.findings.find(f => f.id === id), next.findings.find(f => f.id === id), '合入评审反馈'
    );
    await write(args[2], stringify(next), replace);
    console.log('已合入 ' + ids.length + ' 条评审反馈，写入 ' + args[2]);
    return;
  }
  if (command === 'revision-impact') {
    await write(args[1], Notebook.revisionImpactMarkdown(book, args[2]), replace);
    console.log('已写入 ' + args[1]);
    return;
  }
  if (command === 'brief' || command === 'rules') {
    if (args.length > 2 && args[2] !== '--findings') throw Error('选择判断请使用 --findings 和判断编号');
    const findingIds = args.length > 2 ? args.slice(3) : undefined;
    const text = command === 'brief' ? Notebook.brief(book, findingIds) : Notebook.rulesMarkdown(book);
    await write(args[1], text, replace);
    console.log('已写入 ' + args[1]);
    return;
  }
  const response = await json(args[1]);
  const candidates = await Proposals.preview(book, response, expected);
  console.log(
    response.schema === 1
      ? '旧版候选，仅核对题目与逐字引文。'
      : expected
        ? '已匹配所选调研任务与材料快照。'
        : '已核对候选声明的材料快照。'
  );
  if (command === 'preview') {
    console.log('可纳入 ' + candidates.length + ' 条新增候选。');
    for (const [index, f] of candidates.entries()) {
      console.log('\n' + (index + 1) + '. ' + f.claim);
      for (const c of f.citations) {
        const s = book.sources.find((s) => s.id === c.source),
          lines = Notebook.lines(s, c.start, c.end);
        console.log(
          '  ' + Notebook.labels[c.role] + ' · ' + s.name + ' L' + lines.join('–') + '　' + c.quote
        );
      }
      if (f.decision) console.log('  追问　' + f.decision);
    }
    return;
  }
  book.findings.push(...candidates.map((f) => ({ ...f, id: randomUUID() })));
  await write(args[2], stringify(Notebook.validate(book)), replace);
  console.log('已写入 ' + args[2] + '，新增 ' + candidates.length + ' 条待确认判断。');
}
if (require.main === module)
  main(process.argv.slice(2)).catch((error) => {
    console.error(error.message);
    process.exitCode = 2;
  });
module.exports = { main };
