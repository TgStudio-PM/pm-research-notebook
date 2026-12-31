/* A notebook consists of immutable sources and editable, cited findings. */
(function () {
  'use strict';
  const empty = () => ({ schema: 1, title: '需求调研', sources: [], findings: [] });
  const labels = { supports: '支持', challenges: '反例', context: '背景' };
  const statusLabels = { open: '待确认', confirmed: '已确认', rejected: '不采纳' };
  function repoPath(value) {
    if (
      typeof value !== 'string' ||
      /^[a-z]:/i.test(value) ||
      /[\\\u0000-\u001f\u007f]/.test(value) ||
      value.split('/').some((part) => !part || part === '.' || part === '..')
    )
      throw Error('材料路径须为仓库内使用正斜线的相对路径');
    return value;
  }
  function originLabel(s) {
    return s?.origin ? s.origin.path + ' @ ' + s.origin.commit : '';
  }
  function required(value, label) {
    if (typeof value !== 'string' || !value.trim()) throw Error('请填写' + label);
    return value;
  }
  function arrayOfObjects(value, label) {
    if (
      !Array.isArray(value) ||
      value.some((item) => !item || typeof item !== 'object' || Array.isArray(item))
    )
      throw Error(label + '格式有误');
    return value;
  }
  function validate(book) {
    if (book?.schema !== 1) throw Error('无法读取此笔记版本');
    required(book.title, '调研题目');
    const sources = new Map(),
      ids = new Set(),
      ruleIds = new Set();
    for (const s of arrayOfObjects(book.sources, '材料列表')) {
      required(s.id, '材料编号');
      required(s.name, '材料名称');
      required(s.text, '材料正文');
      if (s.origin !== undefined) {
        if (
          s.origin?.kind !== 'git' ||
          typeof s.origin.commit !== 'string' ||
          !/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(s.origin.commit)
        )
          throw Error('Git 材料缺少完整提交号');
        repoPath(s.origin.path);
      }
      if (s.text.includes('\r')) throw Error('材料换行须使用 LF');
      if (sources.has(s.id)) throw Error('材料编号重复');
      sources.set(s.id, s);
    }
    const checkedSources = new Set();
    for (const s of sources.values()) {
      const chain = new Set();
      let cursor = s;
      while (cursor && !checkedSources.has(cursor.id)) {
        if (chain.has(cursor.id)) throw Error('材料修订关系成环');
        chain.add(cursor.id);
        if (cursor.revisionOf !== undefined && !sources.has(cursor.revisionOf))
          throw Error('修订材料找不到上一版');
        cursor = sources.get(cursor.revisionOf);
      }
      for (const id of chain) checkedSources.add(id);
    }
    for (const f of arrayOfObjects(book.findings, '判断列表')) {
      required(f.id, '判断编号');
      if (ids.has(f.id)) throw Error('判断编号重复');
      ids.add(f.id);
      if (f.ruleId && ruleIds.has(f.ruleId)) throw Error('规则编号重复');
      if (f.ruleId) ruleIds.add(f.ruleId);
      validateFinding(f, sources);
      if (f.history !== undefined) {
        for (const saved of arrayOfObjects(f.history, '历史判断列表')) {
          required(saved.reason, '历史变化说明');
          if (typeof saved.at !== 'string' || !Number.isFinite(Date.parse(saved.at)))
            throw Error('历史判断时间无效');
          validateFinding(saved, sources);
        }
      }
    }
    return book;
  }
  function validateFinding(f, sources) {
    required(f.claim, '判断');
    if (
      f.ruleId !== undefined &&
      (typeof f.ruleId !== 'string' || (f.ruleId && !/^[A-Za-z0-9][\w.-]*$/.test(f.ruleId)))
    )
      throw Error('规则编号应以字母或数字开头，可包含点、短横线及下划线');
    if (typeof f.status !== 'string' || !Object.hasOwn(statusLabels, f.status))
      throw Error('未知判断状态');
    if (typeof f.decision !== 'string') throw Error('评审说明格式有误');
    for (const c of arrayOfObjects(f.citations, '引文列表')) {
      const s = sources.get(c.source);
      if (!s) throw Error('引文所指材料缺失');
      if (!Object.hasOwn(labels, c.role)) throw Error('引文关系无效');
      if (
        !Number.isSafeInteger(c.start) ||
        !Number.isSafeInteger(c.end) ||
        c.start < 0 ||
        c.end <= c.start ||
        c.end > s.text.length ||
        typeof c.quote !== 'string' ||
        !c.quote.trim() ||
        c.quote !== s.text.slice(c.start, c.end)
      )
        throw Error('引文与材料原文或位置不一致');
    }
    if (
      f.status === 'confirmed' &&
      (!f.citations.some((c) => c.role === 'supports') || !f.decision.trim())
    )
      throw Error('确认判断需要支持引文和确认说明');
    if (
      f.status === 'rejected' &&
      (!f.citations.some((c) => c.role === 'challenges') || !f.decision.trim())
    )
      throw Error('标为不采纳需要反例引文和评审说明');
  }
  function snapshot(f) {
    return {
      claim: f.claim,
      ruleId: f.ruleId || '',
      status: f.status,
      decision: f.decision,
      citations: f.citations.map((c) => ({ ...c })),
    };
  }
  function keepHistory(previous, next, reason, at = new Date().toISOString()) {
    const old = snapshot(previous);
    if (JSON.stringify(old) === JSON.stringify(snapshot(next))) return;
    next.history = [...(previous.history || []), { at, reason, ...old }];
  }
  function reviewRevision(book, fromId, toId) {
    const sources = new Map(book.sources.map((source) => [source.id, source]));
    const next = sources.get(toId);
    if (!sources.has(fromId) || next?.revisionOf !== fromId)
      throw Error('请选择直接修订自原材料的新版本');
    const earlier = new Set();
    for (let id = fromId; id; id = sources.get(id)?.revisionOf) {
      if (earlier.has(id)) throw Error('材料修订关系成环');
      earlier.add(id);
    }
    return book.findings.flatMap((f) => {
      const refs = f.citations.flatMap((c, index) => {
        if (!earlier.has(c.source)) return [];
        const start = next.text.indexOf(c.quote);
        const unique = start >= 0 && next.text.indexOf(c.quote, start + 1) < 0;
        return [
          {
            index,
            source: c.source,
            quote: c.quote,
            role: c.role,
            oldStart: c.start,
            oldEnd: c.end,
            state: start < 0 ? '原文已变化' : unique ? '唯一匹配' : '原文重复',
            start: unique ? start : null,
            end: unique ? start + c.quote.length : null,
          },
        ];
      });
      return refs.length
        ? [
            {
              id: f.id,
              claim: f.claim,
              status: f.status,
              refs,
              ready: refs.every((r) => r.state === '唯一匹配'),
            },
          ]
        : [];
    });
  }
  function moveReferences(book, findingId, fromId, toId) {
    const candidate = reviewRevision(book, fromId, toId).find((r) => r.id === findingId);
    if (!candidate?.ready) throw Error('仍有引文需要人工重选，无法整条换版');
    const f = book.findings.find((f) => f.id === findingId);
    for (const ref of candidate.refs)
      Object.assign(f.citations[ref.index], { source: toId, start: ref.start, end: ref.end });
    const seen = new Set();
    f.citations = f.citations.filter((citation) => {
      if (citation.source !== toId) return true;
      const key = JSON.stringify([citation.start, citation.end, citation.role]);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
    f.status = 'open';
    f.decision = '';
  }
  function lines(source, start, end) {
    const line = (offset) => source.text.slice(0, offset).split('\n').length;
    return [line(start), line(end - 1)];
  }
  function search(sources, query) {
    const needle = query.trim().toLowerCase();
    if (!needle) return [];
    const hits = [];
    for (const source of sources) {
      let offset = 0;
      for (const [index, line] of source.text.split('\n').entries()) {
        if (line.toLowerCase().includes(needle))
          hits.push({
            id: source.id,
            line: index + 1,
            start: offset,
            end: offset + line.length,
            text: line,
          });
        offset += line.length + 1;
      }
    }
    return hits;
  }
  function findingsFor(book, findingIds) {
    if (!Array.isArray(findingIds) || !findingIds.length) throw Error('请至少选择一条判断');
    const ids = new Set(findingIds);
    const findings = book.findings.filter((finding) => ids.has(finding.id));
    if (findings.length !== findingIds.length) throw Error('判断编号不存在或重复');
    return findings;
  }
  function editableFinding({ claim, ruleId, status, decision, citations }) {
    return {
      claim, ruleId: ruleId || '', status, decision,
      citations: citations.map(({ source, start, end, quote, role }) => ({ source, start, end, quote, role })),
    };
  }
  function editableHistory(history) {
    return (history || []).map((entry) => ({ at: entry.at, reason: entry.reason, ...editableFinding(entry) }));
  }
  function findingVersion(finding) {
    return JSON.stringify({ ...editableFinding(finding), history: editableHistory(finding.history) });
  }
  function reviewCopy(book, findingIds) {
    validate(book);
    const chosen = findingsFor(book, findingIds);
    const findings = chosen.map((finding) => {
      const copy = { id: finding.id, ...editableFinding(finding) };
      if (finding.history) copy.history = editableHistory(finding.history);
      return copy;
    });
    const referenced = new Set(findings.flatMap((finding) =>
      [finding, ...(finding.history || [])].flatMap(entry => entry.citations.map(({ source }) => source))
    ));
    const sources = book.sources.filter(({ id }) => referenced.has(id)).map((source) => {
      const { id, name, text, revisionOf, origin } = source;
      const copy = { id, name, text };
      if (revisionOf && referenced.has(revisionOf)) copy.revisionOf = revisionOf;
      if (origin) copy.origin = { kind: origin.kind, path: origin.path, commit: origin.commit };
      return copy;
    });
    const reviewHandoff = {
      schema: 1,
      title: book.title,
      baseline: chosen.map((finding) => ({
        id: finding.id, version: findingVersion(finding), current: JSON.stringify(editableFinding(finding)),
      })),
    };
    return validate({ schema: book.schema, title: book.title, sources, findings, reviewHandoff });
  }
  function sameMaterial(left, right) {
    return left && right && left.name === right.name && left.text === right.text &&
      left.origin?.kind === right.origin?.kind && left.origin?.path === right.origin?.path &&
      left.origin?.commit === right.origin?.commit;
  }
  function reviewFeedback(book, returned) {
    validate(book);
    validate(returned);
    const handoff = returned.reviewHandoff;
    if (handoff?.schema !== 1 || !Array.isArray(handoff.baseline) || !handoff.baseline.length)
      throw Error('该文件缺少发出时的评审基线，请从支持接收反馈的版本生成副本');
    if (handoff.title !== book.title || returned.title !== handoff.title)
      throw Error('回传副本与当前调研题目不一致');
    const ids = new Set();
    for (const entry of handoff.baseline) {
      if (typeof entry?.id !== 'string' || typeof entry.version !== 'string' ||
          typeof entry.current !== 'string' || ids.has(entry.id))
        throw Error('回传副本的评审基线格式有误');
      ids.add(entry.id);
    }
    if (returned.findings.some(({ id }) => !ids.has(id)))
      throw Error('回传文件含发出范围以外的判断，请使用原评审副本');
    const originals = new Map(book.findings.map(finding => [finding.id, finding]));
    const candidates = new Map(returned.findings.map(finding => [finding.id, finding]));
    const materials = new Map(book.sources.map(source => [source.id, source]));
    const submittedMaterials = new Map(returned.sources.map(source => [source.id, source]));
    return handoff.baseline.map(({ id, version, current }) => {
      const original = originals.get(id), candidate = candidates.get(id);
      const row = { id, claim: candidate?.claim || original?.claim || id };
      if (!original || !candidate)
        return { ...row, state: 'conflict', detail: '主笔记或副本缺少发出时的判断' };
      const incoming = editableFinding(candidate);
      const submitted = JSON.stringify(incoming);
      if (submitted === current) return { ...row, state: 'unchanged', detail: '副本没有更改判断' };
      const previous = editableFinding(original);
      const materialChanges = [...new Set(incoming.citations.map(citation => citation.source))]
        .filter(source => !sameMaterial(materials.get(source), submittedMaterials.get(source)));
      const conflict = (detail) => ({ ...row, state: 'conflict', detail, previous, incoming, materialChanges });
      if (materialChanges.length)
        return conflict('回评使用了主笔记中缺失或内容不同的材料');
      if (JSON.stringify(previous) === submitted)
        return { ...row, state: 'unchanged', detail: '当前内容一致' };
      if (findingVersion(original) !== version) return conflict('原判断在发出副本后已有变更');
      if (incoming.ruleId && book.findings.some(f => f.id !== id && f.ruleId === incoming.ruleId))
        return conflict('主笔记另一条判断已使用该规则编号');
      return { ...row, state: 'ready', detail: statusLabels[incoming.status], previous, incoming };
    });
  }
  function applyReviewFeedback(book, returned, ids) {
    const selected = findingsFor(book, ids);
    const ready = new Map(reviewFeedback(book, returned).filter(row => row.state === 'ready').map(row => [row.id, row]));
    for (const id of ids) {
      if (!ready.has(id)) throw Error('所选反馈已变化，请重新预览');
    }
    for (const finding of selected) Object.assign(finding, ready.get(finding.id).incoming);
    return validate(book);
  }
  const markdownEscape = (s) =>
    s
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/([\\`*_{}\[\]()#+.!|~-])/g, '\\$1');
  const markdownSingle = (s) => markdownEscape(s.replace(/\s+/g, ' ').trim());

  function brief(book, findingIds) {
    validate(book);
    let findings = book.findings;
    let scope = '材料 ' + book.sources.length + ' 份，判断 ' + findings.length + ' 条。';
    if (findingIds !== undefined) {
      findings = findingsFor(book, findingIds);
      const cited = new Set(findings.flatMap(f => f.citations.map(c => c.source)));
      scope = '选定判断 ' + findings.length + ' 条，引用材料 ' + cited.size + ' 份。';
    }
    const out = [
      '# ' + markdownSingle(book.title),
      '',
      scope,
      '',
    ];
    const sources = new Map(book.sources.map((s) => [s.id, s]));
    for (const f of findings) {
      out.push(
        '## ' + statusLabels[f.status] + ' · ' + markdownSingle(f.claim),
        ''
      );
      if (f.ruleId) out.push('规则编号　' + markdownSingle(f.ruleId), '');
      if (f.decision) out.push('结论或追问记录　' + markdownSingle(f.decision), '');
      if (!f.citations.length) out.push('待补充原文依据。', '');
      for (const c of f.citations) {
        const s = sources.get(c.source),
          [a, b] = lines(s, c.start, c.end);
        out.push(
          '**' +
            labels[c.role] +
            '**　' +
            markdownSingle(s.name) +
            '（材料 ' +
            (book.sources.indexOf(s) + 1) +
            '），第 ' +
            a +
            '–' +
            b +
            ' 行' +
            (s.origin ? ' · ' + markdownSingle(originLabel(s)) : ''),
          '',
          ...c.quote.split('\n').map((line) => '> ' + markdownEscape(line)),
          ''
        );
      }
    }
    return out.join('\n');
  }
  function revisionImpactMarkdown(book, toId) {
    validate(book);
    const sources = new Map(book.sources.map(source => [source.id, source]));
    const next = sources.get(toId);
    if (!next?.revisionOf) throw Error('请选择带有前一版的修订材料');
    const previous = sources.get(next.revisionOf);
    const impact = reviewRevision(book, previous.id, next.id);
    const findings = new Map(book.findings.map(finding => [finding.id, finding]));
    const source = (item) => markdownSingle(
      item.name + ' [' + item.id + ']' + (item.origin ? ' · ' + originLabel(item) : '')
    );
    const out = [
      '# 材料修订影响 · ' + markdownSingle(book.title), '',
      '- 直接前版　' + source(previous),
      '- 当前修订　' + source(next),
      '- 当前仍引用前序版本的判断　' + impact.length + ' 条',
      '',
    ];
    if (!impact.length) out.push('没有需要核对的当前引用。', '');
    for (const row of impact) {
      const f = findings.get(row.id);
      out.push('## ' + markdownSingle((f.ruleId ? f.ruleId + ' · ' : '') + f.claim), '',
        '判断编号　' + markdownSingle(row.id) + ' · ' + statusLabels[row.status], '');
      for (const ref of row.refs) {
        const prior = sources.get(ref.source);
        const priorLines = lines(prior, ref.oldStart, ref.oldEnd).join('–');
        out.push('- ' + labels[ref.role] + ' · ' + source(prior) + ' L' + priorLines +
          ' · ' + ref.state);
        if (ref.start !== null) {
          const newLines = lines(next, ref.start, ref.end).join('–');
          out.push('  - 当前修订位置　L' + newLines);
        }
        out.push('', ...ref.quote.split('\n').map(line => '> ' + markdownEscape(line)), '');
      }
    }
    return out.join('\n');
  }
  function rulesMarkdown(book) {
    validate(book);
    const confirmed = book.findings.filter((f) => f.status === 'confirmed');
    if (!confirmed.length) throw Error('请先确认至少一条有依据的判断');
    if (confirmed.some((f) => !f.ruleId))
      throw Error('请为每条已确认判断填写稳定的规则编号后再导出');
    const inline = (text) =>
      String(text)
        .replaceAll('&', '&amp;')
        .replaceAll('<', '&lt;')
        .replaceAll('>', '&gt;')
        .replace(/([\\|`*_\[\]])/g, '\\$1')
        .replace(/\s+/g, ' ')
        .trim();
    const byId = new Map(book.sources.map((s) => [s.id, s]));
    const out = [
      '# 业务规则',
      '',
      '| 编号 | 规则 | 状态 | 依据 | 确认说明 |',
      '| --- | --- | --- | --- | --- |',
    ];
    for (const f of confirmed) {
      const evidence = f.citations
        .map((c) => {
          const s = byId.get(c.source),
            [a, b] = lines(s, c.start, c.end);
          return (
            labels[c.role] +
            ' / ' +
            (s.origin ? originLabel(s) : s.name) +
            ' L' +
            a +
            '–' +
            b +
            '「' +
            c.quote +
            '」'
          );
        })
        .join('；');
      out.push(
        '| ' +
          [f.ruleId, ...[f.claim, '已确认', evidence, f.decision].map(inline)].join(' | ') +
          ' |'
      );
    }
    return out.join('\n') + '\n';
  }
  const api = {
    repoPath,
    originLabel,
    empty,
    validate,
    labels,
    statusLabels,
    lines,
    search,
    brief,
    reviewCopy,
    reviewFeedback,
    applyReviewFeedback,
    rulesMarkdown,
    revisionImpactMarkdown,
    keepHistory,
    reviewRevision,
    moveReferences,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else globalThis.Notebook = api;
})();
