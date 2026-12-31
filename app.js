'use strict';
const el = (id) => document.getElementById(id);
const storageKey = 'pm-research-notebook.v1';
let book = Notebook.empty(),
  activeSource = '',
  activeFinding = '',
  pending = false,
  storageBlocked = false;
let storageBaseline = null;
let proposals = [];
let previewRequest = 0;
let feedbackRequest = 0;
let activeFeedback;
const msg = (text) => {
  el('status').textContent = text;
};
async function readTextFile(file) {
  const bytes = await file.arrayBuffer();
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    throw Error(file.name + ' 无法按 UTF-8 读取，请核对原文件编码。');
  }
}
const source = () => book.sources.find((s) => s.id === activeSource);
const finding = () => book.findings.find((f) => f.id === activeFinding);
const id = () => crypto.randomUUID();
function dirtyReview() {
  const f = finding();
  return (
    f &&
    (el('editClaim').value !== f.claim ||
      el('decision').value !== f.decision ||
      el('disposition').value !== f.status ||
      el('ruleId').value !== (f.ruleId || ''))
  );
}
function hasDraft() {
  return (
    dirtyReview() ||
    el('title').value !== book.title ||
    ['name', 'body', 'claim'].some((key) => el(key).value.trim())
  );
}
function savedForAction() {
  if (!hasDraft()) return true;
  msg('有表单尚未保存，请先保存或清空正在编辑的内容。');
  return false;
}
function sourceLabel(s) {
  return s.origin ? s.name + ' @ ' + s.origin.commit.slice(0, 10) : s.name;
}
function options(node, rows, label, current, emptyLabel) {
  node.replaceChildren(
    ...(rows.length
      ? rows.map((row) => new Option(label(row), row.id))
      : [new Option(emptyLabel, '')])
  );
  node.value = current || '';
}
const matchesPerPage = 60;
let matches = [], matchPage = 0;
function showMatches() {
  const first = matchPage * matchesPerPage;
  const last = Math.min(first + matchesPerPage, matches.length);
  el('hits').replaceChildren(
    ...matches.slice(first, last).map((h) => {
      const button = document.createElement('button');
      button.textContent =
        sourceLabel(book.sources.find((s) => s.id === h.id)) + ' · L' + h.line + ' · ' + h.text;
      button.onclick = () => reveal(h.id, h.start, h.end);
      return button;
    })
  );
  el('hits').scrollTop = 0;
  el('hitNavigation').hidden = !el('query').value.trim();
  el('prevHits').hidden = el('nextHits').hidden = matches.length <= matchesPerPage;
  el('prevHits').disabled = first === 0;
  el('nextHits').disabled = last === matches.length;
  el('hitRange').textContent = matches.length
    ? '显示 ' + (first + 1) + '–' + last + ' 行，共匹配 ' + matches.length + ' 行。'
    : '无匹配行。';
}
function search() {
  matches = Notebook.search(book.sources, el('query').value);
  matchPage = Math.min(matchPage, Math.max(0, Math.ceil(matches.length / matchesPerPage) - 1));
  showMatches();
}
function reveal(sourceId, start, end) {
  activeSource = sourceId;
  el('source').value = sourceId;
  el('reader').value = source().text;
  el('reader').focus();
  el('reader').setSelectionRange(start, end);
  renderRevision();
}
function renderHistory(f) {
  const history = f?.history || [];
  el('historyPanel').hidden = !history.length;
  el('history').replaceChildren(
    ...history
      .slice()
      .reverse()
      .map((h) => {
        const card = document.createElement('article'),
          title = document.createElement('b'),
          note = document.createElement('p');
        title.textContent = h.claim + ' · ' + Notebook.statusLabels[h.status];
        note.textContent =
          new Date(h.at).toLocaleString() +
          ' · ' +
          h.reason +
          (h.decision ? '　' + h.decision : '');
        card.append(title, note);
        for (const c of h.citations) {
          const s = book.sources.find((s) => s.id === c.source),
            link = document.createElement('button');
          link.textContent =
            Notebook.labels[c.role] +
            ' · ' +
            sourceLabel(s) +
            ' · L' +
            Notebook.lines(s, c.start, c.end)[0];
          link.onclick = () => reveal(c.source, c.start, c.end);
          card.append(link, ' ');
        }
        return card;
      })
  );
}
function renderRevision() {
  const next = source();
  el('sourceOrigin').hidden = !next?.origin;
  el('sourceOrigin').textContent = next?.origin ? '仓库来源　' + Notebook.originLabel(next) : '';
  el('revisionPanel').hidden = !next?.revisionOf;
  if (!next?.revisionOf) return;
  const previous = book.sources.find((s) => s.id === next.revisionOf);
  const impact = Notebook.reviewRevision(book, previous.id, next.id);
  el('revisionTitle').textContent =
    '修订自「' + sourceLabel(previous) + '」 · ' + impact.length + ' 条判断引用前序版本';
  el('revisionImpact').replaceChildren(
    ...impact.map((row) => {
      const card = document.createElement('article'),
        title = document.createElement('b'),
        open = document.createElement('button');
      title.textContent = row.claim;
      card.append(title);
      for (const r of row.refs) {
        const p = document.createElement('p');
        const material = book.sources.find((s) => s.id === r.source);
        const [start, end] = Notebook.lines(material, r.oldStart, r.oldEnd);
        p.textContent = sourceLabel(material) + ' · L' + start + '–' + end +
          ' · ' + r.state + ' · ' + Notebook.labels[r.role] + ' · ' + r.quote;
        card.append(p);
      }
      open.textContent = '打开此判断';
      open.onclick = () => {
        if (dirtyReview()) {
          msg('请先保存正在编辑的判断。');
          return;
        }
        activeFinding = row.id;
        renderFindingChoices();
        renderFinding();
        el('editClaim').focus();
      };
      card.append(open, ' ');
      if (row.ready) {
        const move = document.createElement('button');
        move.textContent = '换用新版引文，重新确认';
        move.onclick = () =>
          update(
            (d) => Notebook.moveReferences(d, row.id, previous.id, next.id),
            '引文已换版，原判断保存在历史中。',
            () => {
              activeFinding = row.id;
            },
            true
          );
        card.append(move);
      }
      return card;
    })
  );
}
function reopenAfterCitationEdit(finding) {
  if (finding.status !== 'open') finding.decision = '';
  finding.status = 'open';
}
function renderFinding() {
  const f = finding();
  renderHistory(f);
  el('review').hidden = !f;
  el('exportFinding').hidden = !f;
  el('copyFinding').hidden = !f;
  el('copyScope').hidden = !f;
  el('editClaim').value = f?.claim || '';
  el('ruleId').value = f?.ruleId || '';
  el('decision').value = f?.decision || '';
  el('disposition').value = f?.status || 'open';
  el('citations').replaceChildren(
    ...(f?.citations || []).map((c, index) => {
      const s = book.sources.find((item) => item.id === c.source);
      const item = document.createElement('article'),
        q = document.createElement('p');
      const locate = document.createElement('button'),
        remove = document.createElement('button');
      const [a, b] = Notebook.lines(s, c.start, c.end);
      item.append(Notebook.labels[c.role] + ' · ' + sourceLabel(s) + ' · L' + a + '–' + b);
      q.textContent = c.quote;
      locate.textContent = '定位原文';
      locate.onclick = () => reveal(c.source, c.start, c.end);
      remove.textContent = '移除此引用';
      remove.onclick = () =>
        update((draft) => {
          const target = draft.findings.find((item) => item.id === activeFinding);
          target.citations.splice(index, 1);
          reopenAfterCitationEdit(target);
        }, '引文已移除，判断待确认。');
      item.append(q, locate, ' ', remove);
      return item;
    })
  );
}
function renderFindingChoices() {
  const query = el('findingQuery').value.trim().toLowerCase();
  const status = el('findingStatus').value;
  const matches = book.findings.filter(item =>
    (!status || item.status === status) &&
    (!query || [item.ruleId || '', item.id, item.claim, item.decision]
      .some(field => field.toLowerCase().includes(query)))
  );
  const current = finding();
  const outside = current && !matches.includes(current);
  const items = outside ? [current, ...matches] : matches;
  options(el('finding'), items, item =>
    [item.ruleId, item.claim].filter(Boolean).join(' · ') +
      (outside && item === current ? '（当前判断）' : ''),
    activeFinding, '请先建立判断'
  );
  const statusLine = el('findingMatches');
  statusLine.hidden = !query && !status;
  statusLine.textContent = '找到 ' + matches.length + ' 条判断。' +
    (outside ? '当前打开的判断保留在编辑区。' : '');
}

function render() {
  if (!source()) activeSource = book.sources[0]?.id || '';
  if (!finding()) activeFinding = book.findings[0]?.id || '';
  el('title').value = book.title;
  options(el('source'), book.sources, sourceLabel, activeSource, '请先添加材料');
  renderFindingChoices();
  el('reader').value = source()?.text || '';
  const oldRevision = el('revisionOf').value;
  el('revisionOf').replaceChildren(
    new Option('独立材料', ''),
    ...book.sources.map((s) => new Option(sourceLabel(s), s.id))
  );
  el('revisionOf').value = book.sources.some((s) => s.id === oldRevision) ? oldRevision : '';
  renderRevision();
  el('cite').disabled = !source() || !finding();
  renderFinding();
  search();
  renderTaskSources();
  renderReviewBundle();
  clearProposals();
  clearFeedback();
  el('feedbackFile').value = '';
}
function renderTaskSources() {
  const previous = new Set(
    Array.from(el('taskSources').querySelectorAll('input:checked'), (node) => node.value)
  );
  el('taskSources').replaceChildren(
    ...book.sources.map((s) => {
      const label = document.createElement('label'),
        box = document.createElement('input');
      box.type = 'checkbox';
      box.value = s.id;
      box.checked = previous.has(s.id);
      label.append(box, sourceLabel(s));
      return label;
    })
  );
  if (!book.sources.length) el('taskSources').textContent = '添加材料后可选择本次调研范围。';
}
function selectedReviewFindings() {
  return Array.from(el('reviewBundleFindings').querySelectorAll('input:checked'), node => node.value);
}
function renderReviewBundle() {
  const panel = el('reviewBundlePanel');
  const list = el('reviewBundleFindings');
  const previous = new Set(selectedReviewFindings());
  panel.hidden = book.findings.length < 2;
  list.replaceChildren(...book.findings.map(finding => {
    const label = document.createElement('label');
    const check = document.createElement('input');
    check.type = 'checkbox';
    check.value = finding.id;
    check.checked = previous.has(finding.id);
    label.append(check, [finding.ruleId, finding.claim].filter(Boolean).join(' · '));
    return label;
  }));
  el('copyReviewBundle').disabled = !selectedReviewFindings().length;
}
el('reviewBundleFindings').onchange = () => {
  el('copyReviewBundle').disabled = !selectedReviewFindings().length;
};
function clearProposals() {
  previewRequest++;
  proposals = [];
  el('proposalPreview').replaceChildren();
  el('acceptProposals').hidden = true;
}
el('taskDownload').onclick = async () => {
  if (!savedForAction()) return;
  const taskBook = book;
  try {
    const ids = Array.from(
      el('taskSources').querySelectorAll('input:checked'),
      (node) => node.value
    );
    const content = await ResearchProposals.task(taskBook, ids);
    if (book !== taskBook) return;
    download('research-task.md', 'text/markdown;charset=utf-8', content);
    msg('已生成本轮调研任务，包含 ' + ids.length + ' 份材料。');
  } catch (error) {
    msg(error.message);
  }
};
el('pickProposals').onclick = () => el('proposalFile').click();
el('originalTask').onchange = () => {
  clearProposals();
  el('clearTask').hidden = !el('originalTask').files.length;
};
el('clearTask').onclick = () => {
  el('originalTask').value = '';
  el('originalTask').onchange();
};
el('proposalFile').onchange = async () => {
  const file = el('proposalFile').files[0];
  if (!file) return;
  clearProposals();
  const request = previewRequest;
  try {
    const original = el('originalTask').files[0];
    const expected = original ? ResearchProposals.readScope(await readTextFile(original)) : undefined;
    const response = JSON.parse(await readTextFile(file));
    const candidates = await ResearchProposals.preview(book, response, expected);
    if (request !== previewRequest) return;
    proposals = candidates;
    el('proposalPreview').replaceChildren(
      ...proposals.map((p, index) => {
        const article = document.createElement('article'),
          label = document.createElement('label'),
          box = document.createElement('input');
        box.type = 'checkbox';
        box.value = String(index);
        label.append(box, p.claim);
        article.append(label);
        for (const c of p.citations) {
          const s = book.sources.find((s) => s.id === c.source),
            q = document.createElement('p');
          q.textContent =
            Notebook.labels[c.role] +
            ' · ' +
            sourceLabel(s) +
            ' · L' +
            Notebook.lines(s, c.start, c.end)[0] +
            '　' +
            c.quote;
          article.append(q);
        }
        if (p.decision) article.append('待追问　' + p.decision);
        return article;
      })
    );
    el('acceptProposals').hidden = !proposals.length;
    const scopeNote =
      response.schema === 1
        ? '旧版候选，仅核对题目与逐字引文。'
        : expected
          ? '已匹配所选调研任务与材料快照。'
          : '已核对候选声明的材料快照。';
    msg(scopeNote + '通过原文校验的新增候选共 ' + proposals.length + ' 条。勾选后可纳入评审。');
  } catch (error) {
    if (request === previewRequest) msg('候选未导入。' + error.message);
  } finally {
    if (request === previewRequest) el('proposalFile').value = '';
  }
};
el('acceptProposals').onclick = () => {
  const chosen = Array.from(
    el('proposalPreview').querySelectorAll('input:checked'),
    (box) => proposals[Number(box.value)]
  );
  if (!chosen.length) {
    msg('请勾选要加入笔记的候选。');
    return;
  }
  const findings = chosen.map((f) => ({ ...f, id: id() }));
  update(
    (draft) => draft.findings.push(...findings),
    '已加入 ' + findings.length + ' 条待确认判断。',
    () => {
      activeFinding = findings[0].id;
    }
  );
};
function clearFeedback() {
  feedbackRequest++;
  activeFeedback = undefined;
  el('feedbackPreview').replaceChildren();
  el('applyFeedback').hidden = true;
}
function feedbackComparison({ previous, incoming, state, materialChanges = [] }, returnedSources) {
  const changedMaterials = new Set(materialChanges);
  const sides = [
    { title: '主笔记', fields: previous, sources: new Map(book.sources.map(source => [source.id, source])) },
    { title: '回传副本', fields: incoming, sources: returnedSources },
  ];
  const detail = document.createElement('details');
  const heading = document.createElement('summary');
  heading.textContent = state === 'conflict' ? '核对冲突内容' : '核对修改内容';
  detail.className = 'feedback-comparison';
  detail.append(heading);
  const fields = [
    ['claim', '判断'],
    ['ruleId', '规则编号'],
    ['status', '评审状态'],
    ['decision', '评审说明'],
    ['citations', '原文引文'],
  ];
  for (const [key, label] of fields) {
    const materialChanged = key === 'citations' && changedMaterials.size > 0;
    if (!materialChanged && JSON.stringify(previous[key]) === JSON.stringify(incoming[key])) continue;
    const field = document.createElement('section');
    const name = document.createElement('h3');
    const columns = document.createElement('div');
    name.textContent = label;
    columns.className = 'feedback-values';
    for (const { title, fields, sources } of sides) {
      const value = fields[key];
      const column = document.createElement('div');
      const side = document.createElement('b');
      side.textContent = title;
      column.append(side);
      if (key === 'citations' && value.length) {
        for (const citation of value) {
          const source = sources.get(citation.source);
          const [start, end] = Notebook.lines(source, citation.start, citation.end);
          const address = document.createElement('p');
          const quote = document.createElement('blockquote');
          address.textContent = Notebook.labels[citation.role] + ' · ' + sourceLabel(source) +
            ' · L' + start + (start === end ? '' : '–L' + end) +
            (changedMaterials.has(citation.source) ? ' · 材料快照需核对' : '');
          quote.textContent = citation.quote;
          column.append(address, quote);
        }
      } else {
        const text = document.createElement('p');
        text.textContent = (key === 'status' ? Notebook.statusLabels[value] :
          key === 'citations' ? '无引文' : value) || '留空';
        column.append(text);
      }
      columns.append(column);
    }
    field.append(name, columns);
    detail.append(field);
  }
  return detail;
}
el('feedbackFile').onchange = async () => {
  const file = el('feedbackFile').files[0];
  clearFeedback();
  if (!file) return;
  const request = feedbackRequest;
  try {
    const returned = JSON.parse(await readTextFile(file));
    if (request !== feedbackRequest) return;
    const rows = Notebook.reviewFeedback(book, returned);
    activeFeedback = returned;
    const returnedSources = new Map(returned.sources.map(source => [source.id, source]));
    el('feedbackPreview').replaceChildren(...rows.map((row) => {
      const article = document.createElement('article');
      const label = document.createElement(row.state === 'ready' ? 'label' : 'b');
      if (row.state === 'ready') {
        const box = document.createElement('input');
        box.type = 'checkbox';
        box.value = row.id;
        label.append(box);
      }
      label.append(row.claim + ' · ' + row.detail);
      article.append(label);
      if (row.previous && row.incoming) article.append(feedbackComparison(row, returnedSources));
      return article;
    }));
    const ready = rows.filter(row => row.state === 'ready').length;
    el('applyFeedback').hidden = !ready;
    msg('回传副本中有 ' + ready + ' 条判断可以合入。');
  } catch (error) {
    if (request === feedbackRequest) msg('无法接收评审反馈。' + error.message);
  } finally {
    if (request === feedbackRequest) el('feedbackFile').value = '';
  }
};
el('applyFeedback').onclick = () => {
  if (!activeFeedback || !savedForAction()) return;
  const ids = Array.from(el('feedbackPreview').querySelectorAll('input:checked'), el => el.value);
  if (!ids.length) {
    msg('请勾选要合入的判断。');
    return;
  }
  update(
    draft => Notebook.applyReviewFeedback(draft, activeFeedback, ids),
    '已合入 ' + ids.length + ' 条评审反馈。',
    () => { activeFinding = ids[0]; },
    true
  );
};
function persist(note) {
  pending = true;
  try {
    if (storageBlocked) throw Error();
    if (localStorage.getItem(storageKey) !== storageBaseline) {
      msg(note + ' 其他页面已更改暂存。请先保存本页 JSON，再刷新以查看另一个版本。');
      return;
    }
    const serialized = JSON.stringify(book);
    localStorage.setItem(storageKey, serialized);
    storageBaseline = serialized;
    pending = false;
    msg(note + ' 已暂存在当前浏览器。');
  } catch {
    msg(note + ' 当前仅在内存中，请保存笔记 JSON。');
  }
}
function update(change, note, after, keepPrevious = false) {
  try {
    if (dirtyReview() && !savingReview) throw Error('当前判断有编辑内容，请先保存判断。');
    const draftTitle = !savingTitle && el('title').value !== book.title ? el('title').value : null;
    const draft = structuredClone(book);
    change(draft);
    const originals = new Map(book.findings.map((f) => [f.id, f]));
    for (const next of draft.findings) {
      const previous = originals.get(next.id);
      if (
        previous &&
        (keepPrevious || previous.status !== 'open' || next.status !== 'open')
      )
        Notebook.keepHistory(previous, next, note);
    }
    Notebook.validate(draft);
    book = draft;
    after?.();
    render();
    if (draftTitle !== null) el('title').value = draftTitle;
    persist(note);
    return true;
  } catch (error) {
    msg(error.message);
    return false;
  }
}
function form(name, callback) {
  el(name).onsubmit = (event) => {
    event.preventDefault();
    callback();
  };
}
let savingTitle = false,
  savingReview = false;
form('rename', () => {
  savingTitle = true;
  update((d) => {
    d.title = el('title').value.trim();
  }, '题目已更新。');
  savingTitle = false;
});
el('textFile').onchange = async () => {
  const file = el('textFile').files[0];
  if (!file) return;
  try {
    const text = await readTextFile(file);
    if (el('textFile').files[0] !== file) return;
    if (el('body').value.trim() && !confirm('用文件内容替换正在编辑的材料正文？')) return;
    el('body').value = text;
    if (!el('name').value.trim()) el('name').value = file.name;
    msg('文本已读取，核对后点击保存材料。');
  } catch (error) {
    if (el('textFile').files[0] === file) msg('材料未读取。' + error.message);
  }
};
form('addSource', () => {
  const item = {
    id: id(),
    name: el('name').value.trim(),
    text: el('body').value.replace(/\r\n?/g, '\n'),
  };
  if (el('revisionOf').value) item.revisionOf = el('revisionOf').value;
  update(
    (d) => d.sources.push(item),
    '已保存材料。',
    () => {
      activeSource = item.id;
      el('addSource').reset();
      el('sourceDetails').open = false;
    }
  );
});
form('addFinding', () => {
  const item = {
    id: id(),
    claim: el('claim').value.trim(),
    status: 'open',
    decision: '',
    citations: [],
  };
  update(
    (d) => d.findings.push(item),
    '已建立待确认判断。',
    () => {
      activeFinding = item.id;
      el('addFinding').reset();
    }
  );
});
form('review', () => {
  savingReview = true;
  update((d) => {
    const target = d.findings.find((f) => f.id === activeFinding);
    Object.assign(target, {
      claim: el('editClaim').value.trim(),
      ruleId: el('ruleId').value.trim(),
      decision: el('decision').value.trim(),
      status: el('disposition').value,
    });
  }, '判断已保存。');
  savingReview = false;
});
el('source').onchange = () => {
  activeSource = el('source').value;
  el('reader').value = source().text;
  renderRevision();
};
el('findingQuery').oninput = renderFindingChoices;
el('findingStatus').onchange = renderFindingChoices;
el('finding').onchange = () => {
  if (dirtyReview()) {
    el('finding').value = activeFinding;
    msg('请先保存正在编辑的判断。');
    return;
  }
  activeFinding = el('finding').value;
  renderFindingChoices();
  renderFinding();
};
el('query').oninput = () => { matchPage = 0; search(); };
el('prevHits').onclick = () => { matchPage--; showMatches(); };
el('nextHits').onclick = () => { matchPage++; showMatches(); };
el('cite').onclick = () => {
  const reader = el('reader'),
    start = reader.selectionStart,
    end = reader.selectionEnd;
  const quote = reader.value.slice(start, end);
  if (!quote.trim()) {
    msg('请先在材料正文内选中原文。');
    return;
  }
  update((d) => {
    const target = d.findings.find((f) => f.id === activeFinding);
    const role = el('role').value;
    if (
      target.citations.some(
        (c) => c.source === activeSource && c.start === start && c.end === end && c.role === role
      )
    )
      throw Error('这段原文已经按该关系引用。');
    target.citations.push({ source: activeSource, start, end, quote, role });
    reopenAfterCitationEdit(target);
  }, '引文已加入，判断待确认。');
};
function download(name, type, content) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([content], { type }));
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1500);
}
el('backup').onclick = () => {
  if (savedForAction())
    download('research-notebook.json', 'application/json', JSON.stringify(book, null, 2));
};
el('export').onclick = () => {
  if (savedForAction())
    download('research-brief.md', 'text/markdown;charset=utf-8', Notebook.brief(book));
};
el('exportFinding').onclick = () => {
  if (savedForAction() && finding())
    download('research-finding.md', 'text/markdown;charset=utf-8', Notebook.brief(book, [activeFinding]));
};
function downloadReviewCopy(ids) {
  if (!ids.length || !savedForAction()) return;
  const copy = Notebook.reviewCopy(book, ids);
  download('research-review-copy.json', 'application/json', JSON.stringify(copy, null, 2));
  msg('已生成可编辑副本，含 ' + copy.findings.length + ' 条判断、评审历史和 ' +
    copy.sources.length + ' 份所引材料。');
}
el('copyFinding').onclick = () => {
  if (finding()) downloadReviewCopy([activeFinding]);
};
el('copyReviewBundle').onclick = () => downloadReviewCopy(selectedReviewFindings());
el('exportRevisionImpact').onclick = () => {
  if (!savedForAction() || !source()?.revisionOf) return;
  const content = Notebook.revisionImpactMarkdown(book, activeSource);
  download('research-revision-impact.md', 'text/markdown;charset=utf-8', content);
  msg('已导出当前修订的影响清单。');
};
el('exportRules').onclick = () => {
  if (!savedForAction()) return;
  try {
    download('BUSINESS_RULES.md', 'text/markdown;charset=utf-8', Notebook.rulesMarkdown(book));
    msg('已导出带编号的已确认规则及其依据。');
  } catch (error) {
    msg(error.message);
  }
};
function replace(next, note) {
  Notebook.validate(next);
  if (
    (hasDraft() || book.sources.length || book.findings.length || book.title !== '需求调研') &&
    !confirm('用新笔记替换当前笔记和表单草稿？可先取消并保存 JSON。')
  )
    return;
  book = structuredClone(next);
  el('taskSources').replaceChildren();
  el('reviewBundleFindings').replaceChildren();
  el('originalTask').value = '';
  el('clearTask').hidden = true;
  el('proposalFile').value = '';
  el('upload').value = '';
  activeSource = '';
  activeFinding = '';
  el('addSource').reset();
  el('addFinding').reset();
  el('query').value = '';
  el('findingQuery').value = '';
  el('findingStatus').value = '';
  render();
  persist(note);
}
el('sample').onclick = () => replace(ResearchExample, '已打开虚构示例。');
el('restore').onclick = () => el('upload').click();
el('upload').onchange = async () => {
  const file = el('upload').files[0];
  try {
    if (!file) return;
    const content = await readTextFile(file);
    if (el('upload').files[0] === file) replace(JSON.parse(content), '笔记已导入。');
  } catch (error) {
    if (el('upload').files[0] === file) msg('导入失败，当前笔记已保留。' + error.message);
  } finally {
    if (el('upload').files[0] === file) el('upload').value = '';
  }
};
try {
  const previous = localStorage.getItem(storageKey);
  storageBaseline = previous;
  if (previous) book = Notebook.validate(JSON.parse(previous));
  msg(previous ? '已恢复本机暂存笔记。' : '可添加材料，或打开虚构示例体验原文追溯。');
} catch {
  storageBlocked = true;
  msg('无法读取本机暂存。请用 JSON 保存本轮笔记。');
}
window.addEventListener('beforeunload', (event) => {
  if (pending || hasDraft()) event.preventDefault();
});
render();
