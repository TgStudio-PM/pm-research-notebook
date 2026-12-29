'use strict';
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { repoPath, validate, reviewRevision } = require('./notebook');
const execute = promisify(execFile);
async function readSources(repo, ref, paths) {
  if (!ref || ref.startsWith('-') || /[\u0000-\u001f]/.test(ref)) throw Error('提交或标签无效');
  if (!paths.length || new Set(paths).size !== paths.length)
    throw Error('请选择至少一个不重复的仓库内文件');
  paths.forEach(repoPath);
  const read = async (args) => {
    const { stdout } = await execute('git', ['-C', repo, ...args], {
      encoding: 'buffer',
      maxBuffer: 32 * 1024 * 1024,
      windowsHide: true,
    });
    return new TextDecoder('utf-8', { fatal: true }).decode(stdout);
  };
  let commit;
  try {
    commit = (await read(['rev-parse', '--verify', '--end-of-options', ref + '^{commit}'])).trim();
  } catch {
    throw Error('无法在指定本地仓库解析提交或标签 ' + ref);
  }
  const sources = [];
  for (const file of paths) {
    const tree = await read(['--literal-pathspecs', 'ls-tree', '-z', commit, '--', file]);
    const entry = /^100(?:644|755) blob ([0-9a-f]+)\t/.exec(tree);
    if (!entry) throw Error(commit.slice(0, 12) + ' 中找不到普通文件 ' + file);
    let text;
    try {
      text = (await read(['cat-file', 'blob', entry[1]])).replace(/\r\n?/g, '\n');
    } catch (error) {
      throw Error(file + ' · ' + error.message);
    }
    if (text.includes('\0')) throw Error(file + ' 含二进制数据，请选择 UTF-8 文本');
    sources.push({
      id: 'S' + (sources.length + 1),
      name: file,
      text,
      origin: { kind: 'git', commit, path: file },
    });
  }
  return sources;
}
async function reviseSources(book, repo, ref, ids, { newPath } = {}) {
  validate(book);
  if (!ids.length || new Set(ids).size !== ids.length) throw Error('请提供不重复的原材料编号');
  if (newPath !== undefined && ids.length !== 1)
    throw Error('指定新路径时请选择一份原材料');
  const originals = ids.map(id => {
    const source = book.sources.find(s => s.id === id);
    if (!source?.origin) throw Error(id + ' 不是带提交来源的材料');
    return source;
  });
  const paths = originals.map(s => s.origin.path);
  if (new Set(paths).size !== paths.length) throw Error('同一路径请选择一个原版本');
  // Resolve a moving branch once so all new snapshots refer to one commit.
  const targets = await readSources(repo, ref, newPath === undefined ? paths : [newPath]);
  const updated = structuredClone(book);
  const taken = new Set(book.sources.map(s => s.id));
  let serial = 1;
  const changes = [];
  for (const [i, source] of originals.entries()) {
    const next = targets[i], path = source.origin.path;
    const [old] = await readSources(repo, source.origin.commit, [path]);
    if (old.text !== source.text) throw Error(path + ' 的笔记原文与记录的提交不一致');
    const targetPath = next.origin.path;
    const renamed = targetPath !== path;
    if (!renamed && next.text === source.text) {
      changes.push({from: source.id, path, state: '正文相同'});
      continue;
    }
    const existing = updated.sources.find(s => s.revisionOf === source.id &&
      s.origin?.path === targetPath && s.origin.commit === next.origin.commit);
    if (existing && existing.text !== next.text) throw Error(targetPath + ' 的已有修订与提交原文不一致');
    let revised = existing;
    if (!revised) {
      while (taken.has('S' + serial)) serial++;
      revised = { ...next, id: 'S' + serial++, revisionOf: source.id };
      taken.add(revised.id);
      updated.sources.push(revised);
    }
    changes.push({
      from: source.id, to: revised.id, path: targetPath,
      ...(renamed ? { previousPath: path } : {}),
      state: existing ? '已有修订' : '新增修订',
      affected: reviewRevision(updated, source.id, revised.id).length,
    });
  }
  return {book: validate(updated), commit: targets[0].origin.commit, changes};
}
module.exports = { readSources, reviseSources };
