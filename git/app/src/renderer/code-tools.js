// MochiGit · Author: LiuZeen
// 「文件」标签里的另外几样：换分支和版本的小窗口、一个文件的历史、在仓库里搜代码的结果、两个版本之间的比较。
(function () {
  'use strict';
  const MochiGit = window.MochiGit;
  const { esc, icons, api } = MochiGit;

  // ---------- 换分支、换版本 ----------
  let pop = null;
  MochiGit.refPicker = async function (btn, { full, now, main, onPick, title = '看哪个分支或版本' }) {
    if (pop) return pop.close();
    const el = document.createElement('div');
    el.className = 'ref-pop';
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-label', title);
    el.innerHTML = `<div class="ref-t">${esc(title)}</div><input class="input" placeholder="找分支、版本" aria-label="找分支、版本" spellcheck="false" autocomplete="off"><div class="ref-list"><div class="empty">加载中…</div></div>`;
    const back = document.activeElement;
    document.body.append(el);
    const r = btn.getBoundingClientRect();
    el.style.left = Math.max(8, Math.min(r.left, innerWidth - el.offsetWidth - 8)) + 'px';
    el.style.top = r.bottom + 4 + 'px';
    el.style.maxHeight = Math.min(460, innerHeight - r.bottom - 16) + 'px';
    const input = el.querySelector('input');
    const list = el.querySelector('.ref-list');
    let all = null;
    let timer = null;
    let turn = 0;
    const close = () => {
      if (!pop) return;
      pop = null;
      clearTimeout(timer);
      el.remove();
      document.removeEventListener('mousedown', out, true);
      window.removeEventListener('resize', close);
      if (back && back.isConnected) back.focus({ preventScroll: true });
    };
    const out = (e) => !el.contains(e.target) && !btn.contains(e.target) && close();
    pop = { close };
    document.addEventListener('mousedown', out, true);
    window.addEventListener('resize', close);
    const draw = (d) => {
      const q = input.value.trim().toLowerCase();
      const pick = (names) => names.filter((n) => n.toLowerCase().includes(q)).slice(0, 100);
      const row = (n) => `<button data-ref="${esc(n)}" class="${n === now ? 'on' : ''}">${n === now ? icons.check : '<i></i>'}<span>${esc(n)}</span>${n === main ? '<em>默认</em>' : ''}</button>`;
      const branches = pick([main, ...d.branches.filter((n) => n !== main)].filter(Boolean));
      const tags = pick(d.tags);
      list.innerHTML = (branches.length ? `<div class="ref-h">分支</div>${branches.map(row).join('')}` : '') + (tags.length ? `<div class="ref-h">版本</div>${tags.map(row).join('')}` : '') || '<div class="empty">没有对得上的</div>';
    };
    input.addEventListener('input', () => {
      if (!all) return;
      draw(all);
      // 分支太多、没全拿来的：按名字开头再去问一次
      clearTimeout(timer);
      const q = input.value.trim();
      if (!all.more || q.length < 2) return;
      timer = setTimeout(async () => {
        const my = ++turn;
        const more = await api('getRefs', full, q).catch(() => null);
        if (!more || my !== turn || !pop || input.value.trim() !== q) return;
        const join = (a, b) => [...new Set([...a, ...b])];
        all = { ...all, branches: join(all.branches, more.branches), tags: join(all.tags, more.tags) };
        draw(all);
      }, 350);
    });
    el.addEventListener('keydown', (e) => {
      const rows = [...list.querySelectorAll('[data-ref]')];
      const i = rows.indexOf(document.activeElement);
      if (e.key === 'Escape') close();
      else if (e.key === 'ArrowDown') (rows[i + 1] || rows[0] || input).focus();
      else if (e.key === 'ArrowUp') (i > 0 ? rows[i - 1] : input).focus();
      else if (e.key === 'Enter' && e.target === input && rows.length) rows[0].click();
      else return;
      e.preventDefault();
      e.stopPropagation();
    });
    list.addEventListener('click', (e) => {
      const b = e.target.closest('[data-ref]');
      if (!b) return;
      close();
      onPick(b.dataset.ref);
    });
    input.focus();
    try {
      all = await api('getRefs', full);
      if (pop) draw(all);
    } catch (err) {
      if (pop) list.innerHTML = `<div class="empty">${esc(MochiGit.errorText(err))}</div>`;
    }
  };

  const commitRows = (list) =>
    list.map((c) => `<div class="hs-row" data-commit="${esc(c.sha)}" tabindex="0" role="button" title="${esc(c.title)}">${MochiGit.avatar(c.user.avatar_url, c.user.login, 'xs')}<div class="hs-mid"><div class="hs-t">${esc(c.title)}</div><div class="hs-m">${esc(c.user.login)} · ${esc(MochiGit.relTime(c.time))}</div></div><code>${esc(c.sha.slice(0, 7))}</code></div>`).join('');

  // ---------- 一个文件改过几次 ----------
  // host：画在哪；opts：{ full, path, ref, alive(), onOpen(提交号), onBack() }
  MochiGit.historyView = async function (host, { full, path, ref, alive, onOpen, onBack }) {
    host.innerHTML = `<div class="file-head"><button class="icon-btn" data-hs="back" title="回到文件">${icons.back}</button><span class="path" title="${esc(path)}">${esc(path)}</span><span class="size">改动历史</span></div><div class="hs-list">${MochiGit.skeleton('正在看这个文件改过几次…', { rows: 6, avatar: false })}</div>`;
    const list = host.querySelector('.hs-list');
    let items = [];
    let next = 1;
    const more = async () => {
      const r = await api('getFileHistory', full, path, ref, next);
      items = items.concat(r.items);
      next = r.next;
      if (!alive()) return;
      list.innerHTML = items.length ? commitRows(items) + (next ? '<div class="chat-more"><button data-hs="more">更早的</button></div>' : '') : MochiGit.emptyHtml('没有历史', 'clock');
    };
    const open = (e) => {
      const b = e.target.closest('[data-hs]');
      if (b && b.dataset.hs === 'back') return onBack();
      if (b) {
        b.disabled = true;
        return more().catch((err) => ((b.disabled = false), MochiGit.toast(MochiGit.errorText(err), true)));
      }
      const row = e.target.closest('[data-commit]');
      if (row) onOpen(row.dataset.commit);
    };
    host.querySelector('.file-head').addEventListener('click', open);
    list.addEventListener('click', open);
    list.addEventListener('keydown', (e) => e.key === 'Enter' && e.target.closest('.hs-row') && open(e));
    try {
      await more();
    } catch (err) {
      if (alive()) list.innerHTML = MochiGit.errorView(err);
    }
  };

  // ---------- 在仓库里搜代码 ----------
  // GitHub 给的是一小段一小段的，对上的字标出来；点一段打开文件并跳过去
  function partHtml(p) {
    let html = '';
    let at = 0;
    const text = p.text;
    for (const [a, b] of p.hits.slice().sort((x, y) => x[0] - y[0])) {
      if (a < at || b > text.length) continue;
      html += esc(text.slice(at, a)) + `<mark>${esc(text.slice(a, b))}</mark>`;
      at = b;
    }
    return html + esc(text.slice(at));
  }
  // 点了以后要跳到的那一行：第一个对上的字所在的那行
  MochiGit.hitLine = function (p) {
    const a = p.hits.length ? p.hits[0][0] : 0;
    const from = p.text.lastIndexOf('\n', a - 1) + 1;
    const to = p.text.indexOf('\n', a);
    return p.text.slice(from, to < 0 ? undefined : to);
  };
  MochiGit.codeHitsHtml = function (r, q) {
    const head = `<div class="cs-head"><button class="icon-btn" data-cs="back" title="回到文件列表">${icons.back}</button><span>「${esc(q)}」${r.total ? `在 ${r.total > r.items.length ? `${r.total} 个文件里，先列 ${r.items.length} 个` : `${r.total} 个文件里`}` : ''}</span></div>`;
    if (!r.items.length) return head + MochiGit.emptyHtml('代码里没有找到<br><span class="muted">GitHub 只收录默认分支，太大的文件和太冷门的仓库也不收</span>', 'search');
    return head + r.items.map((x, i) => `<div class="cs-file"><button class="cs-path" data-cs-open="${i}" title="${esc(x.path)}">${MochiGit.fileIcon(x.path.slice(x.path.lastIndexOf('/') + 1), false)}<span>${esc(x.path)}</span></button>${x.parts.map((p, k) => `<pre data-cs-open="${i}" data-k="${k}" tabindex="0" role="button">${partHtml(p)}</pre>`).join('')}</div>`).join('');
  };

  // ---------- 比较两个版本 ----------
  MochiGit.compareView = function (d) {
    const box = document.createElement('div');
    box.className = 'dt-commit';
    const few = d.commits.slice(0, 8);
    box.innerHTML = `<div class="cm-card"><div class="cm-by"><code>${esc(d.base)}</code> → <code>${esc(d.head)}</code></div><div class="muted cmp-n">${d.ahead ? `多了 ${d.ahead} 个提交` : '没有新的提交'}${d.behind ? `，少了 ${d.behind} 个` : ''}${d.files.length ? `，改了 ${d.files.length}${d.more ? '+' : ''} 个文件` : ''}</div></div>
      ${d.commits.length ? `<div class="hs-list card">${commitRows(few)}${d.commits.length > few.length ? `<div class="chat-more"><button data-cmp-all>显示全部 ${d.commits.length} 个提交</button></div>` : ''}${d.total > d.commits.length ? `<div class="muted cmp-lost">一共 ${d.total} 个提交，GitHub 只给了最近的 ${d.commits.length} 个</div>` : ''}</div>` : ''}`;
    const all = box.querySelector('[data-cmp-all]');
    if (all) all.addEventListener('click', () => (all.closest('.hs-list').innerHTML = commitRows(d.commits)));
    if (d.files.length) box.append(MochiGit.filesView(d.files, { more: d.more, url: d.url, additions: d.additions, deletions: d.deletions }));
    return box;
  };
})();
