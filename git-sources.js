'use strict';
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { repoPath } = require('./notebook');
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
module.exports = { readSources };
