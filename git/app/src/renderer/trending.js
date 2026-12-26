// MochiGit · Author: LiuZeen
// 飙升榜窗口：筛选 chip + 榜单列表。数据全部来自主进程（window.mochigit.getTrendingBoard），
// 外部文本（仓库名、描述、topics、AI 回复）一律用 textContent 放进 DOM。
(function () {
  'use strict';
  const MochiGit = window.MochiGit;
  const { api, icons } = MochiGit;
  const $ = (sel, root = document) => root.querySelector(sel);

  // 语言颜色表在 common.js（MochiGit.LANG_COLORS）；GitHub 趋势网页自带颜色时优先用网页的
  const LANG_COLORS = MochiGit.LANG_COLORS;
  const KINDS = [
    { id: 'rising', name: '飙升榜', tip: '时间段内新增 star 最多（官方 star 历史接口，按天精确统计）' },
    { id: 'new', name: '新星榜', tip: '时间段内新创建的仓库，按总 star 排' },
    { id: 'trending', name: 'GitHub 趋势', tip: '解析 github.com/trending 网页：非官方数据源，网页结构变化可能失效', tag: '非官方' },
  ];
  KINDS.push({ id: 'foryou', name: '猜你喜欢', tip: '按你星标过的主题和语言，找你还没星标的；在本机算，只拿主题词去 GitHub 搜，每天换一批' });
  const PERIODS = [
    { id: 'day', name: '今日', tip: '最近 1 天（UTC 日）' },
    { id: 'week', name: '本周', tip: '最近 7 天（UTC 日）' },
    { id: 'month', name: '本月', tip: '最近 30 天（UTC 日）' },
  ];
  const MAX_ORGS = 5;

  const saved = (() => {
    try {
      return JSON.parse(localStorage.getItem('mochigit.trending.filters') || '{}');
    } catch {
      return {};
    }
  })();
  const state = {
    meta: null,
    filters: {
      kind: saved.kind || 'rising',
      period: saved.period || 'week',
      category: saved.category || 'all',
      orgs: Array.isArray(saved.orgs) ? saved.orgs.slice(0, MAX_ORGS) : [],
      language: saved.language || '',
    },
    customOrgs: (() => {
      try {
        return JSON.parse(localStorage.getItem('mochigit.trending.customOrgs') || '[]').slice(0, 20);
      } catch {
        return [];
      }
    })(),
    board: null,
    loading: false,
    reqSeq: 0,
    openRow: null,
  };

  // ---------- 小工具：建 DOM，字符串一律走 textContent ----------
  function h(tag, attrs, ...children) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'text') el.textContent = v;
      else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else if (k === 'dataset') Object.assign(el.dataset, v);
      else el.setAttribute(k, v === true ? '' : String(v));
    }
    for (const c of children.flat()) {
      if (c == null || c === false) continue;
      el.appendChild(typeof c === 'string' || typeof c === 'number' ? document.createTextNode(String(c)) : c);
    }
    return el;
  }
  const fmtInt = (n) => Number(n || 0).toLocaleString('en-US');
  // 增量文字：快照差值可能是负数（有人取消 star），显示成「≈-5」而不是「≈+-5」
  const fmtDelta = (it) => {
    if (it.delta == null) return '—';
    const sign = it.delta < 0 ? '-' : '+';
    return (it.deltaSource === 'snapshot' ? '≈' : '') + sign + fmtInt(Math.abs(it.delta));
  };
  // 图标统一用 MochiGit.icons 里的 lucide SVG（common.js 内置的固定字符串，不含外部内容）
  function iconSpan(cls, svgHtml, attrs) {
    const el = h('span', Object.assign({ class: cls }, attrs || {}));
    el.innerHTML = svgHtml;
    return el;
  }
  const STAR_TEXT = { on: '已 Star', off: 'Star' };
  function setStarBtn(btn, starred) {
    btn.replaceChildren(iconSpan('ic', icons.star), h('span', { text: starred ? STAR_TEXT.on : STAR_TEXT.off }));
    btn.classList.toggle('starred', starred);
    btn.title = starred ? '点一下取消 Star' : 'Star 这个仓库';
  }
  const safeColor = (c) => (/^#[0-9a-fA-F]{3,6}$/.test(c || '') ? c : '');

  function avatarEl(url, name) {
    const box = document.createElement('span');
    box.innerHTML = MochiGit.avatar(url, name); // MochiGit.avatar 只接受 https/data 地址，并转义属性
    return box.firstChild;
  }

  function saveFilters() {
    try {
      localStorage.setItem('mochigit.trending.filters', JSON.stringify(state.filters));
      localStorage.setItem('mochigit.trending.customOrgs', JSON.stringify(state.customOrgs));
    } catch {
      /* 模拟模式下有的浏览器不让写 */
    }
  }

  // ---------- 初始化 ----------
  async function init() {
    $('#btn-refresh').innerHTML = icons.refresh + '<span>刷新</span>';
    $('#btn-settings').innerHTML = icons.gear;
    $('#btn-copy').insertAdjacentHTML('afterbegin', icons.copy);
    $('#btn-save').insertAdjacentHTML('afterbegin', icons.note);
    $('#btn-refresh').addEventListener('click', () => load(true));
    MochiGit.onNetRetry(() => load(false));
    $('#btn-copy').addEventListener('click', copyMarkdown);
    $('#btn-save').addEventListener('click', saveToSpace);
    $('#btn-settings').addEventListener('click', toggleSettings);
    MochiGit.markMockMode(document.querySelector('.tr-filters .frow'));

    window.mochigit.onRateLimit(renderRate);
    window.mochigit.onTrendingProgress(renderProgress);
    window.mochigit.onStarsChanged((ev) => {
      if (!state.board || !ev) return;
      const it = state.board.items.find((x) => x.full_name.toLowerCase() === String(ev.full_name).toLowerCase());
      if (it && it.starred !== !!ev.starred) {
        it.starred = !!ev.starred;
        renderList();
      }
    });
    setInterval(renderUpdated, 30000);

    try {
      state.meta = await api('getTrendingMeta');
    } catch (err) {
      $('#tr-list').innerHTML = MochiGit.errorView(err); // 看板娘主题：上面坐着等信的小邮差
      return;
    }
    if (!state.meta.categories.some((c) => c.id === state.filters.category)) state.filters.category = 'all';
    if (!state.meta.languages.some((l) => l.id === state.filters.language)) state.filters.language = '';
    if (state.filters.kind === 'trending' && !state.meta.settings.githubPage) state.filters.kind = 'rising';
    renderFilters();
    try {
      const s = await api('getSession');
      if (s.rates) renderRate(s.rates);
      if (!s.loggedIn) {
        renderEmpty('还没有登录 GitHub。请在主面板点顶部横幅登录，然后回来点「刷新」。');
        return;
      }
    } catch {
      /* 交给 load 报错 */
    }
    load(false);
  }

  // ---------- 筛选栏 ----------
  function chip(label, on, onClick, opts = {}) {
    return h(
      'button',
      { class: 'chip' + (on ? ' on' : '') + (opts.custom ? ' custom' : ''), title: opts.tip || null, disabled: opts.disabled || null, onclick: onClick },
      label,
      opts.tag ? h('span', { class: 'tag', text: opts.tag }) : null,
      opts.remove ? iconSpan('x', icons.close, { title: '移除这个自定义机构', onclick: (e) => (e.stopPropagation(), opts.remove()) }) : null
    );
  }

  function renderFilters() {
    const f = state.filters;
    const m = state.meta;
    for (const id of ['#f-cat', '#f-org']) $(id).closest('.frow').classList.toggle('hidden', f.kind === 'foryou'); // 按口味挑，不看分类和机构
    const kindBox = $('#f-kind');
    kindBox.replaceChildren(
      ...KINDS.map((k) => {
        const disabled = k.id === 'trending' && !m.settings.githubPage;
        return chip(k.name, f.kind === k.id, () => setFilter({ kind: k.id }), { tip: disabled ? '已在设置里关闭（非官方数据源）' : k.tip, tag: k.tag, disabled });
      })
    );
    $('#f-period').replaceChildren(...PERIODS.map((p) => chip(p.name, f.period === p.id, () => setFilter({ period: p.id }), { tip: p.tip })));
    $('#f-cat').replaceChildren(
      ...m.categories.map((c) => chip(c.name, f.category === c.id, () => setFilter({ category: c.id }), { tip: c.topics.length ? 'topic：' + c.topics.join(', ') : '不限分类' }))
    );

    const sel = $('#f-lang');
    if (!sel.options.length) {
      m.languages.forEach((l) => sel.appendChild(h('option', { value: l.id, text: l.name })));
      sel.addEventListener('change', () => setFilter({ language: sel.value }));
    }
    sel.value = f.language;

    const lower = (s) => s.toLowerCase();
    const isOn = (login) => f.orgs.some((o) => lower(o) === lower(login));
    const toggleOrg = (login) => {
      let orgs = f.orgs.filter((o) => lower(o) !== lower(login));
      if (orgs.length === f.orgs.length) {
        if (orgs.length >= MAX_ORGS) return MochiGit.toast(`一次最多选 ${MAX_ORGS} 个机构`, true);
        orgs = orgs.concat(login);
      }
      setFilter({ orgs });
    };
    const orgBox = $('#f-org');
    const nodes = [chip('不限', !f.orgs.length, () => setFilter({ orgs: [] }), { tip: '不限机构；机构可以多选（最多 5 个），和分类同时生效' })];
    m.orgs.forEach((o) => nodes.push(chip(o.name, isOn(o.login), () => toggleOrg(o.login), { tip: o.login })));
    state.customOrgs.forEach((login) =>
      nodes.push(
        chip(login, isOn(login), () => toggleOrg(login), {
          custom: true,
          tip: '自定义：' + login,
          remove: () => {
            state.customOrgs = state.customOrgs.filter((x) => x !== login);
            setFilter({ orgs: f.orgs.filter((o) => lower(o) !== lower(login)) });
          },
        })
      )
    );
    const input = h('input', { class: 'input org-input', placeholder: '+ 其他 org / 用户名，回车添加', maxlength: 200, spellcheck: 'false' }); // 能粘贴整个网址，名字的长度在下面查
    input.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' || e.isComposing) return;
      const v = input.value.trim().replace(/^@/, '').replace(/^(https?:\/\/)?(www\.)?github\.com\/(orgs\/)?/i, '').replace(/[/?#].*$/, '');
      if (!/^[A-Za-z0-9](?:[A-Za-z0-9_-]{0,38})$/.test(v)) return MochiGit.toast('机构 / 用户名只能有字母、数字、连字符和下划线', true);
      const known = m.orgs.find((o) => lower(o.login) === lower(v));
      const login = known ? known.login : v;
      if (!known && !state.customOrgs.some((x) => lower(x) === lower(v))) state.customOrgs.push(v);
      if (!isOn(login)) toggleOrg(login);
      renderFilters(); // 已经选满 5 个时 toggleOrg 只提示、不选，新加的机构也要显示出来
      saveFilters();
    });
    nodes.push(input);
    orgBox.replaceChildren(...nodes);
  }

  function setFilter(patch) {
    Object.assign(state.filters, patch);
    saveFilters();
    renderFilters();
    load(false);
  }

  // ---------- 加载 ----------
  async function load(force) {
    const seq = ++state.reqSeq;
    const before = force ? state.board : null; // 点「刷新」：没刷成（断网、次数用完）就接着显示刚才那份，不用重新等几十秒
    state.loading = true;
    state.openRow = null;
    $('#btn-refresh').disabled = true;
    $('#tr-notice').replaceChildren(); // 旧榜单的统计信息不再适用
    renderProgress({ phase: 'start' });
    try {
      const board = await api('getTrendingBoard', { ...state.filters, force: !!force, reqId: seq });
      if (seq !== state.reqSeq) return; // 期间换了筛选条件，丢掉旧结果
      state.board = board;
      renderNotice();
      renderList();
      renderUpdated();
      if (force) MochiGit.toast(`已刷新：搜索 ${board.stats.searches} 次，核心接口 ${board.stats.core} 次，用时 ${(board.stats.ms / 1000).toFixed(1)} 秒`);
    } catch (err) {
      if (seq !== state.reqSeq || err.code === 'cancelled') return;
      if (before) {
        renderNotice();
        renderList();
        renderUpdated();
        return MochiGit.toast('没刷新成：' + MochiGit.errorText(err), true);
      }
      state.board = null;
      $('#tr-notice').replaceChildren();
      $('#tr-list').innerHTML = MochiGit.errorView(err); // 看板娘主题：上面坐着等信的小邮差
      renderUpdated();
    } finally {
      if (seq === state.reqSeq) {
        state.loading = false;
        $('#btn-refresh').disabled = false;
      }
    }
  }

  function renderEmpty(text) {
    $('#tr-list').innerHTML = MochiGit.emptyHtml(MochiGit.esc(text), 'search'); // 和其他窗口同一套空状态（圆形图标）
  }

  function renderProgress(p) {
    if (!state.loading || !p) return;
    if (p.reqId != null && p.reqId !== state.reqSeq) return; // 旧请求（已换筛选条件）的进度不要

    let text = '正在统计…';
    let pct = 5;
    if (p.phase === 'search') {
      text = `正在用 GitHub 搜索找候选仓库（${p.done}/${p.total}）…`;
      pct = 5 + (p.total ? (p.done / p.total) * 40 : 0);
    } else if (p.phase === 'page') {
      text = p.text;
      pct = 10;
    } else if (p.phase === 'history') {
      text = `正在读取每个仓库的 star 历史（${p.done}/${p.total}）…`;
      pct = 45 + (p.total ? (p.done / p.total) * 55 : 0);
    } else if (p.phase === 'wait') {
      text = p.text;
    }
    let box = $('#tr-list .tr-progress');
    if (!box) {
      box = h('div', { class: 'tr-progress' }, h('div', { class: 'ptext' }), h('div', { class: 'bar' }, h('i')), h('div', { class: 'muted', text: '第一次统计一个筛选组合要 5～20 秒；1 小时内再看同一组合直接用缓存。' }));
      // 进度下面垫几行骨架，和其他页面的加载状态一致
      const sk = document.createElement('div');
      sk.className = 'tr-skeleton';
      sk.innerHTML = MochiGit.skeleton('', { rows: 5 });
      $('#tr-list').replaceChildren(box, sk);
    }
    $('.ptext', box).textContent = text;
    $('.bar i', box).style.width = Math.min(100, Math.round(pct)) + '%';
  }

  // ---------- 顶部 ----------
  function renderRate(rates) {
    const el = $('#tr-rate');
    if (!rates) return;
    const parts = [];
    if (rates.search) parts.push(`搜索剩余 ${rates.search.remaining}/${rates.search.limit}`);
    if (rates.core) parts.push(`核心 ${rates.core.remaining}`);
    el.textContent = parts.join(' · ');
    el.classList.toggle('warn', !!((rates.search && rates.search.remaining < 5) || (rates.core && rates.core.remaining < 200)));
  }

  function renderUpdated() {
    const b = state.board;
    const el = $('#tr-updated');
    if (!b) return (el.textContent = '');
    const min = Math.floor((Date.now() - new Date(b.generatedAt).getTime()) / 60000);
    el.textContent = (min < 1 ? '刚刚更新' : `${min} 分钟前更新`) + (b.fromCache ? '（缓存）' : '');
  }

  function rangeText(b) {
    const tail = b.range.partial ? '（UTC，今天截至目前）' : '（UTC）';
    if (b.range.from === b.range.to) return `${b.range.to}${tail}`;
    return `${b.range.from} ~ ${b.range.to}${tail}`;
  }

  function renderNotice() {
    const b = state.board;
    const box = $('#tr-notice');
    const lines = [];
    if (b.kind === 'trending' || b.unofficial) {
      const msg =
        b.kind === 'trending'
          ? '非官方数据源：解析 github.com/trending 网页，网页结构变化可能失效；增量是网页上的数字。可在右上角设置里关闭。'
          : '候选仓库里用到了 github.com/trending 网页（非官方）；增量仍来自官方 star 历史接口。';
      lines.push(h('div', {}, h('span', { class: 'unofficial' }, iconSpan('ic', icons.alertTriangle), msg)));
    }
    const s = b.stats;
    const statLine = h('div', {});
    const deltaSrc = b.kind === 'trending' ? 'GitHub 趋势网页' : '官方 star 历史接口，按天统计';
    statLine.append(`增量统计区间：${rangeText(b)} · ${deltaSrc}`);
    statLine.append(h('span', { class: 'sep', text: '|' }));
    statLine.append(
      b.fromCache
        ? `缓存结果（1 小时内同一组筛选不重复请求）· 当时用了搜索 ${s.searches} 次、核心接口 ${s.core} 次`
        : `本次：搜索 ${s.searches} 次 · 核心接口 ${s.core} 次${s.cached304 ? `（${s.cached304} 次 304 不计数）` : ''}${s.pages ? ` · 网页 ${s.pages} 次` : ''} · 用时 ${(s.ms / 1000).toFixed(1)} 秒`
    );
    lines.push(statLine);
    b.warnings.forEach((w) => lines.push(h('div', { class: 'warn', text: '· ' + w })));
    box.replaceChildren(...lines);
    const sub = `${b.kindLabel} · ${b.categoryLabel}${b.orgs.length ? ' · ' + b.orgs.join(' / ') : ''}${b.languageLabel && b.language ? ' · ' + b.languageLabel : ''} · ${b.periodLabel}`;
    $('#tr-sub').textContent = sub;
    $('#tr-sub').title = sub; // 窗口窄时会省略，悬停看全文
  }

  // ---------- 列表 ----------
  function sparkEl(spark) {
    if (!spark || !Array.isArray(spark.points) || spark.points.length < 2) {
      return h('span', { class: 'spark empty', title: '本地快照不足 2 个点，还画不出走势', text: '—' });
    }
    const pts = spark.points.map((n) => Number(n) || 0);
    const W = 96;
    const H = 30;
    const min = spark.kind === 'daily' ? 0 : Math.min(...pts);
    const max = Math.max(...pts);
    const span = max - min || 1;
    const step = W / (pts.length - 1);
    const xy = pts.map((v, i) => [+(i * step).toFixed(1), +(H - 3 - ((v - min) / span) * (H - 6)).toFixed(1)]);
    const NS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('class', 'spark');
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    const title = document.createElementNS(NS, 'title');
    title.textContent =
      spark.kind === 'daily'
        ? `${spark.from} ~ ${spark.to}（UTC）每天新增 star：最多 ${fmtInt(max)}，最近一天 ${fmtInt(pts[pts.length - 1])}`
        : `本地快照的总 star（${spark.from} ~ ${spark.to}）：${fmtInt(pts[0])} → ${fmtInt(pts[pts.length - 1])}`;
    svg.appendChild(title);
    const area = document.createElementNS(NS, 'path');
    area.setAttribute('d', `M0,${H} L${xy.map((p) => p.join(',')).join(' L')} L${W},${H} Z`);
    area.setAttribute('class', 'spark-area'); // 颜色在 trending.css（品牌色）
    svg.appendChild(area);
    const line = document.createElementNS(NS, 'polyline');
    line.setAttribute('points', xy.map((p) => p.join(',')).join(' '));
    line.setAttribute('class', 'spark-line');
    svg.appendChild(line);
    const last = xy[xy.length - 1];
    const dot = document.createElementNS(NS, 'circle');
    dot.setAttribute('cx', last[0]);
    dot.setAttribute('cy', last[1]);
    dot.setAttribute('r', '2.2');
    dot.setAttribute('class', 'spark-dot');
    svg.appendChild(dot);
    return svg;
  }

  function deltaEl(it, b) {
    let cls = 'num';
    let text;
    let tip;
    if (it.delta == null) {
      cls += ' none';
      text = '—';
      tip = it.deltaNote || '暂无数据';
    } else if (it.deltaSource === 'snapshot') {
      cls += ' approx';
      text = fmtDelta(it);
      tip = it.deltaNote;
    } else {
      text = fmtDelta(it);
      tip = it.deltaSource === 'page' ? it.deltaNote : `官方 star 历史接口：${rangeText(b)} 新增 ${fmtInt(it.delta)} 个 star`;
    }
    return h('div', { class: 'delta', title: tip }, h('div', { class: cls, text }), h('div', { class: 'lbl', text: it.delta == null ? '需积累数据' : b.periodLabel }));
  }

  // 当前分类的 topic 排前面，让人一眼看出它为什么进了这个分类
  function topicsFirst(topics, categoryId) {
    const cat = (state.meta.categories || []).find((c) => c.id === categoryId);
    const set = new Set(cat ? cat.topics : []);
    const list = Array.isArray(topics) ? topics : [];
    return list.filter((t) => set.has(t)).concat(list.filter((t) => !set.has(t)));
  }

  function renderList() {
    const b = state.board;
    const list = $('#tr-list');
    if (!b) return;
    if (!b.items.length) {
      renderEmpty(b.warnings.length ? '这组筛选条件下没有结果。' : '没找到符合条件的仓库，换个分类或时间段试试。');
      return;
    }
    const frag = document.createDocumentFragment();
    const sinceMs = Date.parse(b.since + 'T00:00:00Z');
    const mine = b.kind === 'foryou';
    const shown = mine ? b.items.filter((it) => !dropped.has(it.full_name)).slice(0, 30) : b.items;
    shown.forEach((it, i) => {
      const [owner, name] = it.full_name.split('/');
      const color = safeColor(it.language_color) || LANG_COLORS[it.language] || 'var(--gray-400)';
      const isNew = it.created_at && Date.parse(it.created_at) >= sinceMs;
      const starBtn = h('button', { class: 'btn small star-btn' });
      setStarBtn(starBtn, !!it.starred);
      starBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        toggleStar(it, starBtn);
      });
      const openBtn = h('button', { class: 'btn small ghost', text: '打开', title: '在仓库窗口打开' });
      openBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        api('openRepo', it.full_name).catch((err) => MochiGit.toast(MochiGit.errorText(err), true));
      });
      const row = h(
        'div',
        { class: 'row' + (state.openRow === it.full_name ? ' open' : ''), title: '点一下展开' },
        h('div', { class: 'rank' + (i < 3 ? ' r' + (i + 1) : ''), text: String(i + 1) }),
        avatarEl(it.owner.avatar_url, owner),
        h(
          'div',
          { class: 'mid' },
          h('div', { class: 'name' }, h('span', { class: 'owner', text: owner + ' / ' }), h('b', { text: name }), isNew ? h('span', { class: 'new-tag', text: '新' }) : null),
          h('div', { class: 'desc', title: it.description || null, text: MochiGit.zhText(it.description) || '没有描述', ...(it.description ? { 'data-zh': it.description } : {}) }),
          it.why ? h('div', { class: 'why', title: it.why, text: it.why }) : null,
          h(
            'div',
            { class: 'meta' },
            it.language ? h('span', {}, h('i', { class: 'ldot', style: `background:${color}` }), it.language) : null,
            h('span', { class: 'total-star', title: '总 Star' }, iconSpan('ic', icons.star), fmtInt(it.stargazers_count)),
            ...topicsFirst(it.topics, b.category).slice(0, 3).map((t) => h('span', { class: 'topic', text: t }))
          )
        ),
        deltaEl(it, b),
        sparkEl(it.spark),
        h('div', { class: 'acts' }, starBtn, openBtn, mine ? dropBtn(it) : null)
      );
      row.addEventListener('click', () => {
        state.openRow = state.openRow === it.full_name ? null : it.full_name;
        renderList();
      });
      row.addEventListener('dblclick', () => api('openRepo', it.full_name).catch((err) => MochiGit.toast(MochiGit.errorText(err), true)));
      frag.appendChild(row);
      if (state.openRow === it.full_name) frag.appendChild(extraEl(it));
    });
    const top = list.scrollTop;
    list.replaceChildren(frag);
    list.scrollTop = top;
  }

  // 「不感兴趣」：记在本机，以后不再推荐
  const DROP = 'mochigit.trending.dropped';
  const dropped = new Set((() => {
    try {
      return JSON.parse(localStorage.getItem(DROP) || '[]');
    } catch {
      return [];
    }
  })());
  function dropBtn(it) {
    const b = h('button', { class: 'icon-btn', title: '不感兴趣，以后不推荐它', 'aria-label': `不感兴趣：${it.full_name}` });
    b.innerHTML = icons.close;
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      dropped.add(it.full_name);
      localStorage.setItem(DROP, JSON.stringify([...dropped].slice(-1000)));
      renderList();
    });
    return b;
  }

  const briefs = new Map(); // full_name → { text, error }
  function extraEl(it) {
    const box = h('div', { class: 'row-extra' });
    const textEl = h('span', { class: 'ai-text' });
    const btn = h('button', { class: 'btn small primary', text: 'AI 一句话介绍' });
    const showBrief = (r) => {
      textEl.textContent = r.text || r.error || '';
      textEl.classList.toggle('bad', !!r.error);
    };
    if (briefs.has(it.full_name)) showBrief(briefs.get(it.full_name));
    else textEl.textContent = '让 AI 用一句中文说说这个仓库是做什么的（用的是主面板「设置」里配置的 AI）。';
    btn.addEventListener('click', async (e) => {
      e.stopPropagation();
      btn.disabled = true;
      textEl.classList.remove('bad');
      textEl.textContent = 'AI 正在读 README…';
      try {
        const text = await api('aiRepoBrief', it.full_name);
        briefs.set(it.full_name, { text });
      } catch (err) {
        briefs.set(it.full_name, { error: err.code === 'noai' ? err.message : 'AI 介绍失败：' + MochiGit.errorText(err) });
      }
      showBrief(briefs.get(it.full_name));
      btn.disabled = false;
    });
    box.appendChild(h('div', { class: 'ai-line' }, btn, textEl));
    const facts = [];
    if (it.created_at) facts.push(`创建于 ${it.created_at.slice(0, 10)}`);
    if (it.pushed_at) facts.push(`最近推送 ${MochiGit.relTime(it.pushed_at)}`);
    if (it.forks_count) facts.push(`Fork ${fmtInt(it.forks_count)}`);
    if (it.deltaNote) facts.push(it.deltaNote);
    const link = h('a', { href: it.html_url, text: '在浏览器打开' });
    box.appendChild(h('div', { class: 'facts' }, facts.join(' · '), link));
    if ((it.topics || []).length > 3) box.appendChild(h('div', { class: 'all-topics' }, ...it.topics.slice(0, 20).map((t) => h('span', { class: 'topic', text: t }))));
    box.addEventListener('click', (e) => e.stopPropagation());
    return box;
  }

  async function toggleStar(it, btn) {
    const was = !!it.starred;
    // 直接切换，不弹确认；失败回滚
    it.starred = !was;
    setStarBtn(btn, it.starred);
    if (!was) MochiGit.starBurst(btn); // 萌猫主题：迸开几颗小星（失败会回滚按钮，星星已经飞走就算了）
    btn.disabled = true;
    try {
      if (was) await api('unstarRepo', it.full_name);
      else await api('starRepo', it.full_name);
      MochiGit.toast((was ? '已取消 Star：' : '已 Star：') + it.full_name);
    } catch (err) {
      it.starred = was;
      setStarBtn(btn, was);
      MochiGit.toast((was ? '取消 Star 失败：' : 'Star 失败：') + MochiGit.errorText(err), true);
    } finally {
      btn.disabled = false;
    }
  }

  // ---------- 导出 ----------
  function boardTitle(b) {
    const parts = [b.kindLabel, b.categoryLabel];
    if (b.orgs.length) parts.push(b.orgs.join(' / '));
    if (b.language && b.languageLabel) parts.push(b.languageLabel);
    parts.push(b.periodLabel);
    return 'GitHub ' + parts.join(' · ');
  }

  function toMarkdown(b) {
    const cell = (s) => String(s || '').replace(/\|/g, '\\|').replace(/[\r\n]+/g, ' ').trim();
    const deltaCell = fmtDelta;
    const src =
      b.kind === 'trending'
        ? '数据来源：github.com/trending 网页（非官方）'
        : '数据来源：GitHub 搜索接口找候选 + 官方 star 历史接口（stargazers/history）按天统计增量';
    const lines = [
      `## ${boardTitle(b)}`,
      '',
      `> 统计区间 ${rangeText(b)}；${src}。由 MochiGit 生成于 ${MochiGit.chatTime(b.generatedAt)}。`,
      '',
      `| # | 仓库 | ${b.periodLabel}新增 | 总 Star | 语言 | 简介 |`,
      '|---:|---|---:|---:|---|---|',
    ];
    b.items.forEach((it, i) => {
      lines.push(`| ${i + 1} | [${cell(it.full_name)}](https://github.com/${it.full_name}) | ${deltaCell(it)} | ${fmtInt(it.stargazers_count)} | ${cell(it.language) || '—'} | ${cell(it.description).slice(0, 120)} |`);
    });
    return lines.join('\n');
  }

  function copyMarkdown() {
    const b = state.board;
    if (!b || !b.items.length) return MochiGit.toast('还没有榜单可以复制', true);
    const md = toMarkdown(b);
    const done = () => MochiGit.toast(`已复制 ${b.items.length} 行 Markdown 表格`);
    const fallback = () => MochiGit.alertDialog('复制失败，可以手动选中复制', md);
    // 真实模式走主进程剪贴板（窄接口，只写纯文本）；模拟模式用浏览器剪贴板
    if (typeof window.mochigit.copyText === 'function') api('copyText', md).then(done, fallback);
    else if (navigator.clipboard) navigator.clipboard.writeText(md).then(done, fallback);
    else fallback();
  }

  async function saveToSpace() {
    const b = state.board;
    if (!b || !b.items.length) return MochiGit.toast('还没有榜单可以保存', true);
    const thought = await MochiGit.promptDialog({ title: '存为笔记：写一句你的想法（可以留空）', placeholder: '比如：这周智能体框架又多了三个新面孔', okText: '存为笔记' });
    if (thought === null) return;
    // 笔记用列表而不是表格：主面板「动态」很窄，表格挤不下
    const cell = (s) => String(s || '').replace(/[\r\n]+/g, ' ').trim();
    const lines = [];
    if (thought.trim()) lines.push(thought.trim(), '');
    b.items.slice(0, 10).forEach((it, i) => {
      const d = fmtDelta(it);
      lines.push(`${i + 1}. **[${cell(it.full_name)}](https://github.com/${it.full_name})** ${d} · ★ ${MochiGit.fmtNum(it.stargazers_count)}${it.language ? ' · ' + cell(it.language) : ''}${it.description ? ' —— ' + cell(it.description).slice(0, 80) : ''}`);
    });
    lines.push('', `<sub>${b.periodLabel}新增，统计区间 ${rangeText(b)}；${b.kind === 'trending' ? '来自 github.com/trending 网页（非官方）' : '来自 GitHub 官方 star 历史接口'}。</sub>`);
    const md = lines.join('\n') + '\n';
    try {
      await api('saveBoardNote', `${boardTitle(b)}（${b.range.to}）`, md);
      MochiGit.toast('已存为笔记，在主面板「动态」里能看到');
    } catch (err) {
      MochiGit.toast(MochiGit.errorText(err), true);
    }
  }

  // ---------- 设置 ----------
  let closeSettings = null;
  function toggleSettings() {
    if (closeSettings) return closeSettings();
    const cb = h('input', { type: 'checkbox' });
    cb.checked = !!state.meta.settings.githubPage;
    const pop = h(
      'div',
      { class: 'settings-pop' },
      h('label', {}, cb, h('span', { text: '使用 GitHub 趋势网页（github.com/trending）' })),
      h('div', {
        class: 'help',
        text: '这是非官方数据源：MochiGit 在主进程里读取并解析这个网页（不带你的 token），网页结构一改就会失效。关闭后「GitHub 趋势」榜单不可用，「飙升榜 · 全部」只用搜索接口找候选。',
      })
    );
    cb.addEventListener('change', async () => {
      try {
        state.meta.settings = await api('setTrendingSettings', { githubPage: cb.checked });
        if (!cb.checked && state.filters.kind === 'trending') state.filters.kind = 'rising';
        saveFilters();
        renderFilters();
        load(false);
      } catch (err) {
        MochiGit.toast(MochiGit.errorText(err), true);
      }
    });
    document.body.appendChild(pop);
    // 点别处、按 Esc（手机的返回键也是它）收起；按在设置按钮上（包括里面的图标）的交给按钮自己收
    const onDown = (e) => !pop.contains(e.target) && !$('#btn-settings').contains(e.target) && closeSettings();
    const onKey = (e) => e.key === 'Escape' && closeSettings();
    closeSettings = () => {
      closeSettings = null;
      pop.remove();
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
  }

  init();
})();
