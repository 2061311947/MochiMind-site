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
    starred: null,
    starredSaved: null, // 现在显示的是上次存在本机的列表：{ at, total, err } // null = 还没加载
    starredError: null,
    mine: null,
    mineError: null,
    feed: null,
    notes: [],
    spaceKind: 'all', // 动态里看什么：全部 / 新版本 / 笔记
    releases: null, // 星标仓库最近的新版本
    releasesError: null,
    shown: null, // 星标列表里现在显示着的
    spaceError: null,
    prefs: { pinned: [], muted: [], remarks: {}, lastSeen: {} },
    selectedId: null,
    notifCount: 0,
    dailyOnly: false, // 「今日星标日报」：星标列表只看今天有新动态的
  };
  let globalAi = null;
  // Mochi 账号（自愿登录，Mochi 系列通用，和 GitHub 账号分开）：只记邮箱，给底部的账号图标和设置页用
  let mochiState = { loggedIn: false, email: '', createdAt: '' };
  let updateInk = () => {};
  let options = { openIn: 'app' }; // 零散的小设置（options.js）
  let stars = null; // 星标的分组、筛选、排序、多选（star-groups.js）
  const groupOpen = JSON.parse(localStorage.getItem('mochigit.groups') || '{"own":true,"org":true,"fork":false}');

  // ---------- 初始化 ----------
  function init() {
    $('#btn-refresh').innerHTML = icons.refresh;
    $('#search-icon').innerHTML = icons.search;
    $('#subpage-back').innerHTML = icons.back;
    const toolIcons = { menu: icons.more, add: icons.starPlus, trending: icons.flame, notifications: icons.bell, ai: icons.sparkles, notes: icons.note, mochi: icons.userRound };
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
      else if (state.session.offline) reconnect(true);
      else if (state.session.user) MochiGit.openExternal(state.session.user.html_url || `https://github.com/${state.session.user.login}`);
    });
    $('#me').addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        $('#me').click();
      }
    });
    $('#daily').addEventListener('click', () => setDailyOnly(!dailyShown()));
    $('#btn-refresh').addEventListener('click', () => {
      if (state.mode === 'library') return MochiGit.libraryView.refresh();
      if (state.session.offline) reconnect(true);
      else if (state.session.loggedIn) loadAll(true);
    });
    $('#tool-row').addEventListener('click', (e) => {
      const b = e.target.closest('[data-tool]');
      if (b) onTool(b.dataset.tool, b);
    });
    $('#subpage-back').addEventListener('click', leaveSubpage);
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !$('#subpage').classList.contains('hidden') && !document.querySelector('.modal-mask')) leaveSubpage();
    });

    $('#btn-filter').innerHTML = icons.sliders;
    stars = MochiGit.createStarTools({ repos: () => state.starred || [], changed: () => state.tab === 'starred' && renderStarred(), openSubpage, markRead: (list) => markRead(list), leave: () => closeSubpage() });
    if (window.mochigit.onGroups) window.mochigit.onGroups((g) => (stars.use(g), applyPrefs(state.starred), renderCurrent()));
    bindList($('#view-starred'), () => state.starred || [], true);
    bindList($('#view-mine'), () => state.mine || [], false);
    bindSpace();

    api('getOptions').then((o) => ((options = o), state.notifCount && showTaskbar(state.notifCount)), () => {});
    window.mochigit.onOptions((o) => {
      options = o;
      showTaskbar(state.notifCount);
    });
    window.mochigit.onRateLimit(renderRate);
    window.mochigit.onPrefsChanged((prefs) => {
      state.prefs = prefs;
      applyPrefs(state.starred);
      applyPrefs(state.mine);
      renderCurrent();
    });
    window.mochigit.onSessionChanged(() => loadSession());
    // Mochi 账号：本机记着的状态（不联网）；在「Mochi 账号」窗口里登录 / 退出后会通知过来
    api('mochiStatus').then(setMochiState, () => {});
    if (window.mochigit.onMochiAccount) window.mochigit.onMochiAccount(setMochiState);
    // 别的窗口（飙升榜、仓库窗口）star / 取消 Star 之后刷新星标列表；自己刚拉过就不重复拉
    let starsTimer = null;
    window.mochigit.onStarsChanged(() => {
      const at = Date.now();
      clearTimeout(starsTimer);
      starsTimer = setTimeout(() => {
        // 这次改动之后已经拉过（在主面板里 star 的会自己拉）就不用再拉；只看「最近拉过没有」的话，连着 star 两个会漏掉第二个
        if (state.session.loggedIn && lastStarredLoad < at) loadStarred();
      }, 1200);
    });
    // 笔记变了只重新读笔记（在本机），不用去 GitHub 再拉一遍动态：写笔记时停笔就会自动存一次
    window.mochigit.onNotesChanged(async () => {
      try {
        state.notes = await api('listNotes');
      } catch {
        return;
      }
      if (state.tab === 'space') renderSpace();
    });
    // 点右上角 ×、设置是「每次询问」时，主进程让这里弹「关闭 MochiGit」
    if (window.mochigit.onCloseAsk) window.mochigit.onCloseAsk(showCloseAsk);
    // 点了系统通知：翻到通知页（手机版没有系统通知）
    if (window.mochigit.onOpenNotifications) window.mochigit.onOpenNotifications(() => (state.session.loggedIn ? onTool('notifications') : (notifWanted = true)));

    // 出错提示里的「再试一次」「改用系统代理再试」：正看着通知就重新拉通知，别的时候整个重新加载
    // （刚刚才连上的，登录状态一变 loadSession 会全部加载，不用再来一遍）
    MochiGit.onNetRetry(
      (reconnected) => {
        if (!$('#subpage').classList.contains('hidden') && $('#subpage-body [data-net]')) return openNotifications();
        if (!reconnected) loadAll(true);
      },
      { auto: false }
    );
    // 先不联网打开的：网络恢复了自己连上（刚恢复时常常还解析不了域名，等两秒），没连上的话每 3 分钟再试一次
    MochiGit.onConnecting(renderBanner);
    window.addEventListener('online', () => setTimeout(() => (state.session.offline ? reconnect() : state.starredSaved && loadStarred()), 2000));

    MochiGit.createQuick({ local: quickLocal, remote: quickRemote });
    MochiGit.mountUpdateHint($('#update-hint'));
    MochiGit.markMockMode($('#brand'), true);
    loadSession();
    if (state.mode === 'library') applyMode();
    setInterval(() => (state.session.offline ? reconnect() : state.session.loggedIn && loadNotifCount()), 3 * 60 * 1000);
    // 重新拉星标列表再算未读：只算未读的话，用的还是启动时拉到的推送时间，开着期间的新动态永远数不出来。
    // 没变化的列表 GitHub 回 304，不占次数；拉失败了就留着原来的列表
    setInterval(() => state.session.loggedIn && !state.session.offline && loadStarred(), 10 * 60 * 1000);
  }

  // 快速跳转（Ctrl+K）：本机就有的
  function quickLocal(empty) {
    const repo = (group) => (r) => ({ group, name: r.full_name, alias: r.remark || '', show: r.remark ? `${r.remark}（${r.full_name}）` : r.full_name, more: r.description, avatar: r.owner.avatar_url, run: () => api('openRepo', r.full_name, '') });
    const cmd = (name, icon, run, alias = '') => ({ group: '命令', name, icon, alias, run });
    const starred = state.starred || [];
    const cmds = [
      cmd('通知', 'bell', () => onTool('notifications')),
      cmd('等我处理', 'check', () => openNotifications('todo'), 'todo 待办 评审 review'),
      cmd('稍后看', 'clock', () => openNotifications('later'), 'later 提醒'),
      cmd('飙升榜', 'flame', openTrending, 'trending 趋势 猜你喜欢'),
      cmd('AI 助手', 'sparkles', openGlobalAi),
      cmd('星标笔记', 'note', () => openNotes()),
      cmd('今日日报', 'newspaper', () => setDailyOnly(true)),
      cmd('星标仓库的新版本', 'tag', () => (state.mode === 'library' && switchMode('github'), (state.spaceKind = 'release'), switchTab('space'), loadReleases()), 'release 发布'),
      cmd('年度回顾', 'sparkles', () => MochiGit.openYear(openSubpage), `我的 ${new Date().getFullYear()} 总结 year review`),
      cmd('整理星标分组', 'folder', () => stars.manage()),
      cmd('新建仓库', 'repo', () => openMineTool('new'), 'new repo'),
      cmd('数据总览', 'trend', () => openMineTool('stats'), '统计 访问 克隆 下载 stats'),
      ...(MochiGit.isMobile || !window.mochigit.upPick ? [] : [cmd('把文件夹传上 GitHub', 'folderPlus', () => openMineTool('upload'), 'upload 上传 git push')]),
      ...(MochiGit.isMobile ? [] : [cmd('本地收藏', 'book', () => switchMode('library'), 'library'), cmd('批注本', 'bookmark', () => MochiGit.libraryMore.openBook(openSubpage), '高亮'), cmd('阅读记录', 'clock', () => MochiGit.libraryMore.openStats(openSubpage), '时长'), cmd('收藏一个网址', 'link', () => MochiGit.libraryMore.saveUrl(), 'url arxiv doi')]),
      cmd('添加星标', 'starPlus', () => onTool('add')),
      cmd('设置', 'gear', () => openSettings(), 'settings'),
      ...(MochiGit.isMobile ? [] : [cmd('快捷键一览', 'more', () => MochiGit.showShortcuts(), 'shortcuts 键盘')]),
      cmd('主题与外观', 'sun', openAppearance, '深色 浅色 dark'),
      cmd('刷新', 'refresh', () => $('#btn-refresh').click()),
    ];
    // 什么都没打：最近有新动态的几个，加上常用命令
    if (empty) return [...MochiGit.sortRepos(starred, { pinned: state.prefs.pinned.slice() }).slice(0, 6).map(repo('星标')), ...cmds.slice(0, 7)];
    return [...starred.map(repo('星标')), ...(state.mine || []).map(repo('我的仓库')), ...(state.notes || []).filter((n) => n.fullName).map((n) => ({ group: '笔记', name: n.fullName, show: `${n.fullName} 的笔记`, more: n.md.slice(0, 80), icon: 'note', run: () => api('openRepo', n.fullName, 'settings') })), ...cmds];
  }
  async function quickRemote(text, part) {
    if (!MochiGit.isMobile) {
      const hits = await api('libSearch', text).catch(() => []);
      part((hits || []).filter((x) => x.type !== 'folder').slice(0, 6).map((x) => ({ group: '收藏', name: x.rel, show: x.title || x.name, more: x.folder || x.rel, icon: 'fileText', run: () => api('libOpen', { rel: x.rel }) })));
      // 正文里有的（读过的那些）
      const inside = await api('libSearchText', text).catch(() => null);
      if (inside && inside.hits.length) part(inside.hits.slice(0, 4).map((x) => ({ group: '收藏的正文', name: x.rel, show: x.title, more: `${x.kind === 'pdf' ? `第 ${x.page} 页：` : ''}${x.text}`, icon: 'fileText', run: () => api('libOpen', { rel: x.rel, page: x.page, find: text }) })));
    }
    if (!state.session.loggedIn || state.session.offline) return [];
    const found = await api('searchRepos', text);
    return found.map((r) => ({ group: 'GitHub 上的仓库', name: r.full_name, more: `★ ${MochiGit.fmtNum(r.stargazers_count)}　${r.description}`, avatar: r.owner.avatar_url, once: true, run: () => api('openRepo', r.full_name, 'readme') }));
  }

  // 先不联网打开的：再连一次 GitHub。连上了主进程会通知登录状态变了，loadSession 重新加载全部。manual：没连上时说一声原因
  function reconnect(manual) {
    return MochiGit.reconnect().catch((err) => manual && MochiGit.toast(MochiGit.errorText(err), true));
  }

  async function loadSession() {
    notifBase = null; // 登录 / 换账号 / 登录失效后：下一个未读数重新当起点，不算新通知
    try {
      state.session = await api('getSession');
      warnToken(state.session);
    } catch (err) {
      state.session = { loggedIn: false };
      MochiGit.toast(MochiGit.errorText(err), true);
    }
    renderBanner();
    if (state.session.rates) renderRate(state.session.rates);
    if (state.session.loggedIn) {
      if (state.session.offline) $('#rate-line').textContent = '还没连上 GitHub';
      loadAll(false);
      if (notifWanted) onTool('notifications');
      notifWanted = false;
    } else {
      state.starred = state.starredSaved = state.mine = state.feed = state.releases = null;
      state.dailyOnly = false;
      renderCurrent();
      $('#rate-line').textContent = state.session.expired ? 'GitHub 登录已失效，请重新登录' : '没有登录 GitHub 账号';
    }
  }

  function loadAll(force) {
    api('getPrefs').then((p) => (state.prefs = p)).catch(() => {});
    stars.load();
    loadStarred(force);
    if (state.tab === 'mine' || force) loadMine(force);
    if (force) state.releases = null;
    if (state.tab === 'space') {
      loadSpace();
      if (state.spaceKind === 'release') loadReleases(force);
    } else if (force) state.feed = null; // 下次切到「动态」再拉
    loadNotifCount();
  }

  // 刷新失败时屏幕上已经有的列表留着，点了刷新的说一声就行（断网、限流时不能把列表清空）。
  // 返回要整页显示的错误：第一次就没拿到，或者登录失效要重新登录
  function refreshFailed(err, old, manual) {
    if (!old || err.code === 'auth') return err;
    if (manual) MochiGit.toast(MochiGit.errorText(err), true);
    return null;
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

  // 列表现在是不是正显示着「今日日报」（切到本地收藏时它不在屏幕上，不算）
  const dailyShown = () => state.dailyOnly && state.mode === 'github' && state.tab === 'starred';

  let lastBannerHtml = '';
  function setBannerHtml(box, html) {
    // 搜索时每敲一个字都会重画列表，个人卡片没变就不动它（免得头像图片重新解码闪一下）
    if (html !== lastBannerHtml) box.innerHTML = lastBannerHtml = html;
  }
  function renderBanner() {
    const box = $('#me');
    const u = state.session.user;
    if (state.session.offline) {
      box.title = '重新连接 GitHub';
      setBannerHtml(box, `<span class="me-avatar">${MochiGit.avatar(u.avatar_url, u.login)}</span>
        <div class="me-text">
          <div class="me-name">${esc(u.name || u.login)}${u.name ? `<span class="login">@${esc(u.login)}</span>` : ''}</div>
          <div class="me-stats">${MochiGit.isConnecting() ? '正在连接 GitHub…' : '没连上 GitHub，点这里重连'}</div>
        </div>`);
    } else if (state.session.loggedIn && u) {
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
      box.title = '登录 GitHub 账号';
      setBannerHtml(box, `<span class="me-avatar">${MochiGit.letterAvatar('?', 'avatar')}</span>
        <div class="me-text">
          <div class="me-name">登录 GitHub 账号</div>
          <div class="me-stats">${state.session.expired ? '登录已失效，点这里重新登录' : '点这里打开登录界面'}</div>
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
    btn.classList.toggle('on', dailyShown());
    btn.title = count ? `今日星标日报：${count} 个星标仓库今天有新动态，点一下只看它们` : '今日星标日报：今天星标仓库还没有新动态';
    btn.setAttribute('aria-pressed', String(dailyShown()));
  }

  function setDailyOnly(on) {
    state.dailyOnly = on;
    if (state.mode === 'library') switchMode('github'); // 日报在 GitHub 那边，不切过去会和收藏列表叠在一起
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
      stars.endPick();
      stars.renderChips(false);
      ['starred', 'mine', 'space'].forEach((t) => $('#view-' + t).classList.add('hidden'));
      $('#view-library').classList.remove('hidden');
      $('#search').placeholder = '搜索收藏：标题、网址、标签、备注';
      MochiGit.libraryView.search('');
      MochiGit.libraryView.show();
      renderDaily();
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
    if (state.mode === 'library') return switchMode('github'); // 这几页在 GitHub 那边：先从收藏切过去（它会再叫一次这里），不然两边的列表叠在一起
    document.querySelectorAll('.tab').forEach((t) => {
      t.classList.toggle('active', t.dataset.tab === tab);
      t.setAttribute('aria-selected', String(t.dataset.tab === tab));
    });
    updateInk();
    ['starred', 'mine', 'space'].forEach((t) => $('#view-' + t).classList.toggle('hidden', t !== tab));
    if (tab !== 'starred') {
      stars.endPick();
      stars.renderChips(false);
    }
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
    if (state.session.offline && err.code === 'network') {
      const usable = `${MochiGit.isMobile ? '「动态」里的笔记照常能看能改' : '本地收藏和笔记照常能用'}${state.starredSaved ? '，「星标」里是上次的列表' : ''}。`;
      return MochiGit.errorView(err, `<div class="net-off">${usable}</div>`);
    }
    return MochiGit.errorView(err, needLogin ? '<br><br><button class="btn small" data-act="login">重新登录 GitHub</button>' : '');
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
      const only = stars.isOnly(r.id); // 只提醒新版本的：提交不算
      r.unread = seen ? (only ? seen.releases || 0 : seen.unread || 0) : null;
      r.latestHeadline = seen && !only ? seen.latestHeadline || '' : '';
      r.latestRelease = seen ? seen.latestRelease || '' : '';
    }
  }

  let lastStarredLoad = 0;
  async function loadStarred(manual) {
    lastStarredLoad = Date.now();
    if (!state.starred) $('#view-starred').innerHTML = MochiGit.skeleton('正在加载星标仓库…', { rows: 7 });
    try {
      state.starred = await api('listStarred');
      state.starredError = state.starredSaved = null;
    } catch (err) {
      state.starredError = refreshFailed(err, state.starred, manual);
      if (state.starredSaved) state.starredSaved.err = err;
      else if (!state.starred && MochiGit.TEMPORARY.has(err.code)) await useSavedStarred(err);
    }
    renderStarred();
    if (!state.starredError && !state.starredSaved) refreshUnread();
  }

  // 打开以后一次都没拉到、又只是现在连不上：先看上次存在本机的列表。err：这次为什么没拉到
  async function useSavedStarred(err) {
    const me = state.session.user && state.session.user.login;
    const saved = await api('savedStarred').catch(() => null);
    const now = state.session.loggedIn && state.session.user && state.session.user.login;
    if (!saved || state.starred || now !== me) return; // 从来没存过；等的时候已经拉到了、退出登录了
    state.starred = saved.repos;
    state.starredSaved = { at: saved.at, total: saved.total, err };
    state.starredError = null;
  }
  // 列表上面的一条：为什么是旧的、什么时候的、能做什么
  function savedBarHtml({ at, total, err }) {
    const n = state.starred.length;
    return `<div class="saved-bar"><div>${esc(MochiGit.errorText(err))}</div><div>先看 <b>${esc(MochiGit.chatTime(at))}</b> 存下的列表${total > n ? `（最近 star 的 ${n} 个，一共 ${total} 个）` : ''}，新动态连上以后才更新。</div>${MochiGit.netActs(err)}</div>`;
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
    return [r.full_name, r.description, MochiGit.zhText(r.description), r.remark].some((s) => String(s || '').toLowerCase().includes(state.search));
  }

  // 摘要：小色点 + 类型词 + 内容。免打扰的只用灰色，不显示数字
  function kindHtml(cls, word) {
    return `<span class="kind ${cls}"><i></i>${word}</span>`;
  }
  const zhSpan = (raw) => `<span${MochiGit.zhAttr(raw)}>${esc(MochiGit.zhText(raw))}</span>`; // 开了「简介显示中文」就换成译文
  function summaryOf(r) {
    if (r.latestRelease) return kindHtml(r.muted ? 'k-muted' : 'k-release', '发布') + esc(r.latestRelease);
    if (r.unread > 0 && r.latestHeadline) return kindHtml(r.muted ? 'k-muted' : 'k-commit', '提交') + zhSpan(r.latestHeadline);
    if (r.description) return zhSpan(r.description);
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
    const picking = opts.starred && stars.picking();
    if (picking) cls.push('picking');
    if (picking ? stars.isPicked(r) : state.selectedId === r.id) cls.push('selected');
    return `<div class="${cls.join(' ')}" data-id="${esc(r.id)}" tabindex="${state.selectedId === r.id ? '0' : '-1'}" title="${esc(r.full_name)}${r.description ? '\n' + esc(r.description) : ''}">
      ${picking ? `<span class="pick" aria-hidden="true">${stars.isPicked(r) ? icons.check : ''}</span>` : ''}${MochiGit.avatar(r.owner.avatar_url, r.owner.login)}
      <div class="item-mid">
        <div class="item-top"><div class="item-name">${name}</div><span class="item-time">${esc(MochiGit.listTime(r.pushed_at))}</span></div>
        <div class="item-bottom"><div class="item-sub">${opts.starred ? summaryOf(r) : r.description ? zhSpan(r.description) : r.private ? '私有仓库' : '没有描述'}</div>${right}</div>
      </div>
    </div>`;
  }

  function renderStarred() {
    const view = $('#view-starred');
    renderCounts();
    renderBanner();
    stars.renderChips(state.mode === 'github' && state.tab === 'starred' && !!state.starred && state.session.loggedIn);
    if (!state.session.loggedIn) return (view.innerHTML = notLoggedInHtml('你 star 过的仓库'));
    if (state.starredError) return (view.innerHTML = errorHtml(state.starredError));
    if (!state.starred) return;
    const today = todayRepos();
    // 搜索和「今日日报」看的是全部，不受分组、筛选影响
    const base = state.dailyOnly ? today : state.search ? state.starred : stars.filter(state.starred);
    const filtered = base.filter(matches);
    // 默认的排序规则在 sort.js 里（MochiGit.sortRepos）
    const sorted = stars.sort(filtered, { pinned: state.prefs.pinned.slice() });
    const saved = state.starredSaved ? savedBarHtml(state.starredSaved) : '';
    const bar = saved + (state.dailyOnly
      ? `<div class="daily-bar">${icons.newspaper}<span><b>${today.length}</b> 个仓库今天有新动态</span>${today.length ? '<button class="btn small ghost" data-act="read-today" title="把今天有新动态的这些都标为已读">标为已读</button>' : ''}<button class="btn small ghost" data-act="all">看全部</button></div>`
      : '');
    const tools = state.dailyOnly || state.search ? (stars.picking() ? stars.barHtml(sorted.length) : '') : stars.barHtml(sorted.length);
    if (!sorted.length) {
      let empty;
      if (state.search) empty = MochiGit.emptyHtml('没有匹配的仓库', 'search');
      else if (state.dailyOnly) empty = MochiGit.emptyHtml('今天星标仓库还没有新动态', 'newspaper');
      else if (state.starred.length && stars.active()) empty = MochiGit.emptyHtml(stars.emptyText(), 'folder');
      else empty = MochiGit.emptyHtml('还没有 star 过仓库<br>点底部的「添加星标」试试', 'star');
      view.innerHTML = tools + bar + empty;
      return;
    }
    state.shown = sorted;
    view.innerHTML = tools + bar + sorted.map((r) => itemHtml(r, { starred: true })).join('');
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
  async function loadMine(manual) {
    if (!state.mine) $('#view-mine').innerHTML = MochiGit.skeleton('正在加载你的仓库…', { rows: 6 });
    try {
      state.mine = await api('listMyRepos');
      state.mineError = null;
    } catch (err) {
      state.mineError = refreshFailed(err, state.mine, manual);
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
    if (state.search && !list.length) html = MochiGit.emptyHtml('没有匹配的仓库', 'search');
    const bar = state.search || state.session.offline ? '' : `<div class="mine-bar"><button class="btn small" data-mine="new">${icons.repo}新建仓库</button>${window.mochigit.upPick && !MochiGit.isMobile ? `<button class="btn small" data-mine="upload" title="不用装 git，把电脑上的项目文件夹传到 GitHub">${icons.folderPlus}把文件夹传上去</button>` : ''}<button class="btn small" data-mine="stats" title="自己的仓库有多少人看、克隆、下载">${icons.trend}数据总览</button></div>`;
    view.innerHTML = bar + (html || MochiGit.emptyHtml('还没有仓库', 'folder'));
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

  // 新建仓库、把文件夹传上去（upload.js）
  function openMineTool(what) {
    const body = openSubpage({ new: '新建仓库', stats: '数据总览' }[what] || '把文件夹传上 GitHub');
    if (what === 'stats') return MochiGit.myStatsPage(body, { open: openRepo });
    const done = (full) => {
      loadMine().catch(() => {});
      if (full) openRepo(full, 'files');
    };
    if (what === 'new') MochiGit.newRepoForm(body, { done: (full) => ($('#subpage-back').click(), done(full)) });
    else MochiGit.uploadPage(body, { done, repos: () => (state.mine || []).filter((r) => r.group !== 'fork' && !r.archived).map((r) => r.full_name) });
  }

  // Token 快到期了：一天说一次。到期以后要重新登录，提前换一个就不会断
  function warnToken(s) {
    const left = s && s.loggedIn && s.tokenExpires ? Date.parse(s.tokenExpires) - Date.now() : Infinity;
    const today = new Date().toDateString();
    if (left > 7 * 86400000 || left < 0 || localStorage.getItem('mochigit.tokenWarned') === today) return;
    localStorage.setItem('mochigit.tokenWarned', today);
    const days = Math.floor(left / 86400000);
    MochiGit.toast(`登录用的 GitHub Token ${days ? `还有 ${days} 天` : '今天'}到期，到期后要重新登录`, true, { label: '去换一个', run: () => MochiGit.openExternal('https://github.com/settings/tokens') });
  }

  // ---------- 列表交互（点击 / 双击 / 右键） ----------
  function bindList(view, getList, isStarred) {
    view.addEventListener('click', (e) => {
      if (e.target.closest('[data-act="login"]')) return openLogin();
      const mine = e.target.closest('[data-mine]');
      if (mine) return openMineTool(mine.dataset.mine);
      if (e.target.closest('[data-act="all"]')) return setDailyOnly(false);
      if (e.target.closest('[data-act="read-today"]')) return markRead(todayRepos());
      const star = e.target.closest('[data-star]');
      if (star) return stars.act(star.dataset.star, state.shown || [], star);
      const head = e.target.closest('.group-head');
      if (head) {
        if (state.search) return; // 搜索时分组都是展开的，这时点标题不能偷偷改掉平时的折叠
        groupOpen[head.dataset.group] = !groupOpen[head.dataset.group];
        localStorage.setItem('mochigit.groups', JSON.stringify(groupOpen));
        return renderMine();
      }
      const item = e.target.closest('.item');
      if (!item) return;
      if (isStarred && stars.picking()) {
        const top = view.scrollTop;
        stars.toggle(item.dataset.id);
        view.scrollTop = top;
        return;
      }
      state.selectedId = item.dataset.id;
      view.querySelectorAll('.item.selected').forEach((x) => x.classList.remove('selected'));
      item.classList.add('selected');
      setTabStop(view, item);
      // 手机上点一下就打开（只选中的话看着像没反应）；电脑上双击
      const repo = MochiGit.isMobile && getList().find((r) => r.id === item.dataset.id);
      if (repo) openRepo(repo.full_name);
    });
    view.addEventListener('dblclick', (e) => {
      const item = !MochiGit.isMobile && e.target.closest('.item');
      if (!item || (isStarred && stars.picking())) return;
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
        const all = unreadRepos();
        if (all.includes(repo)) menu.push({ label: '标为已读', action: () => markRead([repo]) });
        if (all.length > 1) menu.push({ label: `全部标为已读（${all.length} 个仓库）`, action: () => markRead(all) });
        menu.push(
          { label: repo.pinned ? '取消置顶' : '置顶', action: () => togglePin(repo) },
          { label: repo.muted ? '取消免打扰' : '消息免打扰（不再显示未读数）', action: () => toggleMute(repo) },
          { label: '设置备注名', action: () => editRemark(repo) },
          'sep',
          ...stars.menu(repo)
        );
      }
      menu.push('sep', { label: '稍后看…', action: () => MochiGit.laterMenu(e.clientX, e.clientY, { full: repo.full_name, tab: 'readme', title: repo.remark || repo.full_name }) }, { label: '在浏览器打开', action: () => MochiGit.openExternal(repo.html_url) });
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

  // 右边有「+N」的
  const unreadRepos = () => (state.starred || []).filter((r) => !r.muted && r.unread > 0);
  // 新动态标为已读：右键一个或全部，还有「今日日报」上的按钮。点错了能撤销
  async function markRead(repos) {
    const apply = async (call) => {
      try {
        state.prefs = await call;
        applyPrefs(state.starred);
        renderCurrent();
        return true;
      } catch (err) {
        MochiGit.toast(MochiGit.errorText(err), true);
        return false;
      }
    };
    if (!(await apply(api('markRead', repos.map((r) => r.id))))) return;
    MochiGit.toast(repos.length > 1 ? `${repos.length} 个仓库标为已读了` : '标为已读了', false, { label: '撤销', run: () => apply(api('undoRead')) });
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
    let list = entries.filter((e) => !state.search || e.text.toLowerCase().includes(state.search)).sort((a, b) => (a.time < b.time ? 1 : -1));
    const kinds = [['all', '全部'], ['release', '新版本'], ['note', '笔记']];
    const kindBar = `<div class="space-kinds" role="tablist">${kinds.map(([k, t]) => `<button class="chip ${state.spaceKind === k ? 'on' : ''}" data-kind="${k}" role="tab" aria-selected="${state.spaceKind === k}">${t}</button>`).join('')}</div>`;
    if (state.spaceKind === 'release') return (view.innerHTML = kindBar + releasesHtml());
    if (state.spaceKind === 'note') list = list.filter((e) => e.kind === 'note');
    let html = kindBar;
    if (state.spaceKind === 'note' || !(state.notes || []).length) html += `<div class="space-compose">${icons.note.replace('<svg', '<svg width="15" height="15"')}<span>在仓库窗口「设置」里给仓库写星标笔记，会出现在这里，像一条条思考随笔。</span></div>`;
    if (state.spaceError && state.spaceKind === 'all') html += errorHtml(state.spaceError);
    if (!list.length && !state.spaceError) html += state.feed ? MochiGit.emptyHtml(state.search ? '没有匹配的动态' : state.spaceKind === 'note' ? '还没有笔记' : '还没有动态', 'inbox') : MochiGit.skeleton('加载中…', { rows: 4 });
    html += list
      .map((e) => {
        if (e.kind === 'note' && e.data.kind === 'board') {
          const n = e.data;
          return `<div class="feed-item">${MochiGit.avatar(me.avatar_url, me.login, 'sm')}
            <div class="feed-main">
              <div class="feed-line"><span class="note-tag">榜单</span><b>我</b> 存了一份 <span class="repo-link" data-board="${esc(n.id)}" tabindex="0" role="link">${esc(n.title)}</span></div>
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
        return `<div class="feed-item"><span class="feed-face" data-person="${esc(f.actor.login)}">${MochiGit.avatar(f.actor.avatar_url, f.actor.login, 'sm')}</span>
          <div class="feed-main">
            <div class="feed-line"><b class="feed-who" data-person="${esc(f.actor.login)}">${esc(f.actor.login)}</b> ${esc(f.text)} <span class="repo-link" data-repo="${esc(f.repo)}" tabindex="0" role="link">${esc(f.repo)}</span></div>
            <div class="feed-time">${esc(MochiGit.chatTime(f.time))}</div>
          </div></div>`;
      })
      .join('');
    view.innerHTML = html;
  }

  // 「新版本」：星标仓库最近发布了什么
  async function loadReleases(fresh) {
    state.releasesError = null;
    if (fresh || !state.releases) state.releases = null;
    renderSpace();
    try {
      state.releases = await api('listNewReleases', !!fresh);
    } catch (err) {
      state.releasesError = err;
    }
    if (state.tab === 'space') renderSpace();
  }
  function releasesHtml() {
    if (state.releasesError) return errorHtml(state.releasesError);
    if (!state.releases) return MochiGit.skeleton('正在看星标仓库都发布了什么…', { rows: 5 });
    const list = state.releases.filter((r) => !state.search || `${r.full_name} ${r.name} ${r.tag}`.toLowerCase().includes(state.search));
    if (!list.length) return MochiGit.emptyHtml(state.search ? '没有匹配的版本' : '星标的仓库还没有发布过版本', 'tag');
    let last = '';
    return list
      .map((r) => {
        const d = new Date(r.time);
        const days = (Date.now() - d) / 86400000;
        const when = days < 1 ? '最近一天' : days < 7 ? '这一周' : days < 31 ? '这个月' : `${d.getFullYear()} 年 ${d.getMonth() + 1} 月`;
        const head = when === last ? '' : `<div class="rel-when">${when}</div>`;
        last = when;
        return `${head}<div class="rel-item" data-release="${esc(r.full_name)}" tabindex="0" role="button" title="${esc(r.full_name)}\n${esc(r.name)}">${MochiGit.avatar(r.avatar_url, r.full_name.split('/')[0])}<div class="item-mid"><div class="item-top"><div class="item-name">${esc(r.full_name.split('/')[1])}</div><span class="item-time">${esc(MochiGit.listTime(r.time))}</span></div><div class="item-bottom"><div class="item-sub">${kindHtml('k-release', r.prerelease ? '预发布' : '发布')}${esc(r.name === r.tag || r.name.includes(r.tag) ? r.name : `${r.tag} · ${r.name}`)}</div></div></div></div>`;
      })
      .join('');
  }

  function bindSpace() {
    $('#view-space').addEventListener('click', (e) => {
      if (e.target.closest('[data-act="login"]')) return openLogin();
      const kind = e.target.closest('[data-kind]');
      if (kind) {
        state.spaceKind = kind.dataset.kind;
        if (state.spaceKind === 'release' && !state.releases) return loadReleases();
        return renderSpace();
      }
      const rel = e.target.closest('[data-release]');
      if (rel) return openRepo(rel.dataset.release, 'releases');
      const board = e.target.closest('[data-board]');
      if (board) return e.target.closest('a') ? undefined : openBoard((state.notes || []).find((n) => n.id === board.dataset.board));
      const link = e.target.closest('.repo-link');
      if (link) return openRepo(link.dataset.repo);
      const who = e.target.closest('[data-person]');
      if (who) return MochiGit.showPerson(who.dataset.person, who);
      const note = e.target.closest('.note-card');
      if (note && !e.target.closest('a')) openRepo(note.dataset.note, 'settings');
    });
    $('#view-space').addEventListener('keydown', linkKey);
  }
  // 键盘：仓库名 / 榜单名上按 Enter 和点一下一样
  function linkKey(e) {
    if (e.key !== 'Enter' || !e.target.matches || !e.target.matches('.repo-link, .rel-item')) return;
    e.preventDefault();
    e.target.click();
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

  // ---------- Mochi 账号 ----------
  function openMochiAccount() {
    api('openMochiAccount').catch((err) => MochiGit.toast(MochiGit.errorText(err), true));
  }
  function setMochiState(st) {
    mochiState = st && st.loggedIn ? { loggedIn: true, email: st.email || '', createdAt: st.createdAt || '' } : { loggedIn: false, email: '', createdAt: '' };
    const b = $('#mochi-btn');
    if (b) {
      b.classList.toggle('mochi-on', mochiState.loggedIn);
      b.title = mochiState.loggedIn ? `Mochi 账号：${mochiState.email}` : 'Mochi 账号（没登录，不登录也能用全部功能）';
    }
    renderMochiSettings();
  }
  function renderMochiSettings() {
    const el = $('#mochi-set-status');
    const btn = $('#mochi-set-open');
    if (!el || !btn) return;
    el.textContent = mochiState.loggedIn ? `已登录：${mochiState.email}` : '没有登录 Mochi 账号。';
    btn.textContent = mochiState.loggedIn ? '管理 Mochi 账号' : '登录 Mochi 账号';
  }

  function onTool(tool, btn) {
    if (tool === 'menu') return openMenu(btn);
    if (tool === 'mochi') return openMochiAccount(); // 和 GitHub 登录无关，没登录 GitHub 也能打开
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
      ...(state.session.loggedIn && !state.session.offline && [0, 11].includes(new Date().getMonth()) ? [{ label: `我的 ${new Date().getMonth() ? new Date().getFullYear() : new Date().getFullYear() - 1} 年`, action: () => MochiGit.openYear(openSubpage) }] : []), // 十二月和一月才放在菜单里，平时从 Ctrl+K 找
      { label: '设置', action: openSettings },
      { label: '主题与外观', action: openAppearance },
      ...(MochiGit.isMobile ? [] : [{ label: '快捷键（?）', action: MochiGit.showShortcuts }]),
      { label: '关于 MochiGit', action: showAbout },
      'sep',
      { label: mochiState.loggedIn ? 'Mochi 账号…' : '登录 Mochi 账号…', action: openMochiAccount },
      { label: state.session.loggedIn ? '切换 GitHub 账号' : '登录 GitHub 账号', action: openLogin },
    ];
    if (state.session.loggedIn) items.push({ label: '退出 GitHub 账号', danger: true, action: logout });
    // 菜单在按钮上方弹出：每项 32px、分隔线 9px、上下内边距和边框 10px
    const h = items.filter((x) => x !== 'sep').length * 32 + 9 + 10;
    MochiGit.contextMenu(r.left, r.top - h - 4, items, btn);
  }

  // 退出登录 / 切换账号：主进程关掉主面板、仓库窗口、飙升榜窗口，回到登录窗口（记住的账号保留）
  async function logout() {
    const ok = await MochiGit.confirmDialog({
      title: '退出 GitHub 账号',
      message: '退出后回到登录窗口，这个 GitHub 账号下次启动不再自动登录。Mochi 账号不受影响。\n置顶、备注、笔记、AI 对话记录按账号分开存在本机：下次用这个账号登录还在，别的账号看不到。',
      okText: '退出 GitHub 账号',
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

  // 点了 ×：最小化到托盘（后台继续运行）还是退出，画面在 close-ask.js。msg：{ now 现在在忙什么, toward 托盘在哪个方向 }
  // 画面出了错弹不出来：告诉主进程，由它用系统弹窗问，不能让窗口关不掉
  let closeAskOpen = false;
  async function showCloseAsk(msg) {
    // 先回话「弹出来了」：主进程等不到回话就当页面卡死，改用系统弹窗问，再点一次 × 直接关
    api('closeAskShown').catch(() => {});
    if (closeAskOpen) return;
    closeAskOpen = true;
    try {
      const { choice, remember } = await MochiGit.closeAsk(msg.now, msg.toward);
      closeAskOpen = false;
      await api('closeChoice', choice, remember).catch((err) => MochiGit.toast(MochiGit.errorText(err), true));
    } catch (err) {
      closeAskOpen = false;
      api('closeAskShown', err.stack || String(err)).catch(() => {});
    }
  }

  function showAbout() {
    const mask = document.createElement('div');
    mask.className = 'modal-mask';
    mask.innerHTML = `<div class="modal about" role="dialog" aria-label="关于 MochiGit">
      <div class="about-head"><img class="about-logo" src="../../assets/logo.svg" alt="" draggable="false">
        <div><div class="about-name">MochiGit</div><div class="about-ver"></div></div></div>
      <div class="modal-body">把 GitHub 当成聊天软件来用：星标仓库是会话，仓库动态是群聊，右边一直挂着 AI 助手。\n\n数据来自 GitHub（官方 API 和公开的 github.com/trending 网页）。token 和 API Key 只保存在本机（系统加密），只发给 GitHub 和你选择的 AI 服务。\n\n启动时和之后每 6 小时，MochiGit 会从 mochimind.cc 读一次公开的版本号文件（不带账号、token 或任何个人信息），有新版本时在主面板底部提示一句，版本太旧时要先更新。Mochi 账号可以自愿登录，不登录也能用全部功能；没登录时不会联系账号服务器。\n\nMochiGit 是独立的第三方软件，与 GitHub, Inc. 无关联。\n<a href="${MochiGit.PRIVACY_URL}">隐私政策</a></div>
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
    MochiGit.onMaskClick(mask, close);
    mask.addEventListener('click', (e) => e.target.dataset && e.target.dataset.act && close());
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
  let notifWanted = false; // 点了系统通知，但登录状态还没读到：读到了再翻到通知页
  let notifEdits = 0; // 在通知页标过几次已读
  async function loadNotifCount() {
    const who = (state.session.user && state.session.user.login) || '';
    const edits = notifEdits;
    let fresh = true;
    try {
      const list = await api('listNotifications');
      if (edits !== notifEdits) return; // 刚标了已读，这份是标之前的：角标已经改好了
      state.notifCount = list.filter((n) => n.unread).length;
    } catch (err) {
      if (err.code === 'network' || err.code === 'rate') return; // 断网、限流：角标照旧，不能当成「没有未读」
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
    b.textContent = count >= 50 ? '50+' : String(count); // 一次最多拿到 50 条，满了就是「50 条以上」
    b.classList.toggle('hidden', !count);
    showTaskbar(count);
  }
  // 任务栏图标上的未读数（设置里开了才有）：画一个 32×32 的小圆，主进程贴上去
  let taskbarCount = 0;
  function showTaskbar(count) {
    if (MochiGit.isMobile || (!options.badge && !taskbarCount)) return;
    const n = options.badge ? count : 0;
    taskbarCount = n;
    let image = '';
    if (n && !MochiGit.isMac) {
      const c = document.createElement('canvas');
      c.width = c.height = 32;
      const g = c.getContext('2d');
      g.fillStyle = '#d5304f';
      g.beginPath();
      g.arc(16, 16, 16, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = '#fff';
      g.font = `700 ${n > 9 ? 17 : 22}px "Segoe UI", sans-serif`;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(n > 99 ? '99' : String(n), 16, 17);
      image = c.toDataURL('image/png');
    }
    api('setBadge', n, image).catch(() => {});
  }
  // 重新拉一次未读通知数（模拟模式的测试用它触发小邮差送信）
  MochiGit.refreshNotifCount = () => (state.session.loggedIn ? loadNotifCount() : Promise.resolve());

  // ---------- 子页面 ----------
  // opts.back：从另一个子页面里点进来的，「返回」时做什么（回到那一页）；不写就是关掉子页面
  function openSubpage(title, opts = {}) {
    $('#subpage-title').textContent = title;
    subpageBack = opts.back || null;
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
    }
    if (!sub.contains(document.activeElement)) $('#subpage-back').focus({ preventScroll: true }); // 换页时焦点原来在换掉的内容里，也放到「返回」上
    return body;
  }
  MochiGit.openSubpage = openSubpage; // 收藏页的「批注本」「阅读记录」也用
  let subpageBack = null;
  function leaveSubpage() {
    if (subpageBack) subpageBack();
    else closeSubpage();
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
        <div class="desc">${r.description ? zhSpan(r.description) : '没有描述'}</div>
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
      <div class="help">star 之后它会出现在「星标」列表里，${MochiGit.isMobile ? '点一下' : '双击'}就能打开它的群聊。</div>
      <div id="add-result"></div>
    </div>`;
    const input = $('#add-input');
    const result = $('#add-result');
    bindRepoCards(result);
    input.focus();
    async function go() {
      const v = input.value.trim();
      if (!v || $('#add-btn').disabled) return;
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
    input.addEventListener('keydown', (e) => e.key === 'Enter' && !e.isComposing && go());
  }

  const NOTIF_TYPE = { Issue: 'Issue', PullRequest: 'PR', Release: '发布', Discussion: '讨论', Commit: '提交', CheckSuite: 'CI' };
  const NOTIF_PAGE = 50; // 一次最多拿到 50 条，满了说明可能还有没显示出来的
  // 通知页上面三个标签：通知、等我处理、稍后看
  let notifTab = 'notif';
  function openNotifications(tab) {
    if (typeof tab === 'string') notifTab = tab;
    const page = openSubpage('通知');
    page.innerHTML = `<div class="notif-tabs seg" role="tablist">${[['notif', '通知'], ['todo', '等我处理'], ['later', '稍后看']].map(([k, t]) => `<button role="tab" data-nt="${k}">${t}</button>`).join('')}</div><div class="notif-pane"></div>`;
    const draw = () => {
      page.querySelectorAll('[data-nt]').forEach((b) => {
        b.classList.toggle('on', b.dataset.nt === notifTab);
        b.setAttribute('aria-selected', String(b.dataset.nt === notifTab));
      });
      const pane = page.querySelector('.notif-pane').cloneNode(false); // 换一个新的，前一个标签上的监听一起丢掉
      page.querySelector('.notif-pane').replaceWith(pane);
      ({ todo: drawTodo, later: drawLater }[notifTab] || drawNotifications)(pane);
    };
    page.querySelector('.notif-tabs').addEventListener('click', (e) => {
      const b = e.target.closest('[data-nt]');
      if (!b || b.dataset.nt === notifTab) return;
      notifTab = b.dataset.nt;
      draw();
    });
    draw();
  }

  const goThread = (full, tab, url, e) => {
    if (options.openIn !== 'app' || (e && (e.ctrlKey || e.metaKey))) return MochiGit.openExternal(url);
    openRepo(full, tab);
  };
  async function drawTodo(pane) {
    pane.innerHTML = MochiGit.skeleton('正在看有什么等你处理…', { rows: 6 });
    let r;
    try {
      r = await api('getTodo');
    } catch (err) {
      pane.innerHTML = errorHtml(err);
      return;
    }
    if (!r.groups.length) return void (pane.innerHTML = MochiGit.emptyHtml('没有等你处理的，也没有还开着的 PR 和 Issue', 'check'));
    const flat = r.groups.flatMap((g) => g.items);
    pane.innerHTML = r.groups
      .map((g) => `<div class="todo-h">${esc(g.name)}<span>${g.total > g.items.length ? `${g.items.length} / ${g.total}` : g.items.length}</span></div>${g.items
        .map((x) => `<div class="notif-item" tabindex="0" role="button" data-i="${flat.indexOf(x)}">${MochiGit.avatar(x.user.avatar_url, x.user.login, 'sm')}<div class="mid"><div class="t">${zhSpan(x.title)}</div>
          <div class="m">${x.stage ? `<span class="todo-s ${x.tone}">${esc(x.stage)}</span> · ` : ''}${esc(x.full)} #${x.number} · ${esc(MochiGit.relTime(x.time))}${x.comments ? ` · ${x.comments} 条评论` : ''}</div></div></div>`)
        .join('')}`)
      .join('');
    const pick = (e) => {
      const el = e.target.closest('.notif-item');
      return el && flat[Number(el.dataset.i)];
    };
    pane.addEventListener('click', (e) => {
      const x = pick(e);
      if (x) goThread(x.full, `thread:${x.number}`, x.url, e);
    });
    pane.addEventListener('keydown', (e) => {
      const x = e.key === 'Enter' && pick(e);
      if (x) goThread(x.full, `thread:${x.number}`, x.url, e);
    });
    pane.addEventListener('contextmenu', (e) => {
      const x = pick(e);
      if (!x) return;
      e.preventDefault();
      MochiGit.laterMenu(e.clientX, e.clientY, { full: x.full, tab: `thread:${x.number}`, title: x.title });
    });
  }

  const TAB_WORD = { thread: '讨论', disc: '讨论', commit: '提交', run: '构建', cmp: '比较', releases: '发布', readme: '仓库' };
  async function drawLater(pane) {
    const draw = (list) => {
      if (!pane.isConnected) return;
      const now = Date.now();
      pane.innerHTML = list.length
        ? list.map((x, i) => {
            const at = x.remindAt ? Date.parse(x.remindAt) : 0;
            const word = TAB_WORD[x.tab.split(':')[0]] || '仓库';
            return `<div class="notif-item later" tabindex="0" role="button" data-i="${i}">${MochiGit.avatar('', x.full, 'sm')}<div class="mid"><div class="t">${zhSpan(x.title)}</div>
              <div class="m">${at ? `<span class="todo-s ${at <= now ? 'bad' : 'go'}">${icons.clock}${at <= now ? '到时间了' : esc(MochiGit.chatTime(x.remindAt))}</span> · ` : ''}${word} · ${esc(x.full)}${x.tab.startsWith('thread:') ? ` #${esc(x.tab.slice(7))}` : ''} · ${esc(MochiGit.relTime(x.at))}放进来的</div></div>
              <button class="icon-btn" data-time title="改提醒时间" aria-label="改提醒时间">${icons.clock}</button><button class="icon-btn" data-done title="看过了，拿走" aria-label="看过了：${esc(x.title)}">${icons.check}</button></div>`;
          }).join('')
        : MochiGit.emptyHtml('还没有放东西进来。看到想以后再看的讨论、提交、仓库，点上面的时钟，或者右键选「稍后看」，还能定时间提醒', 'clock');
      pane.list = list;
    };
    const load = async () => {
      try {
        draw(await api('listLater'));
      } catch (err) {
        pane.innerHTML = errorHtml(err);
      }
    };
    await load();
    const off = window.mochigit.onLater ? window.mochigit.onLater((list) => (pane.isConnected ? draw(list) : off && off())) : null;
    const act = (e) => {
      const el = e.target.closest('.notif-item');
      const x = el && pane.list[Number(el.dataset.i)];
      if (!x) return;
      if (e.target.closest('[data-done]')) return api('removeLater', x.id).catch((err) => MochiGit.toast(MochiGit.errorText(err), true));
      const t = e.target.closest('[data-time]');
      if (t) {
        const r = t.getBoundingClientRect();
        return MochiGit.laterMenu(r.right - 180, r.bottom + 4, x, t);
      }
      openRepo(x.full, x.tab);
    };
    pane.addEventListener('click', act);
    pane.addEventListener('keydown', (e) => e.key === 'Enter' && !e.target.closest('button') && act(e));
  }

  async function drawNotifications(body) {
    body.innerHTML = MochiGit.skeleton('正在加载通知…', { rows: 6 });
    let list;
    try {
      list = await api('listNotifications');
    } catch (err) {
      // 断网、限流和 Token 的种类没有关系，就不提了
      const tokenHint = err.code === 'network' || err.code === 'rate' ? '' : '<div class="empty" style="padding-top:0">通知接口只支持 classic token（需要 notifications 或 repo 权限），fine-grained token 看不了。</div>';
      body.innerHTML = errorHtml(err) + tokenHint;
      return;
    }
    const unread = () => list.filter((n) => n.unread).length;
    const full = list.length >= NOTIF_PAGE;
    state.notifCount = unread();
    setNotifBadge(state.notifCount); // 通知页里已经看到的，下次拉取不再算「新」
    if (!list.length) {
      body.innerHTML = MochiGit.emptyHtml('没有未读通知', 'bell');
      return;
    }
    body.innerHTML =
      '<div class="notif-bar"></div>' +
      list
        .map(
          (n, i) => `<div class="notif-item${n.unread ? '' : ' read'}" data-i="${i}">
          ${MochiGit.avatar(n.avatar_url, n.repo, 'sm')}
          <div class="mid"><div class="t">${n.unread ? '<span class="dot"></span>' : ''}${esc(n.title)}</div>
          <div class="m">${esc(n.repo)} · ${esc(NOTIF_TYPE[n.type] || n.type)} · ${esc(MochiGit.relTime(n.time))}</div></div>
          ${n.unread ? `<button class="icon-btn" data-read title="标为已读" aria-label="标为已读：${esc(n.title)}">${icons.check}</button>` : ''}</div>`
        )
        .join('');
    const bar = body.querySelector('.notif-bar');
    const renderBar = () => {
      const k = unread();
      bar.innerHTML = k
        ? `<span>${full ? `最新的 ${list.length} 条里还有 <b>${k}</b> 条未读` : `<b>${k}</b> 条未读`}</span><button class="btn small" data-read-all>全部标为已读</button>`
        : '<span>都标为已读了</span>';
    };
    renderBar();

    // 标好了：这几条变成看过的样子，角标跟着减。留在原处不马上消失，免得手一滑点到补上来的下一条
    const setRead = (items) => {
      notifEdits++;
      const k = items.filter((n) => n.unread).length;
      for (const n of items) {
        n.unread = false;
        const el = body.querySelector(`.notif-item[data-i="${list.indexOf(n)}"]`);
        el.classList.add('read');
        el.querySelectorAll('.dot, [data-read]').forEach((x) => x.remove());
      }
      state.notifCount = Math.max(0, state.notifCount - k);
      setNotifBadge(state.notifCount);
      renderBar();
    };
    const readOne = async (n, btn) => {
      btn.disabled = true;
      try {
        await api('markNotificationRead', n.id);
      } catch (err) {
        btn.disabled = false;
        return MochiGit.toast('没有标成已读：' + MochiGit.errorText(err), true);
      }
      const focused = document.activeElement === btn || document.activeElement === document.body; // 点过的按钮禁用后焦点会掉到 body
      const item = btn.closest('.notif-item');
      setRead([n]);
      if (full) loadNotifCount(); // 后面可能还有没显示出来的，重新数
      if (!focused) return;
      let next = item.nextElementSibling;
      while (next && !next.querySelector('[data-read]')) next = next.nextElementSibling;
      const to = next ? next.querySelector('[data-read]') : body.querySelector('[data-read], [data-read-all]') || $('#subpage-back');
      to.focus({ preventScroll: true });
    };
    const readAll = async (btn) => {
      const k = unread();
      const ok = await MochiGit.confirmDialog({
        title: '全部标为已读',
        message: `${full ? '把 GitHub 上的未读通知都标为已读？更早的、这里没显示出来的也会一起标。' : `把这 ${k} 条未读通知都标为已读？`}GitHub 网页和手机 App 里也会一起变，这里不能改回未读。`,
        okText: '全部标为已读',
      });
      if (!ok || !btn.isConnected) return;
      btn.disabled = true;
      let r;
      try {
        r = await api('markAllNotificationsRead', list.map((n) => n.time).sort().at(-1));
      } catch (err) {
        btn.disabled = false;
        return MochiGit.toast('没有标成已读：' + MochiGit.errorText(err), true);
      }
      setRead(list.filter((n) => n.unread));
      if (r.pending) notifBase = null; // GitHub 还在处理，下次拉到的可能还是旧的，不能当成来了新通知
      MochiGit.toast(r.pending ? 'GitHub 收到了，数量比较多，要过几分钟才全部变成已读' : '已全部标为已读');
      $('#subpage-back').focus({ preventScroll: true });
    };
    body.addEventListener('click', (e) => {
      const all = e.target.closest('[data-read-all]');
      if (all) return readAll(all);
      const item = e.target.closest('.notif-item');
      if (!item) return;
      const n = list[Number(item.dataset.i)];
      const btn = e.target.closest('[data-read]');
      if (btn) return readOne(n, btn);
      // Issue、PR、提交在软件里看；别的（发布、讨论、安全提醒……）和按着 Ctrl 点的去浏览器
      const g = options.openIn === 'app' && !e.ctrlKey && !e.metaKey && MochiGit.parseGitHub(n.url);
      const tab = g && (g.kind === 'thread' || g.kind === 'commit' ? `${g.kind}:${g.id}` : g.kind === 'releases' ? 'releases' : '');
      if (!tab) return MochiGit.openExternal(n.url);
      openRepo(g.full, tab);
      // 看过了就算已读，和在 GitHub 网页上打开一样。标不了（Token 没有权限、断网）就照旧，不打扰
      if (n.unread) api('markNotificationRead', n.id).then(() => body.isConnected && n.unread && setRead([n]), () => {});
    });
  }

  function openGlobalAi() {
    const body = openSubpage('AI 助手', { fill: true });
    if (!globalAi) globalAi = MochiGit.createAiChat({ scope: MochiGit.GLOBAL_SCOPE, title: '全局对话（不绑定仓库）' });
    body.appendChild(globalAi.el);
    globalAi.focus();
  }

  // 存下来的榜单：看全文、复制、删除。back：从「星标笔记」里点进来的，返回时回到那里
  function openBoard(n, back) {
    if (!n) return;
    const bin = MochiGit.isMobile ? '' : MochiGit.isMac ? '废纸篓' : '回收站';
    const body = openSubpage('榜单笔记', { back });
    body.innerHTML = `<div class="board-note">
      <div class="t">${esc(n.title)}</div>
      <div class="m">存于 ${esc(MochiGit.chatTime(n.updatedAt))}</div>
      <div class="acts">
        <button class="btn small" data-board-act="copy">复制全文</button>
        <button class="btn small" data-board-act="trending">打开飙升榜</button>
        <button class="btn small danger" data-board-act="delete">删除</button>
      </div>
      <div class="md">${MochiGit.renderMarkdown(stripTitle(n.md))}</div>
    </div>`;
    const remove = async (btn) => {
      const ok = await MochiGit.confirmDialog({
        title: '删除榜单笔记',
        message: bin ? `把「${n.title}」移到${bin}？\n需要的话可以从${bin}还原。` : `删除「${n.title}」？\n手机上没有回收站，删掉就找不回来了。`,
        okText: bin ? `移到${bin}` : '删除',
        danger: true,
      });
      if (!ok) return;
      btn.disabled = true;
      try {
        await api('deleteBoardNote', n.id);
      } catch (err) {
        btn.disabled = false;
        return MochiGit.toast(MochiGit.errorText(err), true);
      }
      if (body.isConnected) leaveSubpage(); // 等的时候已经自己返回了，就不用再退一层
      MochiGit.toast(bin ? `已移到${bin}` : '已删除');
    };
    body.addEventListener('click', (e) => {
      const b = e.target.closest('[data-board-act]');
      if (!b) return;
      if (b.dataset.boardAct === 'delete') remove(b);
      else if (b.dataset.boardAct === 'trending') openTrending();
      else api('copyText', n.md).then(() => MochiGit.toast('已复制全文（Markdown）'), (err) => MochiGit.toast('复制失败：' + MochiGit.errorText(err), true));
    });
  }

  // top：从榜单笔记返回时，回到原来看的位置
  async function openNotes(top = 0) {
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
            <div class="feed-line"><span class="note-tag">榜单</span><span class="repo-link" data-board="${esc(n.id)}" tabindex="0" role="link">${esc(n.title)}</span> <span class="muted">· ${esc(MochiGit.chatTime(n.updatedAt))}</span></div>
            <div class="note-card" data-board="${esc(n.id)}"><div class="md">${MochiGit.renderMarkdown(stripTitle(n.md).slice(0, 1600))}</div></div></div></div>`
                  : `<div class="feed-item"><div class="feed-main">
            <div class="feed-line"><span class="repo-link" data-repo="${esc(n.fullName)}" tabindex="0" role="link">${esc(n.fullName)}</span> <span class="muted">· ${esc(MochiGit.chatTime(n.updatedAt))}</span></div>
            <div class="note-card" data-note="${esc(n.fullName)}"><div class="md">${MochiGit.renderMarkdown(n.md.slice(0, 1200))}</div></div></div></div>`
              )
              .join('')
          : MochiGit.emptyHtml('还没有笔记', 'note'));
      body.scrollTop = top;
      body.addEventListener('keydown', linkKey);
      body.addEventListener('click', (e) => {
        const board = e.target.closest('[data-board]');
        if (board) {
          if (e.target.closest('a')) return;
          const at = body.scrollTop;
          return openBoard(notes.find((n) => n.id === board.dataset.board), () => openNotes(at));
        }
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
    if (!el) return;
    const go = () => el.scrollIntoView({ block: 'start' });
    go();
    // 上面有几节是读到了才画的，画出来会把它往下推：一秒半内跟着对齐，用户自己动了就不管了
    const watch = new ResizeObserver(go);
    watch.observe(el.closest('.form'));
    const end = () => watch.disconnect();
    setTimeout(end, 1500);
    for (const ev of ['wheel', 'pointerdown', 'keydown', 'touchstart']) document.addEventListener(ev, end, { once: true, capture: true, passive: true });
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
      <h4>Mochi 账号</h4>
      <div class="help" id="mochi-set-status"></div>
      <div class="row"><button class="btn small" id="mochi-set-open"></button></div>
      <div class="help">Mochi 账号是 Mochi 系列（MochiMind、MochiGit……）通用的账号，自愿登录，不登录也能用全部功能。它和 GitHub 账号是两回事：退出一个不影响另一个。</div>
      <div class="divider"></div>
      <div id="opt-section"></div>
      <div class="divider"></div>
      ${MochiGit.isMobile ? '' : `<h4>网络</h4>
      <div id="net-section"></div>
      <div class="divider"></div>`}
      <h4>AI 提供方</h4>
      <div class="help">使用 AI 助手时，你的问题、这段对话、仓库的基本信息和 README（最多前 6 万字，私有仓库也一样）会发送给你在这里配置的 AI 服务；飙升榜的「AI 一句话介绍」会发送 README 的前 6000 字；点「翻译」会发送那一页的文字，翻过的存在本机，不会重复发；点「问 AI」会发送你正在看的那条讨论、改动、文件或发布说明。开着「自己翻代码、Issue 和你的星标」时，它为了回答去查到的内容也会一起发，查了哪些地方写在回答上面。开着「显示成中文」时，会发送看得见的英文简介和标题。点「译成英文」「让 AI 写说明」会发送你写的话、这次的改动。${MochiGit.isMobile ? '' : '在 PDF、网页快照里点「翻译」会发送选中的那一段；在「问 AI」里问文献，会发送文献的文字和你划过的话。'}不用 AI 就不会发送。</div>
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
      ${MochiGit.isMobile ? '' : `<div id="bg-section"></div>
      <div class="divider"></div>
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
      <div id="update-section"></div>
      <div class="divider"></div>
      <div class="help">MochiGit 是独立的第三方软件，与 GitHub, Inc. 无关联。本机保存了什么、什么时候发给谁，见<a href="${MochiGit.PRIVACY_URL}">隐私政策</a>。</div>
    </div>`;
    // 改了连接方式：刚才没连上的列表马上再拉一次
    if ($('#net-section')) {
      $('#net-section').appendChild(
        MochiGit.networkBox({
          onChange: () => {
            MochiGit.toast('已保存');
            if (state.session.offline) return reconnect(true);
            if (state.session.loggedIn && (state.starredError || state.starredSaved || state.mineError || state.spaceError)) loadAll(true);
          },
        })
      );
    }
    MochiGit.mountOptions($('#opt-section'));
    if ($('#bg-section')) MochiGit.mountBackground($('#bg-section'));
    const up = MochiGit.updateHintBox();
    if (up) {
      $('#update-section').innerHTML = '<div class="divider"></div><h4>新版本</h4>';
      $('#update-section').appendChild(up);
    }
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
    $('#lib-default').addEventListener('click', () => api('libResetRoot').then(() => api('libInfo').then(showRoot), (err) => MochiGit.toast(MochiGit.errorText(err), true)));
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
    renderMochiSettings();
    $('#mochi-set-open').addEventListener('click', openMochiAccount);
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
    async function save() {
      await api('saveAiSettings', {
        provider,
        anthropic: { apiKey: $('#a-key').value, model: $('#a-model').value, baseURL: $('#a-base').value, compat: $('#a-compat').checked },
        openai: { apiKey: $('#o-key').value, model: $('#o-model').value, baseURL: $('#o-base').value },
      });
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
    // 删掉一家的 Key：只删 Key，不动正在用哪一家，也不顺带保存没点「保存」的改动
    async function clearKey(id, name) {
      const using = s.provider === id ? '现在用的就是它，删掉后 AI 助手要重新填 Key 才能用。' : '现在用的是另一家，不受影响。';
      const ok = await MochiGit.confirmDialog({ title: '删除 API Key', message: `删除保存在本机的 ${name} API Key？${using}`, okText: '删除', danger: true });
      if (!ok) return;
      try {
        await api('saveAiSettings', { provider: s.provider, [id]: { clearKey: true } });
      } catch (err) {
        MochiGit.toast(MochiGit.errorText(err), true);
        return;
      }
      MochiGit.toast('API Key 已删除');
      // 只改这一家的显示，不重画整页：别处填了还没点「保存」的要留着
      s[id].hasKey = false;
      const p = id === 'anthropic' ? 'a' : 'o';
      const input = $(`#${p}-key`);
      if (!input) return; // 已经离开设置页了
      input.placeholder = id === 'anthropic' ? 'sk-ant-…' : 'sk-…';
      input.closest('label').querySelector('.muted').remove();
      $(`#${p}-clear`).closest('.row').remove();
    }
    const clearA = $('#a-clear');
    if (clearA) clearA.addEventListener('click', () => clearKey('anthropic', 'Anthropic'));
    const clearO = $('#o-clear');
    if (clearO) clearO.addEventListener('click', () => clearKey('openai', 'OpenAI 兼容接口'));
  }

  init();
})();
