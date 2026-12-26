// MochiGit · Author: LiuZeen
// 收藏页里另外的几样：按标签看、今日回顾、批注本（全部高亮和批注，能导出）、阅读记录、粘贴网址收藏。library.js 调用。
(function () {
  'use strict';
  const MochiGit = window.MochiGit;
  const { esc, icons, api } = MochiGit;
  const COLORS = { yellow: '#fde68a', green: '#bbf7d0', blue: '#bfdbfe', pink: '#fbcfe8', purple: '#ddd6fe' };
  const oops = (err) => MochiGit.toast(MochiGit.errorText(err), true);
  const openAnnot = (a) => api('libOpenAnnot', a.rel, a.id).catch(oops);
  // 65 → 1 分钟；4000 → 1 小时 7 分钟
  const span = (s) => (s < 60 ? '不到 1 分钟' : s < 3600 ? `${Math.floor(s / 60)} 分钟` : `${Math.floor(s / 3600)} 小时${Math.floor((s % 3600) / 60) ? ` ${Math.floor((s % 3600) / 60)} 分钟` : ''}`);

  // ---------- 今日回顾：每天挑三条以前划过的话。同一天里不变，点「换几条」才换 ----------
  const REVIEW_KEY = 'mochigit.lib.review';
  const today = () => new Date().toDateString();
  const reviewState = () => {
    try {
      const s = JSON.parse(localStorage.getItem(REVIEW_KEY)) || {};
      return { day: s.day === today() ? s.day : today(), turn: s.day === today() ? Number(s.turn) || 0 : 0, fold: !!s.fold };
    } catch {
      return { day: today(), turn: 0, fold: false };
    }
  };
  const saveReview = (s) => localStorage.setItem(REVIEW_KEY, JSON.stringify(s));
  // 用日期当种子打乱：不用存「今天是哪三条」
  function pick(list, seedText, n) {
    let h = 2166136261;
    for (const c of seedText) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
    const rand = () => ((h = Math.imul(h ^ (h >>> 15), 2246822507)), (h = Math.imul(h ^ (h >>> 13), 3266489909)), ((h ^= h >>> 16) >>> 0) / 4294967296);
    return list.map((x) => [rand(), x]).sort((a, b) => a[0] - b[0]).slice(0, n).map((x) => x[1]);
  }

  let annots = null; // 批注本的内容；null = 还没读
  async function load() {
    try {
      annots = await api('libAnnots');
    } catch {
      annots = annots || [];
    }
    return annots;
  }
  // 划了有一天以上的才拿来回顾；一共不到 5 条就不出现
  const old = () => (annots || []).filter((a) => a.exact.length >= 8 && Date.now() - Date.parse(a.at) > 86400000);

  function reviewHtml() {
    const list = old();
    if (list.length < 5) return '';
    const s = reviewState();
    const three = pick(list, `${s.day}|${s.turn}`, 3);
    return `<div class="lib-row folder lib-review-head${s.fold ? '' : ' open'}" tabindex="0" role="button" data-act="review" aria-expanded="${!s.fold}"><span class="lib-caret">${icons.chevronRight}</span><span class="lib-ic folder">${icons.sparkles}</span><span class="lib-name">今日回顾</span>${s.fold ? '' : '<button class="btn small ghost" data-act="review-next" title="换三条">换几条</button>'}</div>${
      s.fold ? '' : `<div class="rv-list">${three.map((a) => `<div class="rv" tabindex="0" role="button" data-annot="${esc(a.id)}" title="点开原文"><i style="background:${COLORS[a.color] || COLORS.yellow}"></i><div><div class="rv-q">${esc(a.exact)}</div>${a.note ? `<div class="rv-n">${esc(a.note)}</div>` : ''}<div class="rv-f">${esc(a.title)}${a.page ? ` · 第 ${a.page} 页` : ''}</div></div></div>`).join('')}</div>`
    }`;
  }
  function reviewAct(name) {
    const s = reviewState();
    if (name === 'review') s.fold = !s.fold;
    else s.turn++;
    saveReview(s);
  }

  // ---------- 批注本 ----------
  const day = (iso) => {
    const d = new Date(iso);
    return isNaN(d) ? '' : `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };
  // 按文献分开，每条是一段引用，下面是自己写的批注
  function toMarkdown(list) {
    const by = new Map();
    for (const a of list) by.set(a.rel, (by.get(a.rel) || []).concat(a));
    const parts = [...by.values()].map((g) => {
      const rows = g.slice().sort((a, b) => a.page - b.page || (a.at < b.at ? -1 : 1));
      return `## ${rows[0].title}\n\n${rows.map((a) => `${a.exact.trim().replace(/</g, '&lt;').split(/\r?\n/).map((l) => '> ' + l).join('\n')}${a.page ? `\n>\n> （第 ${a.page} 页）` : ''}${a.note.trim() ? `\n\n${a.note.trim()}` : ''}`).join('\n\n')}`;
    });
    return `# 批注本\n\n${day(new Date().toISOString())} 导出，一共 ${list.length} 条。\n\n${parts.join('\n\n')}\n`;
  }

  async function openBook(openSubpage) {
    const page = openSubpage('批注本');
    page.innerHTML = MochiGit.skeleton('正在读取批注…', { rows: 4, avatar: false });
    await load();
    if (!page.isConnected) return;
    if (!annots.length) {
      page.innerHTML = MochiGit.emptyHtml('还没有批注。<br>在 PDF 或网页快照里选中一段话，就能划线、写批注', 'bookmark');
      return;
    }
    let q = '';
    let color = '';
    let shown = [];
    let most = 100;
    page.innerHTML = `<div class="ab-top"><input class="input" placeholder="在 ${annots.length} 条批注里找" spellcheck="false" aria-label="在批注里找"><div class="ab-row"><span class="ab-colors">${Object.keys(COLORS).filter((c) => annots.some((a) => a.color === c)).map((c) => `<button data-color="${c}" style="background:${COLORS[c]}" title="只看这个颜色" aria-label="只看这个颜色"></button>`).join('')}<button data-noted title="只看写了批注的">${icons.note}</button></span><button class="btn small" data-ab="copy">复制</button><button class="btn small" data-ab="save" title="存成一个 Markdown 文件，放进收藏">导出</button></div></div><div class="ab-list"></div>`;
    const list = page.querySelector('.ab-list');
    let noted = false;
    const draw = () => {
      const words = q.toLowerCase().split(/\s+/).filter(Boolean);
      shown = annots.filter((a) => (!color || a.color === color) && (!noted || a.note.trim()) && words.every((w) => `${a.exact}\n${a.note}\n${a.title}`.toLowerCase().includes(w)));
      let last = '';
      list.innerHTML = shown.length
        ? shown.slice(0, most).map((a) => {
            const d = day(a.at);
            const head = d === last ? '' : `<div class="rel-when">${esc(MochiGit.listTime(a.at) === d ? d : /:/.test(MochiGit.listTime(a.at)) ? '今天' : MochiGit.listTime(a.at))}</div>`;
            last = d;
            return `${head}<div class="rv" tabindex="0" role="button" data-annot="${esc(a.id)}" title="点开原文"><i style="background:${COLORS[a.color] || COLORS.yellow}"></i><div><div class="rv-q all">${esc(a.exact)}</div>${a.note ? `<div class="rv-n">${esc(a.note)}</div>` : ''}<div class="rv-f">${esc(a.title)}${a.page ? ` · 第 ${a.page} 页` : ''}</div></div></div>`;
          }).join('') + (shown.length > most ? `<button class="asset-all" data-ab="more">再显示 100 条（还有 ${shown.length - most} 条）</button>` : '')
        : MochiGit.emptyHtml('没有符合的批注', 'search');
    };
    draw();
    page.querySelector('input').addEventListener('input', (e) => {
      q = e.target.value;
      most = 100;
      draw();
    });
    page.addEventListener('keydown', (e) => e.key === 'Enter' && e.target.matches('.rv') && e.target.click());
    page.addEventListener('click', async (e) => {
      const c = e.target.closest('[data-color]');
      if (c) {
        color = color === c.dataset.color ? '' : c.dataset.color;
        page.querySelectorAll('[data-color]').forEach((x) => x.classList.toggle('on', x.dataset.color === color));
        return draw();
      }
      const n = e.target.closest('[data-noted]');
      if (n) {
        noted = !noted;
        n.classList.toggle('on', noted);
        return draw();
      }
      const b = e.target.closest('[data-ab]');
      if (b && b.dataset.ab === 'more') {
        most += 100;
        return draw();
      }
      if (b) {
        if (!shown.length) return MochiGit.toast('没有可以导出的');
        const text = toMarkdown(shown);
        try {
          if (b.dataset.ab === 'copy') {
            await api('copyText', text);
            MochiGit.toast(`已复制 ${shown.length} 条（Markdown）`);
          } else {
            const rel = await api('libSaveText', `批注本 ${day(new Date().toISOString())}`, text);
            MochiGit.toast(`${shown.length} 条存进了收藏：${rel}`);
          }
        } catch (err) {
          oops(err);
        }
        return;
      }
      const one = e.target.closest('[data-annot]');
      const a = one && annots.find((x) => x.id === one.dataset.annot);
      if (a && !String(window.getSelection() || '')) openAnnot(a);
    });
  }

  // ---------- 阅读记录 ----------
  async function openStats(openSubpage) {
    const page = openSubpage('阅读记录');
    page.innerHTML = MochiGit.skeleton('加载中…', { rows: 3, avatar: false });
    let s;
    try {
      s = await api('libStats');
    } catch (err) {
      page.innerHTML = MochiGit.errorView(err);
      return;
    }
    const total = s.month.reduce((n, x) => n + x[1], 0);
    if (!total) {
      page.innerHTML = MochiGit.emptyHtml('最近 30 天还没有记录。<br>在阅读窗口里看收藏的文章，就会记下读了多久', 'book');
      return;
    }
    page.innerHTML = `<div class="ab-stats"><div class="tiles">${[[span(s.today), '今天'], [span(s.week), '最近 7 天'], [span(total), '最近 30 天'], [`${s.streak} 天`, '连着读了']].map(([n, w]) => `<div class="tile"><b>${n}</b><span>${w}</span></div>`).join('')}</div><h4>每天读了多少分钟</h4><div class="ab-chart"></div><h4>这个月读得最多的</h4>${s.docs.filter((d) => d.sec >= 60).map((d) => `<div class="ov-row ${d.here ? 'can' : ''}" ${d.here ? `data-rel="${esc(d.rel)}" tabindex="0" role="button"` : ''}><span title="${esc(d.title)}">${esc(d.title)}</span><b>${span(d.sec)}</b></div>`).join('') || '<div class="muted">每一份都不到 1 分钟</div>'}<div class="help">阅读窗口在最前面、两分钟内动过鼠标或键盘才算。只记在这台电脑上，不会发给任何人。</div></div>`;
    page.querySelector('.ab-chart').append(MochiGit.barChart(s.month.map(([d, sec]) => ({ label: `${Number(d.slice(5, 7))}月${Number(d.slice(8))}日`, n: Math.round(sec / 60) })), { unit: ' 分钟', name: '每天的阅读时间' }));
    page.addEventListener('click', (e) => {
      const r = e.target.closest('[data-rel]');
      if (r) api('libOpen', { rel: r.dataset.rel }).catch(oops);
    });
  }

  // ---------- 粘贴网址收藏 ----------
  async function saveUrl(text) {
    const v = text !== undefined ? text : await MochiGit.promptDialog({ title: '收藏一个网址', placeholder: '粘贴网址、论文编号（1706.03762）或 DOI', okText: '收藏', max: 2000 });
    if (v === null || !String(v).trim()) return;
    MochiGit.toast('正在打开…');
    const slow = setTimeout(() => MochiGit.toast('还在下载，存好了会说一声'), 6000);
    try {
      const r = await api('libSaveUrl', String(v).trim());
      MochiGit.toast(r.kind === 'pdf' ? `PDF 已存进收藏：${r.rel}` : '在阅读窗口里打开了，加载完会自动存进收藏');
    } catch (err) {
      oops(err);
    } finally {
      clearTimeout(slow);
    }
  }

  // ---------- 标签 ----------
  let tags = [];
  const loadTags = async () => (tags = await api('libTags').catch(() => []));
  const tagsHtml = (on) => (tags.length ? `<div class="star-chips lib-tagbar" role="tablist" aria-label="按标签看">${tags.slice(0, 40).map((t) => `<button class="chip ${on === t.tag ? 'on' : ''}" data-tag="${esc(t.tag)}" role="tab" aria-selected="${on === t.tag}">${esc(t.tag)}<span>${t.count}</span></button>`).join('')}</div>` : '');

  MochiGit.libraryMore = { load, loadTags, tagsHtml, reviewHtml, reviewAct, openBook, openStats, saveUrl, span, find: (id) => (annots || []).find((a) => a.id === id), openAnnot, toMarkdown };
})();
