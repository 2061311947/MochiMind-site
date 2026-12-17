// MochiGit · Author: LiuZeen
// 主面板（窄竖窗）：个人卡片 + 搜索 + 「星标 / 我的仓库 / 动态」+ 底部工具栏
(function () {
  'use strict';
  const MochiGit = window.MochiGit;
  const { esc, icons, api } = MochiGit;
  const $ = (sel, root = document) => root.querySelector(sel);

  const state = {
    session: { loggedIn: false },
    mode: localStorage.getItem('mochigit.mode') === 'library' ? 'library' : 'github', // 最上面的大切换：GitHub / 本地收藏
    tab: 'starred',
    search: '',
    starred: null, // null = 还没加载
    starredError: null,
    mine: null,
    mineError: null,
    feed: null,
    notes: [],
    spaceError: null,
    prefs: { pinned: [], muted: [], remarks: {}, lastSeen: {} },
    selectedId: null,
    notifCount: 0,
    dailyOnly: false, // 「今日星标日报」：星标列表只看今天有新动态的
  };
  let globalAi = null;
  let updateInk = () => {};
  const groupOpen = JSON.parse(localStorage.getItem('mochigit.groups') || '{"own":true,"org":true,"fork":false}');

  // ---------- 初始化 ----------
  function init() {
    $('#btn-refresh').innerHTML = icons.refresh;
    $('#search-icon').innerHTML = icons.search;
    $('#subpage-back').innerHTML = icons.back;
    const toolIcons = { menu: icons.more, add: icons.starPlus, trending: icons.flame, notifications: icons.bell, ai: icons.sparkles, notes: icons.note };
    document.querySelectorAll('[data-tool]').forEach((b) => b.insertAdjacentHTML('afterbegin', toolIcons[b.dataset.tool]));
    // 萌猫主题：个人卡片右上角焦糖丁的上半身，看着左边的名字招手（经典主题隐藏）
    $('#banner-cat').innerHTML = MochiGit.mascotSlot('bust', { idle: 'blink look wave', flip: true });
    // 分段按钮的滑块（萌猫主题显示，切换时弹过去；经典主题还是原来的选中底色）
    updateInk = MochiGit.segThumb($('#tabs'), '.tab.active');

    // 最上面的大切换：GitHub / 本地收藏
    MochiGit.libraryView.mount($('#view-library'));
    $('#modes').addEventListener('click', (e) => {
      const m = e.target.closest('.mode');
      if (m && m.dataset.mode !== state.mode) switchMode(m.dataset.mode);
    });
    $('#tabs').addEventListener('click', (e) => {
      const t = e.target.closest('.tab');
      if (t) switchTab(t.dataset.tab);
    });
    $('#search').addEventListener('input', (e) => {
      if (state.mode === 'library') return MochiGit.libraryView.search(e.target.value);
      state.search = e.target.value.trim().toLowerCase();
      renderCurrent();
    });
    // 搜索框里按 ↓：焦点进到当前列表（选中的那项，没有就第一项）
    $('#search').addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowDown' || e.altKey || e.ctrlKey || e.metaKey) return;
      const view = state.mode === 'library' ? $('#view-library') : $('#view-' + state.tab);
      const node = view && (view.querySelector('.item[tabindex="0"], .group-head[tabindex="0"]') || view.querySelector('.item, .group-head, .repo-link, .lib-row'));
      if (!node) return;
      e.preventDefault();
      node.focus();
    });
    $('#me').addEventListener('click', () => {
      if (!state.session.loggedIn) openLogin();
      else if (state.session.user) MochiGit.openExternal(state.session.user.html_url || `https://github.com/${state.session.user.login}`);
    });
    $('#me').addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        $('#me').click();
      }
    });
    $('#daily').addEventListener('click', () => setDailyOnly(!(state.dailyOnly && state.tab === 'starred')));
    $('#btn-refresh').addEventListener('click', () => {
      if (state.mode === 'library') return MochiGit.libraryView.refresh();
      if (state.session.loggedIn) loadAll(true);
    });
    $('#tool-row').addEventListener('click', (e) => {
      const b = e.target.closest('[data-tool]');
      if (b) onTool(b.dataset.tool, b);
    });
    $('#subpage-back').addEventListener('click', closeSubpage);
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !$('#subpage').classList.contains('hidden') && !document.querySelector('.modal-mask')) closeSubpage();
    });

    bindList($('#view-starred'), () => state.starred || [], true);
    bindList($('#view-mine'), () => state.mine || [], false);
    bindSpace();

    window.mochigit.onRateLimit(renderRate);
    window.mochigit.onPrefsChanged((prefs) => {
      state.prefs = prefs;
      applyPrefs(state.starred);
      applyPrefs(state.mine);
      renderCurrent();
    });
    window.mochigit.onSessionChanged(() => loadSession());
    // 别的窗口（飙升榜、仓库窗口）star / 取消 Star 之后刷新星标列表；自己刚拉过就不重复拉
    let starsTimer = null;
    window.mochigit.onStarsChanged(() => {
      clearTimeout(starsTimer);
      starsTimer = setTimeout(() => {
        if (state.session.loggedIn && Date.now() - lastStarredLoad > 3000) loadStarred();
      }, 1200);
    });
    window.mochigit.onNotesChanged(() => {
      if (state.tab === 'space') loadSpace();
      else state.feed = null;
    });
    // 点右上角 ×、设置是「每次询问」时，主进程让这里弹「关闭 MochiGit」
    if (window.mochigit.onCloseAsk) window.mochigit.onCloseAsk(showCloseAsk);

    MochiGit.markMockMode($('#brand'), true);
    loadSession();
    if (state.mode === 'library') applyMode();
    setInterval(() => state.session.loggedIn && loadNotifCount(), 3 * 60 * 1000);
    setInterval(() => state.session.loggedIn && refreshUnread(), 10 * 60 * 1000);
  }

  async function loadSession() {
    notifBase = null; // 登录 / 换账号 / 登录失效后：下一个未读数重新当起点，不算新通知
    try {
      state.session = await api('getSession');
    } catch (err) {
      state.session = { loggedIn: false };
      MochiGit.toast(MochiGit.errorText(err), true);
    }
    renderBanner();
    if (state.session.rates) renderRate(state.session.rates);
    if (state.session.loggedIn) {
      loadAll(false);
    } else {
      state.starred = state.mine = state.feed = null;
      state.dailyOnly = false;
      renderCurrent();
      $('#rate-line').textContent = state.session.expired ? '登录已失效，请重新登录' : '未登录';
    }
  }

  function loadAll(force) {
    if (force) {
      state.feed = null;
      state.mine = null;
    }
    api('getPrefs').then((p) => (state.prefs = p)).catch(() => {});
    loadStarred();
    if (state.tab === 'mine' || force) loadMine();
    if (state.tab === 'space') loadSpace();
    loadNotifCount();
  }

  // ---------- 个人卡片 / 今日日报 / 速率 ----------
  function isToday(iso) {
    if (!iso) return false;
    const d = new Date(iso);
    const n = new Date();
    return d.getFullYear() === n.getFullYear() && d.getMonth() === n.getMonth() && d.getDate() === n.getDate();
  }
  // 今天有新动态的星标：没开免打扰、有未读、今天推送过
  function todayRepos() {
    return (state.starred || []).filter((r) => !r.muted && r.unread > 0 && isToday(r.pushed_at));
  }

  let lastBannerHtml = '';
  function setBannerHtml(box, html) {
    // 搜索时每敲一个字都会重画列表，个人卡片没变就不动它（免得头像图片重新解码闪一下）
    if (html !== lastBannerHtml) box.innerHTML = lastBannerHtml = html;
  }
  function renderBanner() {
    const box = $('#me');
    const u = state.session.user;
    if (state.session.loggedIn && u) {
      box.title = `${u.bio ? u.bio + '\n' : ''}点击在浏览器打开我的 GitHub 主页`;
      const n = (v) => (v == null ? '—' : MochiGit.fmtNum(v));
      const today = state.starred ? todayRepos().reduce((a, r) => a + r.unread, 0) : null;
      setBannerHtml(box, `<span class="me-avatar">${MochiGit.avatar(u.avatar_url, u.login)}</span>
        <div class="me-text">
          <div class="me-name">${esc(u.name || u.login)}${u.name ? `<span class="login">@${esc(u.login)}</span>` : ''}</div>
          <div class="me-stats">
            <span class="st" title="公开仓库"><b>${n(u.public_repos)}</b>仓库</span>
            <span class="st" title="关注我的人（followers）"><b>${n(u.followers)}</b>关注者</span>
            <span class="st" title="星标仓库今天的新提交和新版本（开了免打扰的不算）"><b>${today == null ? '—' : '+' + MochiGit.fmtNum(today)}</b>今日</span>
          </div>
        </div>`);
    } else {
      box.title = '点击登录';
      setBannerHtml(box, `<span class="me-avatar">${MochiGit.letterAvatar('?', 'avatar')}</span>
        <div class="me-text">
          <div class="me-name">点击登录</div>
          <div class="me-stats">${state.session.expired ? '登录已失效，点这里重新登录' : '点这里打开登录窗口'}</div>
        </div>`);
    }
    renderDaily();
  }

  function renderDaily() {
    const btn = $('#daily');
    const show = state.session.loggedIn && !!state.starred;
    btn.classList.toggle('hidden', !show);
    if (!show) return;
    const count = todayRepos().length;
    $('#daily-num').textContent = String(count);
    btn.classList.toggle('has-new', count > 0);
    btn.classList.toggle('on', state.dailyOnly && state.tab === 'starred');
    btn.title = count ? `今日星标日报：${count} 个星标仓库今天有新动态，点一下只看它们` : '今日星标日报：今天星标仓库还没有新动态';
    btn.setAttribute('aria-pressed', String(state.dailyOnly && state.tab === 'starred'));
  }

  function setDailyOnly(on) {
    state.dailyOnly = on;
    if (state.tab !== 'starred') switchTab('starred');
    else renderStarred();
    renderDaily();
  }

  function renderRate(rates) {
    const core = rates && rates.core;
    const line = $('#rate-line');
    if (!core) return;
    const reset = new Date(core.reset * 1000);
    const hm = `${String(reset.getHours()).padStart(2, '0')}:${String(reset.getMinutes()).padStart(2, '0')}`;
    let text = `GitHub API 剩余 ${core.remaining}/${core.limit} · ${hm} 重置`;
    if (rates.search) text += ` · 搜索 ${rates.search.remaining}/${rates.search.limit}`;
    line.textContent = text;
    line.classList.toggle('warn', core.remaining < 200);
  }

  // ---------- GitHub / 本地收藏 ----------
  function switchMode(mode) {
    state.mode = mode;
    localStorage.setItem('mochigit.mode', mode);
    applyMode();
  }
  function applyMode() {
    const lib = state.mode === 'library';
    document.querySelectorAll('#modes .mode').forEach((b) => {
      b.classList.toggle('active', b.dataset.mode === state.mode);
      b.setAttribute('aria-selected', String(b.dataset.mode === state.mode));
    });
    document.body.classList.toggle('mode-library', lib);
    $('#tabs').classList.toggle('hidden', lib);
    $('#search').value = '';
    state.search = '';
    if (lib) {
      ['starred', 'mine', 'space'].forEach((t) => $('#view-' + t).classList.add('hidden'));
      $('#view-library').classList.remove('hidden');
      $('#search').placeholder = '搜索收藏：标题、网址、标签、备注';
      MochiGit.libraryView.search('');
      MochiGit.libraryView.show();
    } else {
      $('#view-library').classList.add('hidden');
      MochiGit.libraryView.hide();
      switchTab(state.tab);
      updateInk();
    }
  }

  // ---------- 标签切换 ----------
  const SEARCH_HINT = { starred: '搜索星标仓库', mine: '搜索我的仓库', space: '搜索动态和笔记' };
  function switchTab(tab) {
    state.tab = tab;
    document.querySelectorAll('.tab').forEach((t) => {
      t.classList.toggle('active', t.dataset.tab === tab);
      t.setAttribute('aria-selected', String(t.dataset.tab === tab));
    });
    updateInk();
    ['starred', 'mine', 'space'].forEach((t) => $('#view-' + t).classList.toggle('hidden', t !== tab));
    $('#search').placeholder = SEARCH_HINT[tab];
    renderDaily();
    if (state.session.loggedIn) {
      if (tab === 'mine' && !state.mine) loadMine();
      if (tab === 'space' && !state.feed) loadSpace();
    }
    renderCurrent();
  }

  function renderCurrent() {
    if (state.tab === 'starred') renderStarred();
    else if (state.tab === 'mine') renderMine();
    else renderSpace();
  }

  function notLoggedInHtml(what) {
    return MochiGit.emptyHtml(`登录后这里会显示${what}`, 'lock', '<button class="btn primary" data-act="login">登录 GitHub</button>');
  }

  function errorHtml(err) {
    const needLogin = err.code === 'auth';
    return MochiGit.errorBox(`${esc(MochiGit.errorText(err))}${needLogin ? '<br><br><button class="btn small" data-act="login">重新登录</button>' : ''}`);
  }

  // ---------- 星标 ----------
  function applyPrefs(list) {
    if (!list) return;
    const p = state.prefs;
    for (const r of list) {
      r.pinned = p.pinned.includes(r.id);
      r.muted = p.muted.includes(r.id);
      r.remark = p.remarks[r.id] || '';
      const seen = p.lastSeen[r.id];
      r.unread = seen ? seen.unread || 0 : null;
      r.latestHeadline = seen ? seen.latestHeadline || '' : '';
      r.latestRelease = seen ? seen.latestRelease || '' : '';
    }
  }

  let lastStarredLoad = 0;
  async function loadStarred() {
    lastStarredLoad = Date.now();
    if (!state.starred) $('#view-starred').innerHTML = MochiGit.skeleton('正在加载星标仓库…', { rows: 7 });
    try {
      state.starred = await api('listStarred');
      state.starredError = null;
    } catch (err) {
      state.starredError = err;
    }
    renderStarred();
    if (!state.starredError) refreshUnread();
  }

  async function refreshUnread() {
    try {
      const list = await api('refreshUnread');
      state.starred = list;
      renderStarred();
    } catch (err) {
      if (err.code === 'rate') MochiGit.toast(err.message, true);
    }
  }

  function matches(r) {
    if (!state.search) return true;
    return [r.full_name, r.description, r.remark].some((s) => String(s || '').toLowerCase().includes(state.search));
  }

  // 摘要：小色点 + 类型词 + 内容。免打扰的只用灰色，不显示数字
  function kindHtml(cls, word) {
    return `<span class="kind ${cls}"><i></i>${word}</span>`;
  }
  function summaryOf(r) {
    if (r.latestRelease) return kindHtml(r.muted ? 'k-muted' : 'k-release', '发布') + esc(r.latestRelease);
    if (r.unread > 0 && r.latestHeadline) return kindHtml(r.muted ? 'k-muted' : 'k-commit', '提交') + esc(r.latestHeadline);
    if (r.description) return esc(r.description);
    return r.pushed_at ? `最近推送于 ${MochiGit.relTime(r.pushed_at)}` : '暂无动态';
  }

  function itemHtml(r, opts = {}) {
    const pin = opts.starred && r.pinned ? `<span class="pin" title="已置顶">${icons.pin}</span>` : '';
    const name = r.remark ? `${pin}${esc(r.remark)} <span class="owner">(${esc(r.full_name)})</span>` : `${pin}<span class="owner">${esc(r.owner.login)}/</span>${esc(r.name)}`;
    let right = '';
    if (opts.starred) {
      if (r.muted) right = `<span class="mute-icon" title="消息免打扰">${icons.bellOff}</span>`;
      else if (r.unread > 0) right = `<span class="new-count" title="上次打开后有 ${r.unread} 条新动态">+${r.unread > 99 ? '99' : r.unread}</span>`;
    }
    const cls = ['item'];
    if (opts.starred && r.pinned) cls.push('pinned');
    if (state.selectedId === r.id) cls.push('selected');
    return `<div class="${cls.join(' ')}" data-id="${esc(r.id)}" tabindex="${state.selectedId === r.id ? '0' : '-1'}" title="${esc(r.full_name)}${r.description ? '\n' + esc(r.description) : ''}">
      ${MochiGit.avatar(r.owner.avatar_url, r.owner.login)}
      <div class="item-mid">
        <div class="item-top"><div class="item-name">${name}</div><span class="item-time">${esc(MochiGit.listTime(r.pushed_at))}</span></div>
        <div class="item-bottom"><div class="item-sub">${opts.starred ? summaryOf(r) : esc(r.description || (r.private ? '私有仓库' : '没有描述'))}</div>${right}</div>
      </div>
    </div>`;
  }

  function renderStarred() {
    const view = $('#view-starred');
    renderCounts();
    renderBanner();
    if (!state.session.loggedIn) return (view.innerHTML = notLoggedInHtml('你 star 过的仓库'));
    if (state.starredError) return (view.innerHTML = errorHtml(state.starredError));
    if (!state.starred) return;
    const today = todayRepos();
    const base = state.dailyOnly ? today : state.starred;
    const filtered = base.filter(matches);
    // 排序规则在 sort.js 里（MochiGit.sortRepos）
    const sorted = MochiGit.sortRepos(filtered, { pinned: state.prefs.pinned.slice() });
    const bar = state.dailyOnly
      ? `<div class="daily-bar">${icons.newspaper}<span>今日星标日报 · <b>${today.length}</b> 个仓库今天有新动态</span><button class="btn small ghost" data-act="all">看全部</button></div>`
      : '';
    if (!sorted.length) {
      let empty;
      if (state.search) empty = MochiGit.emptyHtml('没有匹配的仓库', 'search');
      else if (state.dailyOnly) empty = MochiGit.emptyHtml('今天星标仓库还没有新动态', 'newspaper');
      else empty = MochiGit.emptyHtml('还没有 star 过仓库<br>点底部的「添加星标」试试', 'star');
      view.innerHTML = bar + empty;
      return;
    }
    view.innerHTML = bar + sorted.map((r) => itemHtml(r, { starred: true })).join('');
    ensureTabStop(view);
    bumpNewCounts(view);
  }

  function renderCounts() {
    $('#count-starred').textContent = state.session.loggedIn && state.starred ? String(state.starred.length) : '';
    $('#count-mine').textContent = state.session.loggedIn && state.mine ? String(state.mine.length) : '';
    updateInk(); // 数量变了按钮宽度会变，滑块跟着量
  }

  // 未读「+N」出现或变大时轻轻弹一下（只在萌猫主题、没开减少动画时）。
  // 按数据比较，不按 DOM：搜索时每敲一个字都会重画列表，数字没变就不弹
  const lastUnread = new Map();
  function bumpNewCounts(view) {
    for (const r of state.starred || []) {
      const n = !r.muted && r.unread > 0 ? r.unread : 0;
      const before = lastUnread.get(r.id);
      lastUnread.set(r.id, n);
      if (before === undefined || n <= before) continue;
      const el = view.querySelector(`.item[data-id="${CSS.escape(r.id)}"] .new-count`);
      if (el) MochiGit.bump(el);
    }
  }

  // ---------- 我的仓库（分组折叠） ----------
  async function loadMine() {
    if (!state.mine) $('#view-mine').innerHTML = MochiGit.skeleton('正在加载你的仓库…', { rows: 6 });
    try {
      state.mine = await api('listMyRepos');
      state.mineError = null;
    } catch (err) {
      state.mineError = err;
    }
    if (state.tab === 'mine') renderMine();
  }

  const GROUPS = [
    ['own', '我的仓库'],
    ['org', '组织的仓库'],
    ['fork', 'Fork 的仓库'],
  ];

  function renderMine() {
    const view = $('#view-mine');
    if (!state.session.loggedIn) return (view.innerHTML = notLoggedInHtml('你自己的仓库'));
    renderCounts();
    if (state.mineError) return (view.innerHTML = errorHtml(state.mineError));
    if (!state.mine) return;
    const list = state.mine.filter(matches);
    let html = '';
    for (const [key, label] of GROUPS) {
      const items = list.filter((r) => r.group === key);
      const total = state.mine.filter((r) => r.group === key).length;
      if (!total) continue;
      const open = state.search ? true : !!groupOpen[key];
      html += `<div class="group-head ${open ? 'open' : ''}" data-group="${key}" tabindex="-1" role="button" aria-expanded="${open}"><span class="arrow">${icons.chevronRight}</span>${label}<span class="count">${items.length}/${total}</span></div>`;
      if (open) html += items.map((r) => itemHtml(r)).join('');
    }
    view.innerHTML = html || MochiGit.emptyHtml('还没有仓库', 'folder');
    ensureTabStop(view);
  }

  // ---------- 键盘可达（roving tabindex） ----------
  // 列表里只有一项是 tabindex=0（选中的那项，没有就第一项），其余 -1：按 Tab 进到列表停在这一项，再按 Tab 离开列表，列表里面用 ↑↓ 走
  function setTabStop(view, node) {
    view.querySelectorAll('.item[tabindex="0"], .group-head[tabindex="0"]').forEach((x) => x !== node && x.setAttribute('tabindex', '-1'));
    if (node) node.setAttribute('tabindex', '0');
  }
  function ensureTabStop(view) {
    if (view.querySelector('.item[tabindex="0"], .group-head[tabindex="0"]')) return;
    setTabStop(view, view.querySelector('.item, .group-head'));
  }

  // ---------- 列表交互（点击 / 双击 / 右键） ----------
  function bindList(view, getList, isStarred) {
    view.addEventListener('click', (e) => {
      if (e.target.closest('[data-act="login"]')) return openLogin();
      if (e.target.closest('[data-act="all"]')) return setDailyOnly(false);
      const head = e.target.closest('.group-head');
      if (head) {
        groupOpen[head.dataset.group] = !groupOpen[head.dataset.group];
        localStorage.setItem('mochigit.groups', JSON.stringify(groupOpen));
        return renderMine();
      }
      const item = e.target.closest('.item');
      if (!item) return;
      state.selectedId = item.dataset.id;
      view.querySelectorAll('.item.selected').forEach((x) => x.classList.remove('selected'));
      item.classList.add('selected');
      setTabStop(view, item);
    });
    view.addEventListener('dblclick', (e) => {
      const item = e.target.closest('.item');
      if (!item) return;
      const repo = getList().find((r) => r.id === item.dataset.id);
      if (repo) openRepo(repo.full_name);
    });
    view.addEventListener('contextmenu', (e) => {
      const item = e.target.closest('.item');
      if (!item) return;
      e.preventDefault();
      const repo = getList().find((r) => r.id === item.dataset.id);
      if (!repo) return;
      const menu = [{ label: '打开', action: () => openRepo(repo.full_name) }];
      if (isStarred) {
        menu.push(
          { label: repo.pinned ? '取消置顶' : '置顶', action: () => togglePin(repo) },
          { label: repo.muted ? '取消免打扰' : '消息免打扰（不再显示未读数）', action: () => toggleMute(repo) },
          { label: '设置备注名', action: () => editRemark(repo) }
        );
      }
      menu.push('sep', { label: '在浏览器打开', action: () => MochiGit.openExternal(repo.html_url) });
      if (isStarred) menu.push('sep', { label: '取消 Star', danger: true, action: () => unstar(repo) });
      // 键盘（菜单键 / Shift+F10）打开时没有鼠标坐标，菜单贴在这一项下面
      let x = e.clientX;
      let y = e.clientY;
      if (!x && !y) {
        const rc = item.getBoundingClientRect();
        x = rc.left + 24;
        y = rc.bottom - 8;
      }
      MochiGit.contextMenu(x, y, menu);
    });
    // 键盘：列表获得焦点后 ↑↓ 逐项选中，Home / End 到头尾，Enter 打开仓库（分组标题上 Enter / 空格展开收起）
    view.addEventListener('keydown', (e) => {
      if (e.altKey || e.ctrlKey || e.metaKey) return;
      const nodes = [...view.querySelectorAll('.item, .group-head')];
      if (!nodes.length) return;
      const cur = e.target.closest && e.target.closest('.item, .group-head');
      if (e.key === 'Enter' || e.key === ' ') {
        if (!cur) return;
        e.preventDefault();
        if (cur.classList.contains('group-head')) {
          const g = cur.dataset.group;
          cur.click();
          const again = view.querySelector(`.group-head[data-group="${CSS.escape(g)}"]`);
          if (again) again.focus({ preventScroll: true });
        } else if (e.key === 'Enter') {
          const repo = getList().find((r) => r.id === cur.dataset.id);
          if (repo) openRepo(repo.full_name);
        }
        return;
      }
      let i = cur ? nodes.indexOf(cur) : nodes.findIndex((n) => n.classList.contains('selected'));
      if (e.key === 'ArrowDown') i = i < 0 ? 0 : Math.min(nodes.length - 1, i + 1);
      else if (e.key === 'ArrowUp') i = i < 0 ? 0 : Math.max(0, i - 1);
      else if (e.key === 'Home') i = 0;
      else if (e.key === 'End') i = nodes.length - 1;
      else return;
      e.preventDefault();
      const next = nodes[i];
      setTabStop(view, next);
      next.focus({ preventScroll: true });
      next.scrollIntoView({ block: 'nearest' });
      if (next.classList.contains('item')) {
        state.selectedId = next.dataset.id;
        view.querySelectorAll('.item.selected').forEach((x) => x.classList.remove('selected'));
        next.classList.add('selected');
      }
    });
  }

  function openRepo(fullName, tab) {
    api('openRepo', fullName, tab || '').catch((err) => MochiGit.toast(MochiGit.errorText(err), true));
  }

  async function togglePin(repo) {
    try {
      state.prefs = await api('setPinned', repo.id, !repo.pinned);
      applyPrefs(state.starred);
      renderStarred();
    } catch (err) {
      MochiGit.toast(MochiGit.errorText(err), true);
    }
  }

  async function toggleMute(repo) {
    try {
      state.prefs = await api('setMuted', repo.id, !repo.muted);
      applyPrefs(state.starred);
      renderStarred();
    } catch (err) {
      MochiGit.toast(MochiGit.errorText(err), true);
    }
  }

  async function editRemark(repo) {
    const v = await MochiGit.promptDialog({ title: `给 ${repo.full_name} 设置备注名`, placeholder: '留空 = 不用备注', value: repo.remark || '', okText: '保存' });
    if (v === null) return;
    try {
      state.prefs = await api('setRemark', repo.id, v.trim());
      applyPrefs(state.starred);
      applyPrefs(state.mine);
      renderCurrent();
    } catch (err) {
      MochiGit.toast(MochiGit.errorText(err), true);
    }
  }

  async function unstar(repo) {
    const ok = await MochiGit.confirmDialog({
      title: '取消 Star',
      message: `确定取消 Star「${repo.full_name}」吗？\n它会从星标列表里消失（以后可以再 Star 回来）。`,
      okText: '取消 Star',
      cancelText: '再想想',
      danger: true,
    });
    if (!ok) return;
    try {
      await api('unstarRepo', repo.full_name);
      if (repo.pinned) await api('setPinned', repo.id, false).catch(() => {});
      state.starred = state.starred.filter((r) => r.id !== repo.id);
      renderStarred();
      MochiGit.toast('已取消 Star');
    } catch (err) {
      MochiGit.toast(MochiGit.errorText(err), true);
    }
  }

  // ---------- 动态：关注的人的动态 + 我的星标笔记 ----------
  async function loadSpace() {
    if (!state.feed) $('#view-space').innerHTML = MochiGit.skeleton('正在加载动态…', { rows: 5 });
    try {
      const [feed, notes] = await Promise.all([api('listFeed'), api('listNotes')]);
      state.feed = feed;
      state.notes = notes;
      state.spaceError = null;
    } catch (err) {
      state.spaceError = err;
      try {
        state.notes = await api('listNotes');
      } catch {
        /* 忽略 */
      }
    }
    if (state.tab === 'space') renderSpace();
  }

  function renderSpace() {
    const view = $('#view-space');
    if (!state.session.loggedIn) return (view.innerHTML = notLoggedInHtml('关注的人的动态和你的星标笔记'));
    const me = state.session.user || { login: '我' };
    const entries = [];
    (state.notes || []).forEach((n) =>
      entries.push({ kind: 'note', time: n.updatedAt, text: n.md + ' ' + (n.fullName || n.title || ''), data: n })
    );
    (state.feed || []).forEach((f) => entries.push({ kind: 'feed', time: f.time, text: `${f.actor.login} ${f.text} ${f.repo}`, data: f }));
    const list = entries.filter((e) => !state.search || e.text.toLowerCase().includes(state.search)).sort((a, b) => (a.time < b.time ? 1 : -1));
    let html = `<div class="space-compose">${icons.note.replace('<svg', '<svg width="15" height="15"')}<span>在仓库窗口「设置」里给仓库写星标笔记，会出现在这里，像一条条思考随笔。</span></div>`;
    if (state.spaceError) html += errorHtml(state.spaceError);
    if (!list.length && !state.spaceError) html += state.feed ? MochiGit.emptyHtml(state.search ? '没有匹配的动态' : '还没有动态', 'inbox') : MochiGit.skeleton('加载中…', { rows: 4 });
    html += list
      .map((e) => {
        if (e.kind === 'note' && e.data.kind === 'board') {
          const n = e.data;
          return `<div class="feed-item">${MochiGit.avatar(me.avatar_url, me.login, 'sm')}
            <div class="feed-main">
              <div class="feed-line"><span class="note-tag">榜单</span><b>我</b> 存了一份 <span class="repo-link" data-trending="1" tabindex="0" role="link">${esc(n.title)}</span></div>
              <div class="note-card" data-board="${esc(n.id)}"><div class="md">${MochiGit.renderMarkdown(stripTitle(n.md).slice(0, 1600))}</div></div>
              <div class="feed-time">${esc(MochiGit.chatTime(n.updatedAt))}</div>
            </div></div>`;
        }
        if (e.kind === 'note') {
          const n = e.data;
          return `<div class="feed-item">${MochiGit.avatar(me.avatar_url, me.login, 'sm')}
            <div class="feed-main">
              <div class="feed-line"><span class="note-tag">笔记</span><b>我</b> 写了关于 <span class="repo-link" data-repo="${esc(n.fullName)}" tabindex="0" role="link">${esc(n.fullName)}</span> 的笔记</div>
              <div class="note-card" data-note="${esc(n.fullName)}"><div class="md">${MochiGit.renderMarkdown(n.md.slice(0, 1200))}</div></div>
              <div class="feed-time">${esc(MochiGit.chatTime(n.updatedAt))}</div>
            </div></div>`;
        }
        const f = e.data;
        return `<div class="feed-item">${MochiGit.avatar(f.actor.avatar_url, f.actor.login, 'sm')}
          <div class="feed-main">
            <div class="feed-line"><b>${esc(f.actor.login)}</b> ${esc(f.text)} <span class="repo-link" data-repo="${esc(f.repo)}" tabindex="0" role="link">${esc(f.repo)}</span></div>
            <div class="feed-time">${esc(MochiGit.chatTime(f.time))}</div>
          </div></div>`;
      })
      .join('');
    view.innerHTML = html;
  }

  function bindSpace() {
    $('#view-space').addEventListener('click', (e) => {
      if (e.target.closest('[data-act="login"]')) return openLogin();
      if (e.target.closest('[data-trending]') || (e.target.closest('[data-board]') && !e.target.closest('a'))) return openTrending();
      const link = e.target.closest('.repo-link');
      if (link) return openRepo(link.dataset.repo);
      const note = e.target.closest('.note-card');
      if (note && !e.target.closest('a')) openRepo(note.dataset.note, 'settings');
    });
    // 键盘：仓库名 / 榜单名上按 Enter 和点一下一样
    $('#view-space').addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' || !e.target.classList || !e.target.classList.contains('repo-link')) return;
      e.preventDefault();
      e.target.click();
    });
  }

  // 榜单笔记第一行是「# 标题」，标题已经显示在上面了，卡片里去掉
  function stripTitle(md) {
    return String(md || '').replace(/^#[^\n]*\n+/, '');
  }

  function openTrending() {
    api('openTrending').catch((err) => MochiGit.toast(MochiGit.errorText(err), true));
  }

  // ---------- 底部工具栏 ----------
  function markTool(tool) {
    document.querySelectorAll('#tool-row [data-tool]').forEach((b) => b.classList.toggle('on', b.dataset.tool === tool));
  }

  function onTool(tool, btn) {
    if (tool === 'menu') return openMenu(btn);
    if (!state.session.loggedIn && tool !== 'ai') return openLogin();
    if (tool === 'add') openAddStar();
    else if (tool === 'trending') openTrending();
    else if (tool === 'notifications') openNotifications();
    else if (tool === 'ai') openGlobalAi();
    else if (tool === 'notes') openNotes();
    if (tool !== 'trending') markTool(tool);
  }

  function openMenu(btn) {
    const r = btn.getBoundingClientRect();
    const items = [
      { label: '设置', action: openSettings },
      { label: '主题与外观', action: openAppearance },
      { label: '关于 MochiGit', action: showAbout },
      'sep',
      { label: state.session.loggedIn ? '切换账号' : '登录 GitHub', action: openLogin },
    ];
    if (state.session.loggedIn) items.push({ label: '退出登录', danger: true, action: logout });
    // 菜单在按钮上方弹出：每项 32px、分隔线 9px、上下内边距和边框 10px
    const h = items.filter((x) => x !== 'sep').length * 32 + 9 + 10;
    MochiGit.contextMenu(r.left, r.top - h - 4, items);
  }

  // 退出登录 / 切换账号：主进程关掉主面板、仓库窗口、飙升榜窗口，回到登录窗口（记住的账号保留）
  async function logout() {
    const ok = await MochiGit.confirmDialog({
      title: '退出登录',
      message: '退出后回到登录窗口，这个账号下次启动不再自动登录。\n置顶、备注、笔记、AI 对话记录按账号分开存在本机：下次用这个账号登录还在，别的账号看不到。',
      okText: '退出登录',
      danger: true,
    });
    if (!ok) return;
    api('logout').catch((err) => MochiGit.toast(MochiGit.errorText(err), true));
  }

  // 「关于」里的 Mochi 系列（同一作者的其他软件），点了用系统浏览器打开（common.js 统一拦截 <a>，只放行 https）
  const MOCHI_FAMILY = [
    { name: 'MochiMind', desc: 'AI 学习笔记本', url: 'https://mochimind.cc/' },
    { name: 'MochiPrint', desc: '魔法画板', url: 'https://canvas.mochimind.cc/intro/' },
    { name: 'MochiBrowser', desc: '麻薯隔绝浏览器', url: 'https://mochimind.cc/browser/' },
    { name: 'MochiManage', desc: '手机空间管家', url: 'https://mochimind.cc/manage/' },
    { name: 'MochiRoute', desc: '哪些程序走 VPN，你来选', url: 'https://mochimind.cc/route/' },
    { name: 'MochiSandbox', desc: '麻薯沙盒', url: 'https://github.com/2061311947/MochiSandbox' },
  ];
  // 打赏：Mochi 系列统一用官网首页的「支持与合作」（收款码只放在那里，软件里不放）
  const SUPPORT_URL = 'https://mochimind.cc/#support';

  // 「关闭 MochiGit」：最小化到托盘（后台继续运行）/ 退出，可以勾「记住我的选择」（之后在 设置 → 关闭主面板时 里改）
  let closeAskOpen = false;
  function showCloseAsk() {
    // 先回话「弹出来了」：主进程收不到回话就当页面卡死，下次点 × 直接关
    api('closeAskShown').catch(() => {});
    if (closeAskOpen) return;
    closeAskOpen = true;
    const mask = document.createElement('div');
    mask.className = 'modal-mask';
    mask.innerHTML = `<div class="modal close-ask" role="dialog" aria-label="关闭 MochiGit">
      <div class="modal-title">关闭 MochiGit</div>
      <div class="modal-body">要最小化到托盘，让 MochiGit 在后台继续运行（下次打开不用重新加载），还是直接退出？</div>
      <label class="close-remember"><input type="checkbox" data-remember> 记住我的选择（以后可以在「设置」里改）</label>
      <div class="modal-foot">
        <button class="btn" data-choice="quit">退出</button>
        <button class="btn primary" data-choice="tray">最小化到托盘</button>
      </div></div>`;
    const done = (choice) => {
      closeAskOpen = false;
      mask.remove();
      document.removeEventListener('keydown', onKey, true);
      const remember = !!mask.querySelector('[data-remember]').checked;
      api('closeChoice', choice, choice !== 'cancel' && remember).catch((err) => MochiGit.toast(MochiGit.errorText(err), true));
    };
    const onKey = (e) => {
      if (e.key !== 'Escape') return;
      e.stopImmediatePropagation(); // 只关这一个弹窗，底下开着的「关于」等弹窗不跟着关
      done('cancel');
    };
    mask.addEventListener('click', (e) => {
      if (e.target === mask) return done('cancel');
      const b = e.target.closest('[data-choice]');
      if (b) done(b.dataset.choice);
    });
    document.addEventListener('keydown', onKey, true); // 捕获阶段先拿到 Esc
    document.body.appendChild(mask);
    mask.querySelector('[data-choice="tray"]').focus();
  }

  function showAbout() {
    const mask = document.createElement('div');
    mask.className = 'modal-mask';
    mask.innerHTML = `<div class="modal about" role="dialog" aria-label="关于 MochiGit">
      <div class="about-head"><img class="about-logo" src="../../assets/logo.svg" alt="" draggable="false">
        <div><div class="about-name">MochiGit</div><div class="about-ver"></div></div></div>
      <div class="modal-body">把 GitHub 当成聊天软件来用：星标仓库是会话，仓库动态是群聊，右边一直挂着 AI 助手。\n\n数据来自 GitHub（官方 API 和公开的 github.com/trending 网页）。token 和 API Key 只保存在本机（系统加密），只发给 GitHub 和你选择的 AI 服务。\n\n启动时和之后每 6 小时，MochiGit 会从 mochimind.cc 读一次公开的版本号文件（不带账号、token 或任何个人信息），版本太旧时提示更新。\n\nMochiGit 是独立的第三方软件，与 GitHub, Inc. 无关联。\n<a href="${MochiGit.PRIVACY_URL}">隐私政策</a></div>
      <div class="about-family" aria-label="Mochi 系列">
        <div class="about-family-title">Mochi 系列</div>
        ${MOCHI_FAMILY.map((p) => `<a class="about-family-item" href="${p.url}"><b>${p.name}</b><span>${p.desc}</span></a>`).join('')}
      </div>
      <div class="about-support">
        <div><div class="about-family-title">打赏作者</div><div class="about-support-text">MochiGit 免费使用。喜欢的话，可以请作者喝杯奶茶。</div></div>
        <a class="btn small" href="${SUPPORT_URL}">去打赏</a>
      </div>
      <div class="modal-foot"><button class="btn primary" data-act="ok">知道了</button></div></div>`;
    const close = () => {
      mask.remove();
      document.removeEventListener('keydown', onKey);
    };
    const onKey = (e) => e.key === 'Escape' && close();
    mask.addEventListener('click', (e) => (e.target === mask || (e.target.dataset && e.target.dataset.act)) && close());
    document.addEventListener('keydown', onKey);
    document.body.appendChild(mask);
    mask.querySelector('[data-act="ok"]').focus();
    // 版本号问主进程要（app.getVersion()，即 package.json 的 version），不在页面里写死
    const ver = mask.querySelector('.about-ver');
    api('getAppVersion')
      .then((v) => (ver.textContent = '版本 ' + v))
      .catch(() => {});
  }

  // 未读通知数：角标变大时弹一下；看板娘主题下星标小邮差还会跑进来送信（girls.js 的 MochiGit.girlDeliver）。
  // 送信只在「运行中变多」时：这次登录后拿到的第一个值只是起点（notifBase），拉取失败也重新从下一个值算起，免得失败时的 0 → 恢复后的 N 被当成新通知
  let notifBase = null; // 起点属于哪个账号；null = 还没有起点
  async function loadNotifCount() {
    const who = (state.session.user && state.session.user.login) || '';
    let fresh = true;
    try {
      const list = await api('listNotifications');
      state.notifCount = list.filter((n) => n.unread).length;
    } catch {
      state.notifCount = 0; // fine-grained token 不支持通知，静默
      fresh = false;
    }
    const b = $('#notif-badge');
    const before = Number(b.dataset.n || 0);
    setNotifBadge(state.notifCount);
    const grew = state.notifCount > before;
    if (grew) MochiGit.bump(b);
    // 子页面开着的时候不送（会挡住子页面；正看着通知页的话也没必要）
    if (grew && notifBase === who && MochiGit.girlDeliver && $('#subpage').classList.contains('hidden')) {
      MochiGit.girlDeliver(state.notifCount - before, () => state.session.loggedIn && onTool('notifications'));
    }
    notifBase = fresh && state.session.loggedIn ? who : null;
  }
  // 只改角标数字（和下次比较用的 dataset.n），不弹、不送信：通知页拉到的列表用它同步，用户看过的不会在下一次拉取时被当成新通知
  function setNotifBadge(count) {
    const b = $('#notif-badge');
    b.dataset.n = String(count);
    b.textContent = count > 99 ? '99+' : String(count);
    b.classList.toggle('hidden', !count);
  }
  // 重新拉一次未读通知数（模拟模式的测试用它触发小邮差送信）
  MochiGit.refreshNotifCount = () => (state.session.loggedIn ? loadNotifCount() : Promise.resolve());

  // ---------- 子页面 ----------
  function openSubpage(title, opts = {}) {
    $('#subpage-title').textContent = title;
    markTool(opts.tool || '');
    // 换一个全新的节点，顺便丢掉上一个子页面挂的事件监听
    const old = $('#subpage-body');
    const body = old.cloneNode(false);
    old.replaceWith(body);
    body.classList.toggle('fill', !!opts.fill);
    const sub = $('#subpage');
    if (sub.classList.contains('hidden')) {
      // 子页面盖满整个面板：下面被挡住的控件设成 inert，键盘 Tab 不会落到看不见的地方；焦点移到「返回」
      subpageReturnFocus = document.activeElement;
      setUnderInert(true);
      sub.classList.remove('hidden');
      $('#subpage-back').focus({ preventScroll: true });
    }
    return body;
  }
  let subpageReturnFocus = null;
  function setUnderInert(on) {
    for (const el of $('#panel').children) if (el.id !== 'subpage') el.inert = on;
  }
  function closeSubpage() {
    markTool('');
    $('#subpage').classList.add('hidden');
    $('#subpage-body').innerHTML = '';
    setUnderInert(false);
    const back = subpageReturnFocus;
    subpageReturnFocus = null;
    if (back && back.isConnected && back !== document.body && typeof back.focus === 'function') back.focus({ preventScroll: true });
  }

  // 登录只有一套界面：独立的登录窗口。主面板里的「点击登录」「重新登录」「切换账号」都跳过去
  function openLogin() {
    api('switchAccount').catch((err) => MochiGit.toast(MochiGit.errorText(err), true));
  }

  function repoCardHtml(r, withStarBtn) {
    return `<div class="repo-card" data-full="${esc(r.full_name)}">
      ${MochiGit.avatar(r.owner.avatar_url, r.owner.login, 'sm')}
      <div class="mid">
        <div class="name" data-open="${esc(r.full_name)}">${esc(r.full_name)}</div>
        <div class="desc">${esc(r.description || '没有描述')}</div>
        <div class="meta"><span class="ic star-ic" title="总 Star">${MochiGit.icons.star}</span>${MochiGit.fmtNum(r.stargazers_count)}${r.language ? ' · ' + esc(r.language) : ''} · ${esc(MochiGit.relTime(r.pushed_at))}推送</div>
      </div>
      ${withStarBtn ? `<button class="btn small star-btn" data-star="${esc(r.full_name)}"><span class="ic">${MochiGit.icons.star}</span><span>Star</span></button>` : ''}
    </div>`;
  }

  function bindRepoCards(root) {
    root.addEventListener('click', async (e) => {
      const open = e.target.closest('[data-open]');
      if (open) return openRepo(open.dataset.open);
      const star = e.target.closest('[data-star]');
      if (star) {
        star.disabled = true;
        try {
          await api('starRepo', star.dataset.star);
          star.innerHTML = `<span class="ic">${MochiGit.icons.star}</span><span>已 Star</span>`;
          star.classList.add('starred');
          MochiGit.starBurst(star);
          MochiGit.toast('已 Star：' + star.dataset.star);
          loadStarred();
        } catch (err) {
          star.disabled = false;
          MochiGit.toast(MochiGit.errorText(err), true);
        }
      }
    });
  }

  function openAddStar() {
    const body = openSubpage('添加星标');
    body.innerHTML = `<div class="form">
      <label>仓库（owner/repo 或 GitHub 地址）
        <input class="input" id="add-input" placeholder="例如 electron/electron" spellcheck="false"></label>
      <div class="row"><button class="btn primary" id="add-btn">Star 它</button></div>
      <div class="help">star 之后它会出现在「星标」列表里，双击就能打开它的群聊。</div>
      <div id="add-result"></div>
    </div>`;
    const input = $('#add-input');
    const result = $('#add-result');
    bindRepoCards(result);
    input.focus();
    async function go() {
      const v = input.value.trim();
      if (!v) return;
      $('#add-btn').disabled = true;
      result.innerHTML = '<div class="loading">正在 star…</div>';
      try {
        const repo = await api('starRepo', v);
        MochiGit.starBurst($('#add-btn'));
        result.innerHTML = repo.infoMissing
          ? `<div class="result-msg ok" style="padding:4px 0">已 Star ${esc(repo.full_name)}。仓库详情暂时没取到，稍后点「刷新」再看。</div>`
          : `<div class="result-msg ok" style="padding:4px 0">已 Star，点名字打开：</div>${repoCardHtml(repo, false)}`;
        input.value = '';
        loadStarred();
      } catch (err) {
        result.innerHTML = `<div class="result-msg bad">${esc(MochiGit.errorText(err))}</div>`;
      } finally {
        $('#add-btn').disabled = false;
      }
    }
    $('#add-btn').addEventListener('click', go);
    input.addEventListener('keydown', (e) => e.key === 'Enter' && go());
  }

  async function openNotifications() {
    const body = openSubpage('通知');
    body.innerHTML = MochiGit.skeleton('正在加载通知…', { rows: 6 });
    try {
      const list = await api('listNotifications');
      state.notifCount = list.filter((n) => n.unread).length;
      setNotifBadge(state.notifCount); // 通知页里已经看到的，下次拉取不再算「新」
      const TYPE = { Issue: 'Issue', PullRequest: 'PR', Release: '发布', Discussion: '讨论', Commit: '提交', CheckSuite: 'CI' };
      body.innerHTML = list.length
        ? list
            .map(
              (n) => `<div class="notif-item" data-url="${esc(n.url)}">
          ${MochiGit.avatar(n.avatar_url, n.repo, 'sm')}
          <div class="mid"><div class="t">${n.unread ? '<span class="dot"></span>' : ''}${esc(n.title)}</div>
          <div class="m">${esc(n.repo)} · ${esc(TYPE[n.type] || n.type)} · ${esc(MochiGit.relTime(n.time))}</div></div></div>`
            )
            .join('')
        : MochiGit.emptyHtml('没有未读通知', 'bell');
      body.querySelectorAll('.notif-item').forEach((el) => el.addEventListener('click', () => MochiGit.openExternal(el.dataset.url)));
    } catch (err) {
      body.innerHTML = errorHtml(err) + '<div class="empty" style="padding-top:0">通知接口只支持 classic token（需要 notifications 或 repo 权限），fine-grained token 看不了。</div>';
    }
  }

  function openGlobalAi() {
    const body = openSubpage('AI 助手', { fill: true });
    if (!globalAi) globalAi = MochiGit.createAiChat({ scope: MochiGit.GLOBAL_SCOPE, title: '全局对话（不绑定仓库）' });
    body.appendChild(globalAi.el);
    globalAi.focus();
  }

  async function openNotes() {
    const body = openSubpage('星标笔记');
    body.innerHTML = MochiGit.skeleton('加载中…', { rows: 3, avatar: false });
    try {
      const notes = await api('listNotes');
      body.innerHTML =
        `<div class="space-compose">笔记写在仓库窗口的「设置」标签里。点笔记可以继续编辑。</div>` +
        (notes.length
          ? notes
              .map((n) =>
                n.kind === 'board'
                  ? `<div class="feed-item"><div class="feed-main">
            <div class="feed-line"><span class="note-tag">榜单</span><span class="repo-link" data-trending="1">${esc(n.title)}</span> <span class="muted">· ${esc(MochiGit.chatTime(n.updatedAt))}</span></div>
            <div class="note-card" data-board="${esc(n.id)}"><div class="md">${MochiGit.renderMarkdown(stripTitle(n.md).slice(0, 1600))}</div></div></div></div>`
                  : `<div class="feed-item"><div class="feed-main">
            <div class="feed-line"><span class="repo-link" data-repo="${esc(n.fullName)}">${esc(n.fullName)}</span> <span class="muted">· ${esc(MochiGit.chatTime(n.updatedAt))}</span></div>
            <div class="note-card" data-note="${esc(n.fullName)}"><div class="md">${MochiGit.renderMarkdown(n.md.slice(0, 1200))}</div></div></div></div>`
              )
              .join('')
          : MochiGit.emptyHtml('还没有笔记', 'note'));
      body.addEventListener('click', (e) => {
        if (e.target.closest('[data-trending]') || (e.target.closest('[data-board]') && !e.target.closest('a'))) return openTrending();
        const link = e.target.closest('.repo-link');
        if (link) return openRepo(link.dataset.repo);
        const note = e.target.closest('.note-card');
        if (note && !e.target.closest('a')) openRepo(note.dataset.note, 'settings');
      });
    } catch (err) {
      body.innerHTML = errorHtml(err);
    }
  }

  // 菜单 →「主题与外观」：只放主题选择卡片（和「设置」最上面那块是同一个组件）
  function openAppearance() {
    const body = openSubpage('主题与外观');
    body.innerHTML = '<div class="form"><div class="help">主题和深浅色分开选：先挑一个主题，再选跟随系统 / 浅色 / 深色。所有打开的窗口（包括登录窗口）会一起换。</div></div>';
    body.firstElementChild.appendChild(MochiGit.themePicker());
  }

  // 别的模块（本地收藏的「…」菜单）也能打开设置，并滚到某一节
  MochiGit.openSettings = async (section) => {
    await openSettings();
    const el = section && document.getElementById(section === 'library' ? 'lib-set' : section);
    if (el) el.scrollIntoView({ block: 'start' });
  };
  async function openSettings() {
    const body = openSubpage('设置');
    body.innerHTML = '<div class="loading">加载中…</div>';
    let s;
    try {
      s = await api('getAiSettings');
    } catch (err) {
      body.innerHTML = errorHtml(err);
      return;
    }
    body.innerHTML = `<div class="form">
      <h4>主题与外观</h4>
      <div id="appearance-box"></div>
      <div class="divider"></div>
      <h4>AI 提供方</h4>
      <div class="help">使用 AI 助手时，你的问题、这段对话、仓库的基本信息和 README（最多前 6 万字，私有仓库也一样）会发送给你在这里配置的 AI 服务；飙升榜的「AI 一句话介绍」会发送 README 的前 6000 字。不用 AI 就不会发送。</div>
      <div class="seg" id="prov-seg">
        <button data-prov="anthropic">Anthropic（Claude）</button>
        <button data-prov="openai">OpenAI 兼容接口</button>
      </div>
      <div id="prov-anthropic">
        <div class="form" style="padding:6px 0 0">
          <label>API Key ${s.anthropic.hasKey ? '<span class="muted">（已保存，留空不修改）</span>' : ''}
            <input class="input" id="a-key" type="password" placeholder="${s.anthropic.hasKey ? '••••••••（已保存）' : 'sk-ant-…'}" autocomplete="off"></label>
          <label>模型 <input class="input" id="a-model" value="${esc(s.anthropic.model)}" spellcheck="false"></label>
          <label>Base URL（可选，第三方中转才需要填） <input class="input" id="a-base" value="${esc(s.anthropic.baseURL)}" placeholder="留空 = 官方 https://api.anthropic.com" spellcheck="false"></label>
          <label class="inline"><input type="checkbox" id="a-compat" ${s.anthropic.compat ? 'checked' : ''}> 兼容模式</label>
          <div class="help">默认请求会带上服务端回退（模型拒答时自动换模型重试）和 effort=medium。第三方中转如果不认这些参数而报 400，就勾上「兼容模式」：改用普通 messages 接口，不带 betas / fallbacks / effort。</div>
          ${s.anthropic.hasKey ? '<div class="row"><button class="btn small danger" id="a-clear">删除已保存的 Key</button></div>' : ''}
        </div>
      </div>
      <div id="prov-openai">
        <div class="form" style="padding:6px 0 0">
          <label>Base URL <input class="input" id="o-base" value="${esc(s.openai.baseURL)}" spellcheck="false"></label>
          <label>API Key ${s.openai.hasKey ? '<span class="muted">（已保存，留空不修改）</span>' : ''}
            <input class="input" id="o-key" type="password" placeholder="${s.openai.hasKey ? '••••••••（已保存）' : 'sk-…'}" autocomplete="off"></label>
          <label>模型 <input class="input" id="o-model" value="${esc(s.openai.model)}" spellcheck="false"></label>
          <div class="help">给 DeepSeek、Kimi、通义以及各种 OpenAI 兼容的中转服务用：MochiGit 发 <code>POST {Base URL}/chat/completions</code>。Base URL 一般以 /v1 结尾（把整个 …/chat/completions 粘进来也行），模型名照服务商给的原样填。例如：<br>DeepSeek：https://api.deepseek.com/v1 · deepseek-chat<br>Kimi：https://api.moonshot.cn/v1<br>通义：https://dashscope.aliyuncs.com/compatible-mode/v1</div>
          ${s.openai.hasKey ? '<div class="row"><button class="btn small danger" id="o-clear">删除已保存的 Key</button></div>' : ''}
        </div>
      </div>
      ${s.canEncrypt ? '' : '<div class="error-box" style="margin:0">系统加密不可用，暂时不能保存 API Key。</div>'}
      <div class="row"><button class="btn primary" id="set-save">保存</button><button class="btn" id="set-test">保存并测试连接</button></div>
      <div class="result-msg" id="set-msg"></div>
      <div class="help">API Key 用系统加密保存在本机，只在主进程里使用，不会显示在界面上。</div>
      ${MochiGit.isMac || MochiGit.isMobile ? '' : `<div class="divider"></div>
      <h4>关闭主面板时</h4>
      <div class="seg" id="close-seg">
        <button data-close="ask">每次询问</button>
        <button data-close="tray">最小化到托盘</button>
        <button data-close="quit">退出</button>
      </div>
      <div class="help">最小化到托盘后，MochiGit 在后台继续运行：单击任务栏右下角托盘里的图标打开，右键图标可以退出。</div>`}
      ${MochiGit.isMobile ? '' : `      <div class="divider"></div>
      <h4 id="lib-set">本地收藏</h4>
      <div class="help">网页快照和文献都是收藏位置里看得见的真实文件，文件夹就是真实文件夹；标题、网址、标签、备注和批注记在里面的 .mochigit 文件夹，心得是原文件旁边的「.心得.md」，换电脑或同步网盘时一起带走。</div>
      <div class="lib-set-row"><span class="lib-set-path" id="lib-root">读取中…</span></div>
      <div class="row"><button class="btn small" id="lib-choose">更改位置…</button><button class="btn small" id="lib-default">恢复默认位置</button><button class="btn small" id="lib-open">打开文件夹</button></div>
      <div class="help">更改位置不会搬动原来的文件；想带上原来的收藏，先在${MochiGit.fileManager}里把整个文件夹（含 .mochigit）复制过去。</div>
      <label>浏览器插件配对码
        <div class="lib-token-row"><input class="input" id="lib-token" readonly spellcheck="false"><button class="btn small" id="lib-token-copy">复制</button><button class="btn small" id="lib-token-reset" title="换一个新的配对码，旧的立刻失效">重新生成</button></div></label>
      <div class="row"><button class="btn small" id="lib-ext">安装浏览器插件（Chrome / Edge）</button></div>
      <div class="help">插件只和这台电脑上开着的 MochiGit 通信（127.0.0.1），网页内容不会发到任何服务器。</div>`}
      <div class="divider"></div>
      <h4>飙升榜</h4>
      ${MochiGit.isWebApp ? '<div class="help">网页版读不了 github.com/trending（浏览器不允许），飙升榜里的「GitHub 趋势」只在电脑版和安卓 App 里有。</div>' : `      <label class="inline"><input type="checkbox" id="t-page"> 使用 GitHub 趋势网页（github.com/trending）</label>
      <div class="help">非官方数据源：在主进程里读取并解析这个公开网页（不带 token），网页结构变化可能失效。关闭后飙升榜里的「GitHub 趋势」不可用。</div>`}
      <div class="divider"></div>
      <div class="help">MochiGit 是独立的第三方软件，与 GitHub, Inc. 无关联。本机保存了什么、什么时候发给谁，见<a href="${MochiGit.PRIVACY_URL}">隐私政策</a>。</div>
    </div>`;
    api('getTrendingMeta')
      .then((m) => {
        const cb = $('#t-page');
        if (!cb) return;
        cb.checked = !!m.settings.githubPage;
        cb.addEventListener('change', () => api('setTrendingSettings', { githubPage: cb.checked }).then(() => MochiGit.toast('飙升榜设置已保存'), (err) => MochiGit.toast(MochiGit.errorText(err), true)));
      })
      .catch(() => {});
    // 本地收藏：位置、插件配对码
    const showRoot = (info) => {
      const el = $('#lib-root');
      if (el) el.textContent = info.root + (info.isDefault ? '（默认）' : '');
    };
    // 手机版没有这一节（上面的模板里没画）
    if ($('#lib-choose')) {
    api('libInfo').then(showRoot, () => {});
    api('libToken').then((t) => ($('#lib-token').value = t), () => {});
    $('#lib-choose').addEventListener('click', () => api('libChooseRoot').then((r) => r && api('libInfo').then(showRoot), (err) => MochiGit.toast(MochiGit.errorText(err), true)));
    $('#lib-default').addEventListener('click', () => api('libResetRoot').then(() => api('libInfo').then(showRoot)));
    $('#lib-open').addEventListener('click', () => api('libOpenRoot').catch(() => {}));
    $('#lib-token-copy').addEventListener('click', () => api('copyText', $('#lib-token').value).then(() => MochiGit.toast('配对码已复制')));
    $('#lib-token-reset').addEventListener('click', async () => {
      const ok = await MochiGit.confirmDialog({ title: '重新生成配对码', message: '旧的配对码会立刻失效，浏览器插件要重新连接一次。', okText: '重新生成' });
      if (ok) api('libToken', true).then((t) => ($('#lib-token').value = t));
    });
    $('#lib-ext').addEventListener('click', () => MochiGit.libraryView.installExtension());
    }
    // 关闭主面板时：每次询问 / 最小化到托盘 / 退出（全局保存，点一下就生效）。Mac 上关掉窗口程序照样留在程序坞里，没有这一项
    const closeSeg = $('#close-seg') || document.createElement('div');
    const showClose = (v) => closeSeg.querySelectorAll('[data-close]').forEach((b) => b.classList.toggle('on', b.dataset.close === v));
    api('getCloseAction').then(showClose, () => showClose('tray'));
    closeSeg.addEventListener('click', (e) => {
      const b = e.target.closest('[data-close]');
      if (!b) return;
      api('setCloseAction', b.dataset.close).then(
        (v) => {
          showClose(v);
          MochiGit.toast('已保存');
        },
        (err) => MochiGit.toast(MochiGit.errorText(err), true)
      );
    });
    // 主题卡片（萌猫 / 看板娘 / 经典简约，各带浅色 / 深色小预览）+ 深浅色 + 减少动画；按全局保存，所有窗口立刻换上
    $('#appearance-box').appendChild(MochiGit.themePicker());
    let provider = s.provider;
    function showProv() {
      body.querySelectorAll('[data-prov]').forEach((b) => b.classList.toggle('on', b.dataset.prov === provider));
      $('#prov-anthropic').classList.toggle('hidden', provider !== 'anthropic');
      $('#prov-openai').classList.toggle('hidden', provider !== 'openai');
    }
    showProv();
    $('#prov-seg').addEventListener('click', (e) => {
      const b = e.target.closest('[data-prov]');
      if (b) {
        provider = b.dataset.prov;
        showProv();
      }
    });
    const msg = $('#set-msg');
    function collect(extra = {}) {
      return {
        provider,
        anthropic: { apiKey: $('#a-key').value, model: $('#a-model').value, baseURL: $('#a-base').value, compat: $('#a-compat').checked, ...(extra.anthropic || {}) },
        openai: { apiKey: $('#o-key').value, model: $('#o-model').value, baseURL: $('#o-base').value, ...(extra.openai || {}) },
      };
    }
    async function save(extra) {
      await api('saveAiSettings', collect(extra));
    }
    $('#set-save').addEventListener('click', async () => {
      try {
        await save();
        msg.className = 'result-msg ok';
        msg.textContent = '已保存';
        openSettings();
        MochiGit.toast('AI 设置已保存');
      } catch (err) {
        msg.className = 'result-msg bad';
        msg.textContent = MochiGit.errorText(err);
      }
    });
    $('#set-test').addEventListener('click', async () => {
      msg.className = 'result-msg';
      msg.textContent = '正在测试…（最多 60 秒）';
      try {
        await save();
        const r = await api('testAi');
        msg.className = 'result-msg ' + (r.ok ? 'ok' : 'bad');
        msg.textContent = r.message;
      } catch (err) {
        msg.className = 'result-msg bad';
        msg.textContent = MochiGit.errorText(err);
      }
    });
    const clearA = $('#a-clear');
    if (clearA) clearA.addEventListener('click', async () => {
      await save({ anthropic: { clearKey: true, apiKey: '' } }).catch((e) => MochiGit.toast(e.message, true));
      openSettings();
    });
    const clearO = $('#o-clear');
    if (clearO) clearO.addEventListener('click', async () => {
      await save({ openai: { clearKey: true, apiKey: '' } }).catch((e) => MochiGit.toast(e.message, true));
      openSettings();
    });
  }

  init();
})();
