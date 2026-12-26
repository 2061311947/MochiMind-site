// MochiGit · Author: LiuZeen
// 仓库窗口：左边竖栏切换仓库，中间六个标签（群聊 / README / 发布 / 文件 / Issues & PR / 设置），右边 AI 助手 + 贡献者一直在。
(function () {
  'use strict';
  const MochiGit = window.MochiGit;
  const { esc, icons, api } = MochiGit;
  const $ = (sel, root = document) => root.querySelector(sel);

  const OPEN_KEY = 'mochigit.openRepos';
  const TABS = ['chat', 'readme', 'overview', 'releases', 'files', 'tasks', 'settings'];

  let session = { loggedIn: false };
  let openList = []; // [{ full_name, avatar_url }]
  let current = null; // 当前仓库 full_name
  let currentTab = 'chat';
  const repoInfo = new Map(); // full_name → repo
  const chatState = new Map(); // full_name → { messages, hasMore, loaded, loading, discussions }
  const cache = new Map(); // `${full}|${kind}` → data
  const aiPanels = new Map(); // full_name → ai chat
  const treeState = new Map(); // full_name → { expanded:Set, selected }
  const refs = new Map(); // full_name → 「文件」里选的分支或版本；没有就是默认分支
  const refOf = (full) => refs.get(full) || (repoInfo.get(full) || {}).default_branch || '';
  const treeKey = (full) => (refs.has(full) ? `tree@${refs.get(full)}` : 'tree');
  const fileKey = (full, path) => (refs.has(full) ? `file@${refs.get(full)}:${path}` : 'file:' + path);
  let codeHits = null; // 正在看的代码搜索结果 { full, q, r }
  const repoError = new Map(); // full_name → 仓库信息没拿到的原因（切标签时接着显示，不留空白）
  const drafts = new Map(); // full_name → 群聊输入框里还没发的话，每个仓库各留各的
  const picked = new Map(); // full_name → 群聊里选中的讨论帖 id
  let taskKind = 'issue';
  let updateInk = () => {};
  let detail = null; // 点开的提交 / Issue / PR，盖在标签内容上面（detail.js）
  let find = null; // Ctrl+F 查找（find.js）
  const translators = new Map(); // 'readme' | 'releases' → 翻译器（translate.js）
  let options = { openIn: 'app' };

  // ---------- 初始化 ----------
  async function init() {
    document.querySelector('[data-quick="browser"]').insertAdjacentHTML('beforeend', icons.external);
    document.querySelector('[data-quick="issue"]').innerHTML = icons.issue;
    document.querySelector('[data-quick="clone"]').innerHTML = icons.copy;
    document.querySelector('[data-quick="share"]').innerHTML = icons.share;
    document.querySelector('[data-quick="refresh"]').innerHTML = icons.refresh;
    $('#btn-send').insertAdjacentHTML('afterbegin', icons.send);
    updateInk = MochiGit.inkTabs($('#repo-tabs'), '.rtab.active', 20);
    const insIcons = { smile: icons.smile, code: icons.code, link: icons.link, image: icons.image, en: icons.languages };
    document.querySelectorAll('[data-ins]').forEach((b) => (b.innerHTML = insIcons[b.dataset.ins]));

    $('#repo-tabs').addEventListener('click', (e) => {
      const t = e.target.closest('.rtab');
      if (t) switchTab(t.dataset.tab);
    });
    $('#quick-btns').addEventListener('click', (e) => {
      const b = e.target.closest('[data-quick]');
      if (b) onQuick(b.dataset.quick);
    });
    $('#session-bar').addEventListener('click', (e) => {
      const x = e.target.closest('.sess-x');
      const s = e.target.closest('.sess');
      if (x && s) {
        e.stopPropagation();
        closeSession(s.dataset.full);
      } else if (s) activate(s.dataset.full, currentTab);
    });
    detail = MochiGit.createDetail($('#tab-body'), {
      repo: (full) => repoInfo.get(full),
      me: () => (session.user ? session.user.login : ''),
      ask: askAi,
      onChange: (full, what) => {
        if (what === 'releases') {
          cache.delete(full + '|releases');
          if (full === current && currentTab === 'releases' && repoInfo.get(full)) loadReleases(repoInfo.get(full));
          return;
        }
        if (what === 'files') {
          // 刚提交了一个文件：目录、内容、README 都重新拿
          for (const k of [...cache.keys()]) if (/^(tree|file|readme|history)/.test(k.slice(full.length + 1)) && k.startsWith(full + '|')) cache.delete(k);
          if (full === current && currentTab === 'files' && repoInfo.get(full)) loadFiles(repoInfo.get(full));
          return;
        }
        for (const k of [...cache.keys()]) if (k.startsWith(full + '|tasks:')) cache.delete(k);
        if (full === current && currentTab === 'tasks' && repoInfo.get(full)) loadTasks(repoInfo.get(full));
      },
    });
    api('getOptions').then((o) => (options = o), () => {});
    window.mochigit.onOptions((o) => (options = o));
    MochiGit.openLink = openLink;
    // 在哪里找：点开的那一层；没点开就是现在这个标签的内容
    const FIND_IN = { chat: '#chat-list', readme: '#pane-readme .md', overview: '#pane-overview', releases: '#pane-releases', files: '#file-view', tasks: '#task-list' };
    const FIND_SCROLL = { chat: '#chat-scroll', readme: '#pane-readme', overview: '#pane-overview', releases: '#pane-releases', files: '#file-view', tasks: '#task-list' };
    find = MochiGit.createFind({
      host: $('#tab-body'),
      root: () => (detail.isOpen() ? $('.dt-body') : FIND_IN[currentTab] ? $(FIND_IN[currentTab]) : null),
      scroller: () => (detail.isOpen() ? $('.dt-body') : $(FIND_SCROLL[currentTab] || '#pane-readme')),
    });
    MochiGit.onContent = () => find.refresh();
    // 快速跳转：这个仓库的标签和文件、开着的仓库、星标（用上次存在本机的列表）
    let saved = [];
    api('savedStarred').then((s) => (saved = (s && s.repos) || []), () => {});
    MochiGit.createQuick({
      placeholder: '找标签、文件、仓库…',
      local: (empty) => {
        const tabs = [...document.querySelectorAll('.rtab')].map((t) => ({ group: '这个仓库', name: t.textContent, icon: 'chevronRight', run: () => switchTab(t.dataset.tab) }));
        const open = openList.filter((o) => o.full_name !== current).map((o) => ({ group: '开着的仓库', name: o.full_name, avatar: o.avatar_url, run: () => activate(o.full_name, currentTab) }));
        if (empty) return [...tabs, ...open];
        const tree = (cache.get(`${current}|${treeKey(current)}`) || { tree: [] }).tree.filter((t) => t.type === 'blob').map((t) => ({ group: '文件', name: t.path, icon: 'file', run: () => openFile(t.path) }));
        return [...tabs, ...open, ...tree, ...saved.map((r) => ({ group: '星标', name: r.full_name, more: r.description, avatar: r.owner && r.owner.avatar_url, run: () => openRepo(r.full_name) }))];
      },
      remote: async (text) => (session.loggedIn && !session.offline ? (await api('searchRepos', text)).map((r) => ({ group: 'GitHub 上的仓库', name: r.full_name, more: `★ ${MochiGit.fmtNum(r.stargazers_count)}　${r.description}`, avatar: r.owner.avatar_url, once: true, run: () => openRepo(r.full_name, 'readme') })) : []),
    });
    MochiGit.mountDownloads(document.querySelector('.main-col'));
    $('#pane-releases').addEventListener('click', (e) => {
      const all = e.target.closest('[data-asset-all]');
      if (all) {
        all.parentElement.querySelectorAll('.more').forEach((x) => x.classList.remove('hidden'));
        return all.remove();
      }
      const src = e.target.closest('[data-src]');
      if (src) {
        const priv = (repoInfo.get(current) || {}).private; // 私有仓库的源码要登录网页才下得了
        if (MochiGit.canDownload && !priv && !e.ctrlKey && !e.metaKey) MochiGit.startDownload({ url: src.dataset.src, name: src.dataset.name, size: 0, digest: '' });
        else MochiGit.openExternal(src.dataset.src);
        return;
      }
      const b = e.target.closest('[data-asset]');
      if (!b) return;
      const r = (cache.get(`${current}|releases`) || [])[Number(b.closest('.release').dataset.i)];
      const a = r && r.assets[Number(b.dataset.asset)];
      if (!a) return;
      if (MochiGit.canDownload && !e.ctrlKey && !e.metaKey) MochiGit.startDownload(a);
      else MochiGit.openExternal(a.url);
    });
    bindChat();
    bindFiles();
    bindTasks();
    bindSplitter();
    $('#members-list').addEventListener('click', (e) => {
      const m = e.target.closest('.member');
      if (!m) return;
      if (e.ctrlKey || e.metaKey) MochiGit.openExternal(m.dataset.url);
      else MochiGit.showPerson(m.dataset.login, m);
    });
    // 群聊、讨论里的头像和名字：点了出名片
    $('#tab-body').addEventListener('click', (e) => {
      const a = e.target.closest('.msg > .avatar, .msg .who');
      const who = a && a.closest('.msg').querySelector('.who');
      if (who) MochiGit.showPerson(who.textContent, a);
    });
    $('#repo-meta').addEventListener('click', (e) => e.target.closest('.pill-tag.star') && switchTab('overview'));

    window.mochigit.onRepoOpen(({ fullName, tab }) => openRepo(fullName, tab));
    // 出错提示里的「再试一次」「改用系统代理再试」：仓库信息就没拿到的整个重来，只有这个标签没拿到的重新加载这个标签
    MochiGit.onNetRetry(() => {
      if (!current) return;
      if (!repoInfo.get(current)) return activate(current, currentTab);
      loadTab(currentTab);
      if ($('#members-list [data-net]')) loadMembers(current);
    });
    window.mochigit.onPrefsChanged((prefs) => {
      for (const r of repoInfo.values()) {
        r.pinned = prefs.pinned.includes(r.id);
        r.muted = prefs.muted.includes(r.id);
        r.remark = prefs.remarks[r.id] || '';
      }
      if (current && repoInfo.get(current)) renderHeader(repoInfo.get(current));
    });

    MochiGit.markMockMode(document.querySelector('.members-head'));
    try {
      session = await api('getSession');
    } catch {
      session = { loggedIn: false };
    }

    try {
      openList = JSON.parse(sessionStorage.getItem(OPEN_KEY) || '[]');
    } catch {
      openList = [];
    }
    if (!openList.length && window.mochigit.isMock && Array.isArray(window.mochigit.mockOpenRepos)) openList = window.mochigit.mockOpenRepos.slice();

    const params = new URLSearchParams(location.search);
    const first = params.get('repo') || (openList[0] && openList[0].full_name);
    if (first) openRepo(first, params.get('tab') || 'chat');
    else $('#repo-name').textContent = '没有打开的仓库';
  }

  function saveOpenList() {
    sessionStorage.setItem(OPEN_KEY, JSON.stringify(openList));
  }

  // GitHub 上的地址在软件里打开。按着 Ctrl（Mac 是 ⌘）点、设置里选了「在浏览器打开」、软件里没有这种页面的：返回 false，照旧去浏览器
  function openLink(url, e) {
    if (e && e.target && e.target.closest && e.target.closest('[data-out]')) return false; // 写明了「在浏览器打开」的
    if (options.openIn === 'browser' || (e && (e.ctrlKey || e.metaKey))) return false;
    const g = MochiGit.parseGitHub(url);
    if (!g) return false;
    const same = current && [current, (repoInfo.get(current) || {}).real_name].some((n) => n && n.toLowerCase() === g.full.toLowerCase());
    if (['commit', 'thread', 'disc', 'new', 'cmp', 'run', 'runs'].includes(g.kind)) {
      if (same) detail.open(current, g.kind, g.id, { files: g.files });
      else openRepo(g.full, `${g.kind}:${g.id}`);
      return true;
    }
    if (g.kind === 'file' && !same) return false; // 别的仓库的文件：还是去浏览器
    if (g.kind === 'file' && g.ref !== (repoInfo.get(current) || {}).default_branch) openFileAt(`${g.ref}/${g.id}`, url);
    else if (g.kind === 'file') openFile(g.id);
    else if (same && g.kind === 'repo') return false;
    else openRepo(g.full, g.kind === 'releases' ? 'releases' : 'readme');
    return true;
  }

  // tab：标签名，或者直接点开一条：'thread:12'、'commit:<提交号>'
  // under：下面垫着的那一页（马上要在上面点开一条）
  function openRepo(fullName, tab, under) {
    const one = /^(thread|commit|disc|new|cmp|runs?):(\S+)$/i.exec(tab || '');
    if (one) {
      openRepo(fullName, { commit: 'chat', cmp: 'releases', run: 'overview', runs: 'overview' }[one[1]] || 'tasks', true);
      return detail.open(current, one[1], one[2]);
    }
    // 'file:src/index.js'：直接打开一个文件
    const file = /^file:(.+)$/.exec(tab || '');
    if (file) {
      openRepo(fullName, 'files');
      return openFile(file[1]);
    }
    if (!openList.some((o) => o.full_name.toLowerCase() === fullName.toLowerCase())) {
      openList.push({ full_name: fullName, avatar_url: '' });
      saveOpenList();
    }
    const real = openList.find((o) => o.full_name.toLowerCase() === fullName.toLowerCase()).full_name;
    activate(real, TABS.includes(tab) ? tab : currentTab);
    if (TABS.includes(tab) && !under) detail.clear(); // 指明了要看哪一页：以前点开着的那条不能盖在上面
  }

  function closeSession(fullName) {
    const idx = openList.findIndex((o) => o.full_name === fullName);
    if (idx < 0) return;
    const panel = aiPanels.get(fullName);
    if (panel && panel.isBusy()) {
      MochiGit.toast('AI 还在回复，先停止再关闭', true);
      return;
    }
    openList.splice(idx, 1);
    saveOpenList();
    if (panel) {
      panel.el.remove();
      aiPanels.delete(fullName);
    }
    const cs = chatState.get(fullName);
    if (!(cs && cs.loading)) chatState.delete(fullName); // 正在加载的留着，重新打开时接着用
    if (!openList.length) {
      if (window.mochigit.isMock) location.href = 'main.html';
      else window.close();
      return;
    }
    if (fullName === current) activate(openList[Math.max(0, idx - 1)].full_name, currentTab);
    else renderSessionBar();
  }

  function renderSessionBar() {
    $('#session-bar').innerHTML = openList
      .map((o) => {
        const owner = o.full_name.split('/')[0];
        return `<div class="sess ${o.full_name === current ? 'active' : ''}" data-full="${esc(o.full_name)}" title="${esc(o.full_name)}">
          ${MochiGit.avatar(o.avatar_url, owner)}
          <button class="sess-x" title="关闭">${icons.close}</button>
        </div>`;
      })
      .join('');
  }

  // ---------- 切换仓库 ----------
  async function activate(fullName, tab) {
    const box = $('#composer-input');
    keepReadPos();
    if (current !== fullName) $('#file-find').value = '';
    if (current && current !== fullName) {
      drafts.set(current, box.value);
      box.value = drafts.get(fullName) || '';
    }
    current = fullName;
    detail.enter(fullName);
    repoError.delete(fullName);
    document.title = fullName + ' · MochiGit';
    renderSessionBar();
    $('#repo-name').textContent = fullName;
    $('#repo-meta').textContent = '';
    $('#repo-desc').textContent = '';
    showAiPanel(fullName);
    switchTab(tab || 'chat', true);

    let repo = repoInfo.get(fullName);
    if (!repo) {
      showPaneLoading();
      $('#members-head').textContent = '贡献者';
      $('#members-list').innerHTML = '';
      try {
        repo = await api('getRepo', fullName);
        // 改过名、换过主人的仓库，用旧名字也打得开，但 GitHub 返回的是新名字。窗口里的草稿、AI 对话和笔记都按打开时的名字存，
        // 所以认打开时的名字；新名字放在 real_name，用来显示、star 和拼网址
        repo.real_name = repo.full_name;
        repo.full_name = fullName;
        repoInfo.set(fullName, repo);
        detail.repoReady(fullName);
      } catch (err) {
        repoError.set(fullName, err);
        if (current === fullName) {
          $('#repo-desc').textContent = MochiGit.errorText(err);
          showRepoError(err);
        }
        return;
      }
    }
    if (current !== fullName) return;
    const entry = openList.find((o) => o.full_name === fullName);
    if (entry && !entry.avatar_url) {
      entry.avatar_url = repo.owner.avatar_url;
      saveOpenList();
      renderSessionBar();
    }
    renderHeader(repo);
    loadTab(currentTab);
    loadMembers(fullName);
    // 标记已读：未读数清零，记下现在的 HEAD
    api('markSeen', fullName).then((r) => {
      if (seenAt.has(fullName)) return; // 这次开着窗口时来回切：还是按第一次打开时算
      seenAt.set(fullName, (r && r.before) || '');
      const st = chatState.get(fullName);
      if (current === fullName && currentTab === 'chat' && st && st.loaded) renderChatList(st, true);
    }, () => {});
  }

  // 标题区小徽标：star / 语言 / 私有 / 归档 / 置顶 / 免打扰；文字一律 textContent
  function pillEl(cls, icon, text, title) {
    const el = document.createElement('span');
    el.className = 'pill-tag' + (cls ? ' ' + cls : '');
    if (title) el.title = title;
    if (icon) el.innerHTML = icon;
    el.appendChild(document.createTextNode(text));
    return el;
  }

  function renderHeader(repo) {
    const nameEl = $('#repo-name');
    nameEl.textContent = '';
    if (repo.remark) {
      nameEl.append(repo.remark);
      const sub = document.createElement('span');
      sub.className = 'sub';
      sub.textContent = repo.real_name;
      nameEl.append(sub);
    } else {
      const [o, n] = repo.real_name.split('/');
      const owner = document.createElement('span');
      owner.className = 'owner';
      owner.textContent = o + ' / ';
      nameEl.append(owner, n);
    }
    const pills = [pillEl('star', icons.star, MochiGit.fmtNum(repo.stargazers_count), `${repo.stargazers_count} 个 star，点开看走势`)];
    if (repo.language) {
      const lp = pillEl('', '', repo.language);
      const dot = document.createElement('i');
      dot.className = 'ldot';
      dot.style.background = MochiGit.LANG_COLORS[repo.language] || 'var(--gray-400)';
      lp.prepend(dot);
      pills.push(lp);
    }
    if (repo.private) pills.push(pillEl('warn', icons.lock, '私有'));
    if (repo.archived) pills.push(pillEl('warn', icons.archive, '已归档'));
    if (repo.pinned) pills.push(pillEl('brand', icons.pin, '已置顶'));
    if (repo.muted) pills.push(pillEl('', icons.bellOff, '免打扰'));
    $('#repo-meta').replaceChildren(...pills);
    MochiGit.setZhText($('#repo-desc'), repo.description || '');
  }

  // 把当前标签的内容整个换成一段提示。「群聊」「文件」「Issues & PR」里有固定的零件（输入框、文件树、筛选按钮），
  // 只能换内容的位置：连零件一起换掉的话，之后所有仓库的这个标签都打不开
  function fillPane(html) {
    if (currentTab === 'chat') {
      $('#chat-list').innerHTML = html;
      $('#chat-more').innerHTML = '';
      $('#composer').classList.add('hidden');
      $('#composer-disabled').classList.add('hidden');
    } else if (currentTab === 'files') {
      $('#file-tree').innerHTML = '';
      $('#file-view').innerHTML = html;
    } else if (currentTab === 'tasks') $('#task-list').innerHTML = html;
    else $('#pane-' + currentTab).innerHTML = html;
  }
  const showPaneError = (err) => fillPane(MochiGit.errorView(err));
  // 仓库信息没拿到。连不上网的话，「设置」里的星标笔记在本机，照样能看能改
  function showRepoError(err) {
    if (currentTab === 'settings' && err.code === 'network') loadSettings({ full_name: current, real_name: current }, err);
    else showPaneError(err);
  }
  const showPaneLoading = () => fillPane(MochiGit.skeleton('正在加载仓库…', { rows: 6, avatar: currentTab === 'chat' }));

  // ---------- 标签 ----------
  // README、发布看到哪了：切到别的标签再回来，还停在原来的地方
  const readPos = new Map(); // `${full}|${标签}` → scrollTop
  const LONG_TABS = ['readme', 'overview', 'releases'];
  function keepReadPos() {
    if (current && LONG_TABS.includes(currentTab)) readPos.set(`${current}|${currentTab}`, $('#pane-' + currentTab).scrollTop);
  }
  const restoreReadPos = (full, tab) => ($('#pane-' + tab).scrollTop = readPos.get(`${full}|${tab}`) || 0);

  function switchTab(tab, silent) {
    saveNote();
    if (!silent) keepReadPos(); // 换仓库时（silent）在 activate 里已经记过了
    if (!silent) detail.clear();
    currentTab = tab;
    document.querySelectorAll('.rtab').forEach((t) => {
      t.classList.toggle('active', t.dataset.tab === tab);
      t.setAttribute('aria-selected', String(t.dataset.tab === tab));
    });
    updateInk();
    TABS.forEach((t) => $('#pane-' + t).classList.toggle('hidden', t !== tab));
    if (find) find.close();
    if (silent || !current) return;
    if (repoInfo.get(current)) loadTab(tab);
    else if (repoError.has(current)) showRepoError(repoError.get(current));
    else showPaneLoading();
  }

  function loadTab(tab) {
    const repo = repoInfo.get(current);
    if (!repo) return;
    if (tab === 'chat') loadChat(repo);
    else if (tab === 'readme') loadReadme(repo);
    else if (tab === 'overview') loadOverview(repo);
    else if (tab === 'releases') loadReleases(repo);
    else if (tab === 'files') loadFiles(repo);
    else if (tab === 'tasks') loadTasks(repo);
    else if (tab === 'settings') loadSettings(repo);
  }

  async function cached(full, kind, fn, force) {
    const key = `${full}|${kind}`;
    if (!force && cache.has(key)) return cache.get(key);
    const data = await fn();
    cache.set(key, data);
    return data;
  }

  function onQuick(q) {
    if (!current) return;
    // 断网时打开的仓库还没有信息，这几个按钮照样要能用（尤其是刷新）
    const page = (repoInfo.get(current) || {}).html_url || `https://github.com/${current}`;
    if (q === 'browser') MochiGit.openExternal(page);
    else if (q === 'share') repoInfo.get(current) ? MochiGit.openShare(repoInfo.get(current)) : MochiGit.toast('等仓库信息加载好');
    else if (q === 'issue') options.openIn === 'browser' ? MochiGit.openExternal(page + '/issues/new/choose') : detail.open(current, 'new', 'issue');
    else if (q === 'clone') {
      const url = `https://github.com/${(repoInfo.get(current) || {}).real_name || current}.git`;
      if (navigator.clipboard) {
        navigator.clipboard.writeText(url).then(
          () => MochiGit.toast('已复制：' + url),
          () => MochiGit.alertDialog('克隆地址', url)
        );
      } else MochiGit.alertDialog('克隆地址', url);
    } else if (q === 'refresh') {
      for (const k of [...cache.keys()]) if (k.startsWith(current + '|')) cache.delete(k);
      detail.forget(current);
      const cs = chatState.get(current);
      if (!(cs && cs.loading)) chatState.delete(current); // 正在加载就不重来，避免两轮翻页交错
      repoInfo.delete(current);
      activate(current, currentTab);
    }
  }

  // ---------- 群聊 ----------
  // 保留「头像 + 名字 + 气泡」的聊天隐喻，但气泡是事件卡片：左边细色条表示类型，
  // 头部是类型 + 编号 / 提交号（+ 增删行数），正文是标题或评论
  const TYPE_LABEL = { commit: '提交', issue: 'Issue', pr: 'PR', release: '发布', discussion: '讨论', comment: '评论' };
  const TYPE_ICON = { commit: 'gitCommit', issue: 'issue', pr: 'gitPr', release: 'tag', discussion: 'message', comment: 'message' };

  function diffHtml(stats) {
    if (!stats || !Number.isFinite(stats.additions) || !Number.isFinite(stats.deletions)) return '';
    return `<span class="ev-diff" title="${stats.additions} 行新增，${stats.deletions} 行删除"><b class="add">+${MochiGit.fmtNum(stats.additions)}</b><b class="del">−${MochiGit.fmtNum(stats.deletions)}</b></span>`;
  }

  function msgHtml(m, prev) {
    let sep = '';
    if (!prev || new Date(m.time) - new Date(prev.time) > 5 * 60 * 1000) {
      sep = `<div class="time-sep"><span>${esc(MochiGit.chatTime(m.time))}</span></div>`;
    }
    const role = MochiGit.roleInfo(m.role);
    const showRole = !!m.role && String(m.role).toUpperCase() !== 'NONE'; // 普通路人不挂身份牌
    const mine = session.user && m.author.login === session.user.login && m.mine;
    const type = TYPE_LABEL[m.type] ? m.type : 'comment';
    const icon = icons[TYPE_ICON[type]] || '';
    const d = new Date(m.time);
    const hm = isNaN(d) ? '' : `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
    return `${sep}<div class="msg ${mine ? 'mine' : ''}" data-id="${esc(m.id)}">
      ${MochiGit.avatar(m.author.avatar_url, m.author.login, 'sm')}
      <div class="msg-body">
        <div class="msg-meta"><span class="who">${esc(m.author.login)}</span>${showRole ? `<span class="role ${role.cls}">${esc(role.label)}</span>` : ''}<span class="msg-time">${esc(hm)}</span></div>
        <div class="event ev-${esc(type)}" data-url="${esc(m.url || '')}" title="${type === 'commit' ? '点开看改了什么' : type === 'issue' || type === 'pr' ? '点开看讨论' : '点击在浏览器打开'}">
          <div class="ev-head"><span class="ev-type">${icon}${esc(TYPE_LABEL[type])}</span>${m.sub ? `<span class="ev-ref">${esc(m.sub)}</span>` : ''}${diffHtml(m.stats)}</div>
          <div class="ev-text"${type === 'release' ? '' : MochiGit.zhAttr(m.text)}>${esc(type === 'release' ? String(m.text || '').replace(/^发布了\s*/, '') : MochiGit.zhText(m.text))}</div>
        </div>
      </div>
    </div>`;
  }

  const KINDS = [['', '全部'], ['commit', '提交'], ['issue', 'Issue'], ['pr', 'PR'], ['release', '发布'], ['discussion', '讨论']];
  const kindOf = (m) => (m.type === 'comment' ? (/\/pull\//.test(m.url || '') ? 'pr' : 'issue') : m.type);
  let chatKind = ''; // 只看哪一类
  const seenAt = new Map(); // 仓库 → 上次打开是什么时候（这次开窗口以前）

  // jump：刚打开，要是有新的，右上角给个按钮跳过去
  function renderChatList(st, jump) {
    const list = $('#chat-list');
    const sc = $('#chat-scroll');
    const below = sc.scrollHeight - sc.scrollTop; // 整个重画会滚回最上面：记下离底部多远，画完放回去
    $('#chat-kinds').innerHTML = KINDS.map(([k, t]) => `<button class="chip ${k === chatKind ? 'on' : ''}" data-ck="${k}" role="tab" aria-selected="${k === chatKind}">${t}</button>`).join('') + `<button class="chip zh-chip ${MochiGit.zhIsOn() ? 'on' : ''}" data-zh-switch aria-pressed="${MochiGit.zhIsOn()}" title="用你设置的 AI 把英文标题翻成中文，翻过的不再花钱">${icons.languages}中文</button><button class="chip" data-talk title="搜聊天记录，或者跳到某一天">${icons.search}聊天记录</button>`;
    const shown = chatKind ? st.messages.filter((m) => kindOf(m) === chatKind) : st.messages;
    // 「以下是新的」：上次打开以后来的第一条前面。前面一条旧的都没有就不画
    const at = seenAt.get(current) || '';
    const from = at ? shown.findIndex((m) => m.time > at) : -1;
    list.innerHTML = shown.length
      ? shown.map((m, i) => (i && i === from ? '<div class="new-sep"><span>上次打开以后的</span></div>' : '') + msgHtml(m, shown[i - 1])).join('')
      : MochiGit.emptyHtml(chatKind ? `已经加载的里面没有${KINDS.find(([k]) => k === chatKind)[1]}` : '这个仓库最近没有动态', 'message');
    renderMoreBar(st);
    if (!jump) return;
    sc.scrollTop = sc.scrollHeight - below;
    const n = from > 0 ? shown.length - from : 0;
    const b = $('#chat-jump');
    const sep = list.querySelector('.new-sep');
    const away = sep && sep.getBoundingClientRect().top < $('#chat-scroll').getBoundingClientRect().top;
    b.classList.toggle('hidden', !away);
    if (away) b.innerHTML = `${icons.chevronRight}${n} 条新的`;
  }
  // 换一类看：对得上的太少就往前多翻几页（最多三页），不然看着像没有
  async function setChatKind(k) {
    const full = current;
    const st = chatState.get(full);
    chatKind = k;
    if (!st || !st.loaded) return;
    renderChatList(st);
    scrollChatBottom();
    for (let i = 0; k && i < 3 && st.hasMore && !st.loading; i++) {
      if (st.messages.filter((m) => kindOf(m) === k).length >= 12) break;
      await loadOlder();
      if (olderFailed || current !== full || chatKind !== k) return;
      scrollChatBottom();
    }
  }

  function renderMoreBar(st) {
    $('#chat-more').innerHTML = st.loading ? '<span class="more-loading">正在加载更早的消息…</span>' : st.hasMore ? `<button data-act="older">${icons.clock}查看更多消息</button>` : st.messages.length ? '<span>没有更早的消息了</span>' : '';
  }

  async function loadChat(repo) {
    const full = repo.full_name;
    let st = chatState.get(full);
    MochiGit.chatNotice($('#chat-notice'), full, () => current === full, (kind, id) => (kind === 'releases' ? switchTab('releases') : detail.open(full, kind, id)));
    renderComposer(repo);
    if (st && st.loaded) {
      renderChatList(st);
      scrollChatBottom();
      $('#chat-jump').classList.add('hidden');
      return;
    }
    if (st && st.loading) {
      // 首次加载还没回来（来回切换仓库 / 点刷新）：不再发第二轮 reset，
      // 否则主进程按仓库共用的翻页状态会被中途重置，消息重复或缺一段。等这一轮回来自己渲染。
      $('#chat-list').innerHTML = MochiGit.skeleton('正在把仓库动态整理成聊天记录…', { rows: 5 });
      renderMoreBar(st);
      return;
    }
    st = { messages: [], hasMore: true, loaded: false, loading: true };
    chatState.set(full, st);
    $('#chat-list').innerHTML = MochiGit.skeleton('正在把仓库动态整理成聊天记录…', { rows: 5 });
    renderMoreBar(st);
    try {
      const r = await api('getTimeline', full, { reset: true });
      st.messages = r.messages;
      st.hasMore = r.hasMore;
      if (r.missing && current === full) MochiGit.toast(`GitHub 这会儿取不到${r.missing}，先显示其他动态。过一会儿再刷新看看。`, true);
      // 第一屏太少就多拉两次
      for (let i = 0; i < 2 && st.messages.length < 20 && st.hasMore; i++) {
        let more;
        try {
          more = await api('getTimeline', full, {});
        } catch (err) {
          if (!st.messages.length) throw err;
          if (current === full) MochiGit.toast(MochiGit.errorText(err), true); // 已经拿到的照样显示，「查看更多消息」接着拿
          break;
        }
        st.messages = more.messages.concat(st.messages);
        st.hasMore = more.hasMore;
      }
      st.loaded = true;
    } catch (err) {
      st.loading = false;
      chatState.delete(full);
      if (current === full && currentTab === 'chat') $('#chat-list').innerHTML = MochiGit.errorView(err);
      return;
    }
    st.loading = false;
    if (current !== full || currentTab !== 'chat') return;
    renderChatList(st);
    scrollChatBottom();
    if (seenAt.has(full)) renderChatList(st, true);
  }

  function scrollChatBottom() {
    const sc = $('#chat-scroll');
    sc.scrollTop = sc.scrollHeight;
  }

  let olderFailed = false; // 刚失败过：停在顶上不自动再试（不然断网时会一直重试、一直弹提示），往下翻一点再回来或点按钮才试
  async function loadOlder() {
    const full = current;
    const st = chatState.get(full);
    if (!st || !st.loaded || st.loading || !st.hasMore) return;
    st.loading = true;
    renderMoreBar(st);
    const sc = $('#chat-scroll');
    const prevHeight = sc.scrollHeight;
    const prevTop = sc.scrollTop;
    try {
      const r = await api('getTimeline', full, {});
      st.messages = r.messages.concat(st.messages);
      st.hasMore = r.hasMore;
      olderFailed = false;
    } catch (err) {
      olderFailed = true;
      if (current === full) MochiGit.toast(MochiGit.errorText(err), true);
    }
    st.loading = false;
    if (current !== full || currentTab !== 'chat') return;
    renderChatList(st);
    sc.scrollTop = sc.scrollHeight - prevHeight + prevTop;
  }

  function renderComposer(repo) {
    const composer = $('#composer');
    const disabled = $('#composer-disabled');
    if (!repo.has_discussions) {
      composer.classList.add('hidden');
      disabled.classList.remove('hidden');
      // mochigit-chat 是现在的约定；ghb-chat 是改名（GHB → MochiGit）前的旧 topic，已经打了的仓库继续认
      const willing = (repo.topics || []).some((t) => t === 'mochigit-chat' || t === 'ghb-chat');
      disabled.innerHTML = `<span class="cd-icon">${icons.message}</span><div>${
        willing
          ? `作者在 topics 里加了群聊标签，表示愿意交流，但还没开启 Discussions，暂不能群聊。<br>可以 <a data-act="issue">提 Issue</a>`
          : `作者未开启 Discussions，暂不能群聊。可以 <a data-act="issue">提 Issue</a>`
      }</div>`;
      return;
    }
    composer.classList.remove('hidden');
    disabled.classList.add('hidden');
    const who = session.user ? `@${session.user.login}` : '你的账号';
    $('#composer-tip').textContent = `作者开启了 Discussions，可以群聊。会以 ${who} 身份公开发表到所选讨论帖。`;
    $('#composer-tip').title = $('#composer-tip').textContent; // 最多显示两行，悬停看全文
    const sel = $('#disc-select');
    const st = chatState.get(repo.full_name);
    const fill = (list) => {
      if (current !== repo.full_name) return;
      // 锁定的帖子（自己又不是维护者）、归档仓库的帖子不能回复：选项置灰并注明，免得发出去才报错
      sel.innerHTML = list.length
        ? list
            .map((d) => {
              const off = d.canComment === false;
              const tag = off ? (d.locked ? '（已锁定，不能回复）' : '（不能回复）') : d.locked ? '（已锁定）' : '';
              return `<option value="${esc(d.id)}"${off ? ' disabled' : ''}>#${d.number} ${esc(d.title.slice(0, 40))}${d.category ? ' · ' + esc(d.category) : ''}${tag}</option>`;
            })
            .join('')
        : '<option value="">（还没有讨论帖）</option>';
      // 选过哪个帖子就还是哪个（切走再回来、换仓库都记着，免得发到别的帖子里）；没选过的默认第一个能回复的
      const usable = list.filter((d) => d.canComment !== false);
      const pick = usable.find((d) => d.id === picked.get(repo.full_name)) || usable[0];
      if (pick) sel.value = pick.id;
    };
    if (st && st.discussions) return fill(st.discussions);
    sel.innerHTML = '<option value="">加载讨论帖…</option>';
    api('getDiscussions', repo.full_name)
      .then((d) => {
        const s2 = chatState.get(repo.full_name);
        if (s2) s2.discussions = d.discussions;
        fill(d.discussions);
      })
      .catch((err) => {
        if (current !== repo.full_name) return; // 已经换到别的仓库了
        sel.innerHTML = '<option value="">讨论帖加载失败</option>';
        MochiGit.toast(MochiGit.errorText(err), true);
      });
  }

  function insertAtCursor(text) {
    const ta = $('#composer-input');
    const s = ta.selectionStart;
    const e = ta.selectionEnd;
    ta.value = ta.value.slice(0, s) + text + ta.value.slice(e);
    ta.focus();
    ta.selectionStart = ta.selectionEnd = s + text.length;
  }

  const COMMENT_MAX = 60000; // 和主进程的上限一致
  let sending = false; // 确认框开着 / 请求没回来时，再按 Ctrl+Enter 不会发第二遍

  async function sendChat() {
    if (sending) return;
    const repo = repoInfo.get(current);
    if (!repo || !repo.has_discussions) return;
    const text = $('#composer-input').value.trim();
    if (!text) return MochiGit.toast('先写点什么');
    if (text.length > COMMENT_MAX) return MochiGit.toast(`内容太长了：一条评论最多 ${COMMENT_MAX} 个字符，现在是 ${text.length} 个`, true);
    const sel = $('#disc-select');
    if (!sel.value) return MochiGit.toast('这个仓库还没有讨论帖，可以先在浏览器里发起一个讨论', true);
    const opt = sel.options[sel.selectedIndex];
    if (!opt || opt.disabled) return MochiGit.toast('这个讨论帖已锁定，不能回复，换一个吧', true);
    sending = true;
    try {
      await doSend(repo, sel, opt, text);
    } finally {
      sending = false;
    }
  }

  async function doSend(repo, sel, opt, text) {
    const discId = sel.value; // 以确认框里写的这个帖子为准：确认框开着时下拉框被改选也不影响
    const discTitle = opt.textContent;
    const who = session.user ? '@' + session.user.login : '你的账号';
    const ok = await MochiGit.confirmDialog({
      title: '确认发送',
      message: `将以 ${who} 的身份，在 ${repo.real_name} 的讨论帖「${discTitle}」下公开发表评论：\n\n${text.slice(0, 300)}${text.length > 300 ? '…' : ''}\n\n所有人都能看到，确认发送吗？`,
      okText: '发送',
    });
    if (!ok) return;
    const btn = $('#btn-send');
    btn.disabled = true;
    try {
      const c = await api('postDiscussionComment', discId, text);
      // 只有输入框还是刚才那段话才清空（发送期间又改了就留着）；发送期间换了仓库，就清掉留给原来那个仓库的草稿
      if (current === repo.full_name) {
        if ($('#composer-input').value.trim() === text) $('#composer-input').value = '';
      } else if ((drafts.get(repo.full_name) || '').trim() === text) drafts.delete(repo.full_name);
      const st = chatState.get(repo.full_name);
      const d = st && st.discussions && st.discussions.find((x) => x.id === discId);
      if (d) d.comments += 1;
      if (st && st.messages) {
        st.messages.push({
          id: 'mine' + Date.now(),
          type: 'comment',
          time: (c && c.createdAt) || new Date().toISOString(),
          author: { login: session.user ? session.user.login : '我', avatar_url: session.user ? session.user.avatar_url : '' },
          role: session.user && session.user.login === repo.owner.login ? 'OWNER' : 'NONE',
          text,
          sub: discTitle.split(' ')[0],
          url: c && c.url,
          mine: true,
        });
        if (current === repo.full_name && currentTab === 'chat') {
          renderChatList(st);
          scrollChatBottom();
        }
      }
      MochiGit.toast('已发送');
    } catch (err) {
      MochiGit.toast(MochiGit.errorText(err), true);
    } finally {
      btn.disabled = false;
    }
  }

  function bindChat() {
    const sc = $('#chat-scroll');
    sc.addEventListener('scroll', () => {
      if (sc.scrollTop >= 40) olderFailed = false;
      else if (!olderFailed) loadOlder();
    });
    $('#disc-select').addEventListener('change', (e) => current && picked.set(current, e.target.value));
    sc.addEventListener('click', (e) => {
      if (e.target.closest('[data-act="older"]')) return loadOlder();
      const b = e.target.closest('.event');
      if (b && b.dataset.url && !openLink(b.dataset.url, e)) MochiGit.openExternal(b.dataset.url);
    });
    $('#composer-disabled').addEventListener('click', (e) => {
      if (e.target.closest('[data-act="issue"]')) {
        const repo = repoInfo.get(current);
        if (repo) MochiGit.openExternal(repo.html_url + '/issues/new');
      }
    });
    $('#composer-tools').addEventListener('click', (e) => {
      const b = e.target.closest('[data-ins]');
      if (!b) return;
      const k = b.dataset.ins;
      if (k === 'smile') {
        const r = b.getBoundingClientRect();
        const emojis = ['👍', '🎉', '❤️', '😄', '🚀', '👀', '🙏', '🤔'];
        MochiGit.contextMenu(r.left, r.top - 290, emojis.map((em) => ({ label: em, action: () => insertAtCursor(em) })), b);
      } else if (k === 'en') MochiGit.toEnglish(b, $('#composer-input'));
      else if (k === 'code') insertAtCursor('\n```\n\n```\n');
      else if (k === 'link') insertAtCursor('[文字](https://)');
      else if (k === 'image') insertAtCursor('![图片说明](https://)');
    });
    $('#btn-send').addEventListener('click', sendChat);
    $('#btn-send').title = `发送（${MochiGit.enterKey}）`;
    $('#composer-input').addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        sendChat();
      }
    });
  }

  // ---------- README ----------
  function fixReadmeLinks(frag, repo, readmePath) {
    const dir = readmePath.includes('/') ? readmePath.slice(0, readmePath.lastIndexOf('/') + 1) : '';
    const branch = repo.default_branch;
    const rawBase = `https://raw.githubusercontent.com/${repo.real_name}/${branch}/${dir}`;
    const blobBase = `https://github.com/${repo.real_name}/blob/${branch}/${dir}`;
    const isAbs = (u) => /^[a-z][a-z0-9+.-]*:/i.test(u) || u.startsWith('//');
    const pending = []; // 私有仓库：要在主进程带 token 读的图片 [{ img, path, ref }]
    frag.querySelectorAll('img[src]').forEach((img) => {
      const src = img.getAttribute('src');
      if (repo.private) {
        const own = ownImagePath(src, repo.real_name, dir, branch) || ownImagePath(src, repo.full_name, dir, branch);
        if (own) {
          img.removeAttribute('src'); // 不让浏览器去请求一个必定 404 的地址
          img.classList.add('img-loading');
          pending.push({ img, ...own });
          return;
        }
      }
      if (src && !isAbs(src)) {
        try {
          // /owner/repo/raw/main/x.png 这种站内绝对路径拼到 github.com（会重定向到 raw.githubusercontent.com）
          img.setAttribute('src', src.startsWith('/') ? 'https://github.com' + src : new URL(src, rawBase).href);
        } catch {
          img.removeAttribute('src');
        }
      }
    });
    // <picture> 的深色版图片、srcset 里的高清图：相对地址同样要补全，不然选中的是一个打不开的地址，图就空了。
    // 私有仓库的这些地址要带 token 才能读，去掉，用上面 <img> 的那张
    frag.querySelectorAll('source[srcset], img[srcset]').forEach((el) => {
      if (repo.private) {
        if (el.tagName === 'SOURCE') el.remove();
        else el.removeAttribute('srcset');
        return;
      }
      const list = el.getAttribute('srcset').split(/,\s+/).map((part) => {
        const [u, ...size] = part.trim().split(/\s+/);
        if (!u || isAbs(u)) return part.trim();
        try {
          return [u.startsWith('/') ? 'https://github.com' + u : new URL(u, rawBase).href, ...size].join(' ');
        } catch {
          return '';
        }
      });
      el.setAttribute('srcset', list.filter(Boolean).join(', '));
    });
    frag.querySelectorAll('a[href]').forEach((a) => {
      const href = a.getAttribute('href');
      if (!href || href.startsWith('#') || isAbs(href)) return;
      try {
        a.setAttribute('href', href.startsWith('/') ? 'https://github.com' + href : new URL(href, blobBase).href);
      } catch {
        a.removeAttribute('href');
      }
    });
    return pending;
  }

  // README 里的图片是不是这个仓库自己的文件：相对路径、/owner/repo/raw|blob/分支/路径、
  // github.com/owner/repo/raw|blob/…、raw.githubusercontent.com/owner/repo/分支/…。是的话返回 { path, ref }
  function ownImagePath(src, full, dir, branch) {
    if (!src) return null;
    const s = src.trim();
    if (/^(data|blob):/i.test(s)) return null;
    const isAbs = /^[a-z][a-z0-9+.-]*:/i.test(s) || s.startsWith('//');
    if (!isAbs && !s.startsWith('/')) {
      const clean = s.split(/[?#]/)[0];
      try {
        return { path: decodeURIComponent(dir + clean), ref: branch };
      } catch {
        return { path: dir + clean, ref: branch };
      }
    }
    let u;
    try {
      u = new URL(s, 'https://github.com/');
    } catch {
      return null;
    }
    const segs = u.pathname.split('/').filter(Boolean);
    const [owner, name] = full.split('/');
    const same = (a, b) => String(a).toLowerCase() === String(b).toLowerCase();
    let rest = null;
    let ref = null;
    if (u.hostname === 'github.com' && segs.length >= 5 && same(segs[0], owner) && same(segs[1], name) && (segs[2] === 'raw' || segs[2] === 'blob')) {
      ref = segs[3];
      rest = segs.slice(4);
    } else if (u.hostname === 'raw.githubusercontent.com' && segs.length >= 4 && same(segs[0], owner) && same(segs[1], name)) {
      ref = segs[2];
      rest = segs.slice(3);
    }
    if (!rest || !rest.length) return null;
    try {
      return { path: rest.map(decodeURIComponent).join('/'), ref };
    } catch {
      return { path: rest.join('/'), ref };
    }
  }

  // 一次最多读 3 张；页面换走了（换仓库、换标签）就不再读。读过的记在内存里，再打开 README 不重复请求
  const privateImageCache = new Map(); // `${full}|${ref}|${path}` → data: 地址（最多留 60 张）
  async function loadPrivateImages(pending, full) {
    let i = 0;
    const worker = async () => {
      while (i < pending.length) {
        const item = pending[i++];
        if (current !== full) return;
        const key = `${full}|${item.ref}|${item.path}`;
        try {
          let url = privateImageCache.get(key);
          if (!url) {
            url = (await api('getRepoImage', full, item.path, item.ref)).dataUrl;
            privateImageCache.set(key, url);
            if (privateImageCache.size > 60) privateImageCache.delete(privateImageCache.keys().next().value);
          }
          item.img.src = url;
        } catch {
          item.img.classList.add('img-broken');
          item.img.title = '图片读不出来：' + item.path;
        } finally {
          item.img.classList.remove('img-loading');
        }
      }
    };
    await Promise.all([worker(), worker(), worker()]);
  }

  // README、发布上面的一条：目录、查找、翻译。滚下去也还在
  function readBar(pane, { left = '', toc = false }) {
    const bar = document.createElement('div');
    bar.className = 'read-bar';
    bar.innerHTML = `${left}<span class="grow"></span>${toc ? `<button class="btn small" data-rd="toc" aria-haspopup="true" title="跳到某一节">${icons.menu}目录</button>` : ''}<button class="btn small icon" data-rd="find" title="查找（${MochiGit.modKey}F）" aria-label="查找">${icons.search}</button><button class="btn small" data-rd="tr">${icons.languages}<span class="lbl">翻译</span></button>`;
    pane.prepend(bar);
    const kind = pane.id.slice(5);
    if (translators.has(kind)) translators.get(kind).reset();
    const tr = MochiGit.createTranslate({ roots: () => [...pane.querySelectorAll('.md')], btn: bar.querySelector('[data-rd="tr"]'), onShow: () => find.refresh() });
    translators.set(kind, tr);
    bar.addEventListener('click', (e) => {
      const b = e.target.closest('[data-rd]');
      if (!b) return;
      if (b.dataset.rd === 'find') find.open();
      else if (b.dataset.rd === 'tr') tr.click(e);
      else if (b.dataset.rd === 'toc') MochiGit.tocMenu(b, pane.querySelector('.md'), pane);
    });
  }

  async function loadReadme(repo) {
    const pane = $('#pane-readme');
    const full = repo.full_name;
    pane.innerHTML = MochiGit.skeleton('正在加载 README…', { rows: 6, avatar: false });
    try {
      const r = await cached(full, 'readme', () => api('getReadme', full, repo.default_branch));
      if (current !== full || currentTab !== 'readme') return;
      if (r.missing) {
        pane.innerHTML = MochiGit.emptyHtml('这个仓库没有 README。', 'book');
        return;
      }
      const frag = r.html ? MochiGit.htmlFragment(r.html) : MochiGit.mdFragment(r.text);
      const pendingImages = fixReadmeLinks(frag, repo, r.path || 'README.md');
      const box = document.createElement('div');
      box.className = 'md readme';
      box.appendChild(frag);
      pane.replaceChildren(box);
      readBar(pane, { left: `<div class="readme-path">${icons.book}<span class="file">${esc(r.path || 'README.md')}</span><span class="branch">${esc(repo.default_branch || '')}</span></div>`, toc: box.querySelectorAll('h1, h2, h3').length > 2 });
      restoreReadPos(full, 'readme');
      if (pendingImages.length) loadPrivateImages(pendingImages, full);
    } catch (err) {
      if (current === full) pane.innerHTML = MochiGit.errorView(err);
    }
  }

  // ---------- 概况 ----------
  async function loadOverview(repo) {
    const pane = $('#pane-overview');
    const full = repo.full_name;
    pane.innerHTML = MochiGit.skeleton('正在统计…', { rows: 5, avatar: false });
    try {
      // 下载量用「发布」里的数；那边没拿到不影响看别的
      const [o, releases] = await Promise.all([cached(full, 'overview', () => api('getOverview', full)), cached(full, 'releases', () => api('getReleases', full)).catch(() => null)]);
      if (current !== full || currentTab !== 'overview') return;
      pane.replaceChildren(MochiGit.overviewView(o, repo, releases, MochiGit.judgeSections({ full, topics: o.topics, open: (name) => openRepo(name, 'overview') })));
      restoreReadPos(full, 'overview');
    } catch (err) {
      if (current === full && currentTab === 'overview') pane.innerHTML = MochiGit.errorView(err);
    }
  }

  // ---------- 发布 ----------
  async function loadReleases(repo) {
    const pane = $('#pane-releases');
    const full = repo.full_name;
    pane.innerHTML = MochiGit.skeleton('正在加载发布…', { rows: 4, avatar: false });
    try {
      const list = await cached(full, 'releases', () => api('getReleases', full));
      if (current !== full || currentTab !== 'releases') return;
      // 能写的仓库：上面多一个「发新版本」（release-form.js）
      const addNew = () => {
        if (!repo.can_push || repo.archived || MochiGit.isMobile || !window.mochigit.relForm) return;
        pane.insertAdjacentHTML('afterbegin', `<div class="rel-bar"><button class="btn small primary" data-new-rel>${icons.tag}发新版本</button></div>`);
        pane.querySelector('[data-new-rel]').addEventListener('click', () => detail.open(full, 'release', 'new'));
      };
      if (!list.length) {
        pane.innerHTML = MochiGit.emptyHtml('还没有发布过版本', 'tag');
        return addNew();
      }
      pane.innerHTML = list
        .map(
          (r, i) => `<div class="release" data-i="${i}">
        <div class="release-head">
          <span class="rname" data-url="${esc(r.url)}">${esc(r.name)}</span>
          <span class="tag">${icons.tag}${esc(r.tag)}</span>
          ${r.prerelease ? '<span class="pill">预发布</span>' : ''}
          <span class="when">${esc(r.author.login || '')} · ${esc(MochiGit.chatTime(r.time))}</span>
          ${list[i + 1] ? `<button class="btn small" data-cmp="${esc(`${list[i + 1].tag}...${r.tag}`)}" title="和上一版（${esc(list[i + 1].tag)}）比，改了什么">${icons.compare}和上一版比</button>` : ''}
          ${r.body ? `<button class="btn small" data-ask="${i}" title="让 AI 挑重点讲讲这次更新">${icons.sparkles}问 AI</button>` : ''}
        </div>
        <div class="md">${r.body ? MochiGit.renderMarkdown(r.body) : '<span class="muted">没有发布说明</span>'}</div>
        ${MochiGit.assetsHtml(r.assets, r.pick, { name: `${full.split('/')[1]}-${r.tag.replace(/[\\/]/g, '-')}.zip`, url: `https://github.com/${full}/archive/refs/tags/${r.tag.split('/').map(encodeURIComponent).join('/')}.zip` })}
      </div>`
        )
        .join('');
      readBar(pane, { left: `<span class="read-note">最近 ${list.length} 次发布</span>` });
      addNew();
      restoreReadPos(full, 'releases');
      pane.querySelectorAll('.rname').forEach((el) => el.addEventListener('click', () => MochiGit.openExternal(el.dataset.url)));
      pane.querySelectorAll('[data-cmp]').forEach((b) => b.addEventListener('click', () => detail.open(full, 'cmp', b.dataset.cmp)));
      pane.querySelectorAll('[data-ask]').forEach((b) => b.addEventListener('click', () => MochiGit.askAi.menu(b, 'release', (q) => askAi(full, q, MochiGit.askAi.release(list[Number(b.dataset.ask)])))));
    } catch (err) {
      if (current === full) pane.innerHTML = MochiGit.errorView(err);
    }
  }

  // ---------- 文件 ----------
  function buildChildren(tree) {
    const children = new Map(); // dir → [entries]
    children.set('', []);
    for (const t of tree) {
      const idx = t.path.lastIndexOf('/');
      const parent = idx < 0 ? '' : t.path.slice(0, idx);
      if (!children.has(parent)) children.set(parent, []);
      children.get(parent).push(t);
      if (t.type === 'tree' && !children.has(t.path)) children.set(t.path, []);
    }
    for (const list of children.values()) {
      list.sort((a, b) => (a.type !== b.type ? (a.type === 'tree' ? -1 : 1) : a.path.localeCompare(b.path)));
    }
    return children;
  }

  // 名字里包含的排前面，其次是路径里包含的，再次是字母按顺序都有的（gpc → GitPullCommit）；短的在前
  function findFiles(tree, query) {
    const q = query.toLowerCase().replace(/\\/g, '/');
    const loose = (s) => {
      let i = 0;
      for (const ch of s) if (ch === q[i]) i++;
      return i === q.length;
    };
    const out = [];
    for (const t of tree) {
      if (t.type !== 'blob') continue;
      const p = t.path.toLowerCase();
      const name = p.slice(p.lastIndexOf('/') + 1);
      const score = name.startsWith(q) ? 0 : name.includes(q) ? 1 : p.includes(q) ? 2 : loose(name) ? 3 : loose(p) ? 4 : 9;
      if (score < 9) out.push([score, t.path.length, t]);
    }
    const best = out.some((x) => x[0] < 3) ? out.filter((x) => x[0] < 3) : out; // 有对得上的就不列勉强沾边的
    return best.sort((a, b) => a[0] - b[0] || a[1] - b[1]).map((x) => x[2]);
  }

  function renderTree(full) {
    const data = cache.get(`${full}|${treeKey(full)}`);
    const rb = $('#file-ref');
    rb.querySelector('span').textContent = refOf(full) || '分支';
    rb.classList.toggle('on', refs.has(full));
    $('#file-cmp').classList.toggle('hidden', !refs.has(full));
    $('#file-new').classList.toggle('hidden', !canEdit(repoInfo.get(full)));
    if (!data) return;
    if (codeHits && codeHits.full === full) return void ($('#file-tree').innerHTML = MochiGit.codeHitsHtml(codeHits.r, codeHits.q));
    const ts = treeState.get(full) || { expanded: new Set(), selected: '' };
    treeState.set(full, ts);
    if (!data.children) data.children = buildChildren(data.tree);
    const rows = [];
    const walk = (dir, depth) => {
      for (const t of data.children.get(dir) || []) {
        if (t.type !== 'tree' && t.type !== 'blob') continue;
        const name = t.path.slice(t.path.lastIndexOf('/') + 1);
        const isDir = t.type === 'tree';
        const open = ts.expanded.has(t.path);
        // 缩进线：每一层一条竖线
        const guides = '<span class="guide"></span>'.repeat(depth);
        rows.push(`<div class="tree-row ${isDir ? 'dir' : ''} ${open ? 'open' : ''} ${ts.selected === t.path ? 'active' : ''}" data-path="${esc(t.path)}" data-type="${t.type}">
          ${guides}<span class="arrow">${isDir ? icons.chevronRight : ''}</span>${MochiGit.fileIcon(name, isDir, open)}<span class="ellipsis">${esc(name)}</span></div>`);
        if (isDir && open) walk(t.path, depth + 1);
      }
    };
    const q = $('#file-find').value.trim();
    if (q) {
      // 找文件：不管在哪个文件夹，把名字对得上的平着列出来
      const hits = findFiles(data.tree, q);
      $('#file-tree').innerHTML = hits.length
        ? hits.slice(0, 200).map((t) => {
            const cut = t.path.lastIndexOf('/') + 1;
            return `<div class="tree-row hit ${ts.selected === t.path ? 'active' : ''}" data-path="${esc(t.path)}" data-type="blob" title="${esc(t.path)}">${MochiGit.fileIcon(t.path.slice(cut), false)}<span class="ellipsis"><b>${esc(t.path.slice(cut))}</b> <span class="muted">${esc(t.path.slice(0, cut))}</span></span></div>`;
          }).join('') + (hits.length > 200 ? `<div class="empty">还有 ${hits.length - 200} 个，多打几个字</div>` : '')
        : MochiGit.emptyHtml('没有这个名字的文件', 'search');
      if (q.length > 1) $('#file-tree').insertAdjacentHTML('beforeend', `<button class="tree-code" data-code title="搜的是文件里面的内容">${icons.search}<span>在代码里搜「${esc(q)}」</span></button>`);
      return;
    }
    walk('', 0);
    $('#file-tree').innerHTML =
      (data.truncated ? '<div class="error-box" style="margin:6px">文件太多，GitHub 返回的树不完整。</div>' : '') + (rows.join('') || MochiGit.emptyHtml('空仓库', 'folder'));
  }

  async function loadFiles(repo) {
    const full = repo.full_name;
    const ts = treeState.get(full);
    if (!cache.has(`${full}|${treeKey(full)}`)) {
      $('#file-tree').innerHTML = MochiGit.skeleton('加载文件树…', { rows: 8, avatar: false });
      $('#file-view').innerHTML = '';
    }
    try {
      const ref = refOf(full);
      await cached(full, treeKey(full), () => api('getTree', full, ref));
      if (ref !== refOf(full)) return; // 等的时候又换了一个
    } catch (err) {
      if (current === full) $('#file-tree').innerHTML = MochiGit.errorView(err);
      return;
    }
    if (current !== full || currentTab !== 'files') return;
    renderTree(full);
    if (ts && ts.selected) showFile(full, ts.selected);
    else $('#file-view').innerHTML = cache.get(`${full}|${treeKey(full)}`).tree.length ? MochiGit.emptyHtml(MochiGit.isMobile ? '点上面的文件查看内容' : '点左边的文件查看内容', 'fileCode') : '';
  }

  async function showFile(full, path) {
    const repo = repoInfo.get(full);
    const view = $('#file-view');
    // 点得快的时候，先点的那个文件可能后回来，不能盖掉现在选中的
    const ref = refOf(full);
    const still = () => current === full && (treeState.get(full) || {}).selected === path && refOf(full) === ref;
    view.innerHTML = MochiGit.skeleton('加载文件…', { rows: 6, avatar: false });
    try {
      const f = await cached(full, fileKey(full, path), () => api('getFile', full, path, ref));
      if (!still()) return;
      const name = path.slice(path.lastIndexOf('/') + 1);
      const text = f.kind === 'text' ? f.text.replace(/\r\n/g, '\n') : '';
      const kind = !text ? '' : /\.(md|markdown|mdown)$/i.test(name) ? 'md' : /\.ipynb$/i.test(name) ? 'nb' : /\.svg$/i.test(name) ? 'svg' : /\.(mmd|mermaid)$/i.test(name) ? 'mmd' : MochiGit.isTable(name) ? 'table' : '';
      const raw = !kind || rawView;
      const lines = text.split('\n');
      const head = `<div class="file-head">${MochiGit.fileIcon(name, false)}<span class="path" title="${esc(path)}">${esc(path)}</span><span class="size">${text ? `${lines.length} 行 · ` : ''}${MochiGit.fmtSize(f.size)}</span>
        ${kind ? `<button class="btn small ${raw ? '' : 'on'}" data-file="view" title="${raw ? '看排好版的样子' : '看原文'}">${raw ? '预览' : '源码'}</button>` : ''}${text ? `<button class="btn small icon" data-file="ask" aria-haspopup="true" title="问 AI：让它看着这个文件回答" aria-label="问 AI">${icons.sparkles}</button>` : ''}${text && raw ? `<button class="btn small ${wrapCode ? 'on' : ''}" data-file="wrap" title="长的行自动换行">换行</button>` : ''}${text !== '' && canEdit(repo) ? `<button class="btn small icon" data-file="edit" title="改这个文件：能写的直接提交，别人的仓库提 PR" aria-label="改这个文件">${icons.edit}</button>` : ''}${text && raw && session.user && !session.offline ? `<button class="btn small" data-file="blame" title="每一行是谁、什么时候写的">谁写的</button>` : ''}<button class="btn small icon" data-file="history" title="这个文件改过几次" aria-label="改动历史">${icons.clock}</button>${text ? '<button class="btn small" data-file="copy" title="复制整个文件的内容">复制</button>' : ''}<a href="${esc(f.html_url)}" data-out="1" title="在浏览器打开">${icons.external}</a></div>`;
      if (f.kind === 'text' && !f.text) {
        view.innerHTML = `${head}<div class="empty">这是一个空文件。</div>`;
      } else if (f.kind === 'text' && !raw) {
        view.innerHTML = `${head}<div class="file-doc"></div>`;
        const doc = view.querySelector('.file-doc');
        if (kind === 'table') doc.append(MochiGit.tableView(name, text));
        else if (kind === 'svg') doc.innerHTML = `<div class="file-img"><img src="data:image/svg+xml;charset=utf-8,${esc(encodeURIComponent(text))}" alt="${esc(path)}"></div>`;
        else if (kind === 'mmd') doc.innerHTML = MochiGit.diagramHtml(text);
        else {
          const box = document.createElement('div');
          box.className = 'md readme';
          box.append(kind === 'nb' ? MochiGit.notebookView(text) : MochiGit.mdFragment(text));
          const pending = fixReadmeLinks(box, { ...repo, default_branch: ref }, path);
          doc.append(box);
          if (pending.length) loadPrivateImages(pending, full);
        }
      } else if (f.kind === 'text') {
        const shown = lines.slice(0, 5000);
        const html = MochiGit.highlightLines(shown.join('\n'), name) || shown.map((l) => esc(l));
        view.innerHTML = `${head}<pre class="code ${wrapCode ? 'wrap' : ''}">${html.map((l) => `<span class="ln">${l || ' '}</span>`).join('')}</pre>${
          lines.length > 5000 ? `<div class="empty">文件有 ${lines.length} 行，只显示前 5000 行。</div>` : ''
        }`;
      } else if (f.kind === 'dir') {
        view.innerHTML = '<div class="empty">这是一个文件夹，在左边点开看里面的文件。</div>';
      } else if (f.kind === 'image') {
        view.innerHTML = `${head}<div class="file-img"><img src="${esc(f.dataUrl)}" alt="${esc(path)}"></div>`;
      } else if (f.kind === 'binary') {
        view.innerHTML = `${head}<div class="empty">这是二进制文件，没法在这里显示。<br><a href="${esc(f.html_url)}">在浏览器打开</a></div>`;
      } else {
        view.innerHTML = `${head}<div class="empty">文件太大（超过 6 MB），请<a href="${esc(f.html_url)}" data-out="1">在浏览器打开</a>。</div>`;
      }
      view.scrollTop = 0;
      find.refresh();
      if (goLine && goLine.path === path) {
        // 从搜代码的结果点进来：跳到那一行，亮一下
        const n = !raw ? -1 : goLine.line ? Math.min(goLine.line, lines.length) - 1 : lines.findIndex((l) => l.includes(goLine.text));
        const el = n >= 0 && view.querySelectorAll('.code .ln')[n];
        if (el) {
          el.scrollIntoView({ block: 'center' });
          el.classList.add('flash');
          setTimeout(() => el.classList.remove('flash'), 1800);
        }
        goLine = null;
      }
    } catch (err) {
      if (still()) view.innerHTML = MochiGit.errorView(err);
    }
  }
  let goLine = null; // 打开文件以后要跳到的那一行 { path, text } 或 { path, line }
  let rawView = localStorage.getItem('mochigit.rawView') === '1'; // Markdown、笔记本：看源码还是看排好版的
  let wrapCode = localStorage.getItem('mochigit.wrapCode') === '1';

  // 点了 README 里指向本仓库文件的链接：到「文件」里打开它
  const canEdit = (repo) => !!repo && !!session.user && !session.offline && !repo.archived;
  function openFile(path, keepRef) {
    const full = current;
    if (!keepRef) refs.delete(full); // README 里的链接说的是默认分支
    codeHits = null;
    const ts = treeState.get(full) || { expanded: new Set(), selected: '' };
    treeState.set(full, ts);
    ts.selected = path;
    for (let i = path.indexOf('/'); i > 0; i = path.indexOf('/', i + 1)) ts.expanded.add(path.slice(0, i));
    switchTab('files');
  }

  // 换一个分支或版本看。选的文件在那边也有就接着看它
  function setRef(ref) {
    const full = current;
    const repo = repoInfo.get(full);
    if (!repo || ref === refOf(full)) return;
    ref === repo.default_branch ? refs.delete(full) : refs.set(full, ref);
    codeHits = null;
    renderTree(full);
    loadFiles(repo);
  }
  // 链接里的「分支/路径」：分支名自己也可能带 /，对着真有的分支和版本找最长的那个；找不到就去浏览器
  async function openFileAt(rest, url) {
    const full = current;
    const all = await cached(full, 'refs', () => api('getRefs', full)).catch(() => null);
    if (full !== current) return;
    const sha = /^([0-9a-f]{40})\//i.exec(rest);
    const ref = sha ? sha[1] : all && [...all.branches, ...all.tags].filter((r) => rest.startsWith(r + '/')).sort((a, b) => b.length - a.length)[0];
    if (!ref) return MochiGit.openExternal(url);
    const repo = repoInfo.get(full) || {};
    ref === repo.default_branch ? refs.delete(full) : refs.set(full, ref);
    openFile(rest.slice(ref.length + 1), true);
  }
  async function searchCode(q) {
    const full = current;
    $('#file-tree').innerHTML = MochiGit.skeleton('正在代码里搜…', { rows: 5, avatar: false });
    try {
      const r = await cached(full, 'code:' + q, () => api('searchCode', full, q));
      if (full !== current) return;
      codeHits = { full, q, r };
      renderTree(full);
      const first = $('#file-tree [data-cs-open]');
      if (first) first.focus({ preventScroll: true });
    } catch (err) {
      if (full === current) $('#file-tree').innerHTML = MochiGit.errorView(err);
    }
  }

  function bindFiles() {
    const box = $('#file-find');
    $('#file-ref').insertAdjacentHTML('afterbegin', icons.branch);
    $('#file-cmp').innerHTML = icons.compare;
    $('#file-new').innerHTML = icons.filePlus;
    $('#file-new').addEventListener('click', () => {
      // 放在正看着的那个文件旁边
      const sel = (treeState.get(current) || {}).selected || '';
      detail.open(current, 'edit', MochiGit.editId(refOf(current), '', sel.includes('/') ? sel.slice(0, sel.lastIndexOf('/')) : ''));
    });
    $('#file-ref').addEventListener('click', () => {
      const repo = repoInfo.get(current);
      if (repo) MochiGit.refPicker($('#file-ref'), { full: current, now: refOf(current), main: repo.default_branch, onPick: setRef });
    });
    $('#file-zip').innerHTML = icons.download;
    $('#file-zip').addEventListener('click', async (e) => {
      const full = current;
      const repo = repoInfo.get(full);
      const ref = refOf(full);
      if (!repo || !ref) return;
      const all = await cached(full, 'refs', () => api('getRefs', full)).catch(() => ({ tags: [], branches: [] }));
      const kind = all.tags.includes(ref) && !all.branches.includes(ref) ? 'tags' : 'heads';
      const url = `https://github.com/${full}/archive/refs/${kind}/${ref.split('/').map(encodeURIComponent).join('/')}.zip`;
      if (MochiGit.canDownload && !repo.private && !e.ctrlKey) MochiGit.startDownload({ url, name: `${full.split('/')[1]}-${ref.replace(/[\\/]/g, '-')}.zip`, size: 0, digest: '' });
      else MochiGit.openExternal(url);
    });
    $('#file-cmp').addEventListener('click', () => detail.open(current, 'cmp', `${repoInfo.get(current).default_branch}...${refOf(current)}`));
    if (MochiGit.isMac) box.placeholder = '找文件（⌘P）';
    if (MochiGit.isMobile) box.placeholder = '找文件';
    box.addEventListener('input', () => current && ((codeHits = null), renderTree(current)));
    box.addEventListener('keydown', (e) => {
      if (e.isComposing) return;
      const rows = [...document.querySelectorAll('#file-tree .hit')];
      const i = rows.findIndex((r) => r.classList.contains('active'));
      if (e.key === 'Enter' && rows.length) rows[Math.max(0, i)].click();
      else if (e.key === 'Enter' && box.value.trim().length > 1) searchCode(box.value.trim());
      else if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && rows.length) {
        const n = rows[Math.min(rows.length - 1, Math.max(0, i + (e.key === 'ArrowDown' ? 1 : -1)))];
        n.click();
        const again = $(`#file-tree .hit.active`);
        if (again) again.scrollIntoView({ block: 'nearest' });
      } else if (e.key === 'Escape' && box.value) {
        box.value = '';
        codeHits = null;
        renderTree(current);
      } else return;
      e.preventDefault();
      e.stopPropagation();
    });
    document.addEventListener('keydown', (e) => {
      if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || e.key.toLowerCase() !== 'p' || !current || document.querySelector('.modal-mask')) return;
      e.preventDefault();
      if (currentTab !== 'files' || detail.isOpen()) switchTab('files');
      box.focus();
      box.select();
    });
    $('#file-view').addEventListener('mousedown', (e) => e.target.closest('[data-file="ask"]') && e.preventDefault()); // 选中的字别没了
    $('#file-view').addEventListener('click', async (e) => {
      const ts = treeState.get(current);
      const path = ts && ts.selected;
      const f = path && cache.get(`${current}|${fileKey(current, path)}`);
      const b = e.target.closest('[data-file]');
      if (b && f) {
        const act = b.dataset.file;
        if (act === 'blame') {
          const pre = $('#file-view pre.code');
          if (pre.classList.contains('blame')) {
            pre.querySelectorAll('.bl').forEach((x) => x.remove());
            pre.classList.remove('blame');
            return b.classList.remove('on');
          }
          const at = current;
          b.disabled = true;
          try {
            await MochiGit.blameView(pre, at, path, refOf(at), () => at === current, (sha) => detail.open(at, 'commit', sha));
            b.classList.add('on');
          } catch (err) {
            MochiGit.toast(MochiGit.errorText(err), true);
          }
          b.disabled = false;
          return;
        }
        if (act === 'edit') return detail.open(current, 'edit', MochiGit.editId(refOf(current), path));
        if (act === 'history') {
          const at = current;
          return MochiGit.historyView($('#file-view'), {
            full: at, path, ref: refOf(at),
            alive: () => at === current && (treeState.get(at) || {}).selected === path && !!$('#file-view .hs-list'),
            onOpen: (sha) => detail.open(at, 'commit', sha),
            onBack: () => showFile(at, path),
          });
        }
        if (act === 'copy') return api('copyText', f.text).then(() => MochiGit.toast('已复制整个文件'), (err) => MochiGit.toast(MochiGit.errorText(err), true));
        if (act === 'ask') {
          // 选中了几行：可以只问那几行
          const picked = window.getSelection();
          const some = picked && !picked.isCollapsed && $('#file-view').contains(picked.anchorNode) ? String(picked).trim().slice(0, 6000) : '';
          const at = current;
          return MochiGit.askAi.menu(b, 'file', (q) => askAi(at, q, MochiGit.askAi.file(path, f.text)), some ? [['解释选中的这几行', `解释这几行在做什么：\n\n${some}`]] : []);
        }
        if (act === 'view') localStorage.setItem('mochigit.rawView', (rawView = !rawView) ? '1' : '');
        if (act === 'wrap') localStorage.setItem('mochigit.wrapCode', (wrapCode = !wrapCode) ? '1' : '');
        const top = act === 'wrap' ? $('#file-view').scrollTop : 0;
        await showFile(current, path);
        $('#file-view').scrollTop = top;
        return;
      }
      // 点行号：复制这一行的链接
      const ln = !e.target.closest('.bl') && e.target.closest('.ln');
      if (!ln || !f || ln.closest('.blame') || e.clientX - ln.getBoundingClientRect().left > 48) return;
      const n = [...ln.parentElement.children].indexOf(ln) + 1;
      api('copyText', `${f.html_url}#L${n}`).then(() => MochiGit.toast(`已复制第 ${n} 行的链接`), (err) => MochiGit.toast(MochiGit.errorText(err), true));
    });
    $('#file-tree').addEventListener('click', (e) => {
      if (e.target.closest('[data-code]')) return searchCode(box.value.trim());
      if (e.target.closest('[data-cs="back"]')) return (codeHits = null), renderTree(current), box.focus();
      const hit = codeHits && e.target.closest('[data-cs-open]');
      if (hit) {
        const x = codeHits.r.items[Number(hit.dataset.csOpen)];
        const part = hit.dataset.k !== undefined ? x.parts[Number(hit.dataset.k)] : null;
        goLine = part ? { path: x.path, text: MochiGit.hitLine(part) } : null;
        refs.delete(current); // GitHub 搜的是默认分支
        const ts = treeState.get(current);
        ts.selected = x.path;
        document.querySelectorAll('#file-tree .cs-path').forEach((b) => b.classList.toggle('on', b.dataset.csOpen === hit.dataset.csOpen));
        return showFile(current, x.path);
      }
      const row = e.target.closest('.tree-row');
      if (!row || !current) return;
      const ts = treeState.get(current);
      const p = row.dataset.path;
      if (row.dataset.type === 'tree') {
        if (ts.expanded.has(p)) ts.expanded.delete(p);
        else ts.expanded.add(p);
        renderTree(current);
      } else {
        ts.selected = p;
        renderTree(current);
        showFile(current, p);
      }
    });
  }

  // ---------- Issues & PR ----------
  async function loadTasks(repo) {
    const full = repo.full_name;
    const kind = taskKind;
    const state = $('#task-state').value;
    const list = $('#task-list');
    if (kind === 'disc') return loadDiscs(full, state, list);
    // 切换得快的时候，先选的可能后回来：不是现在选的就不显示
    const still = () => current === full && currentTab === 'tasks' && taskKind === kind && $('#task-state').value === state;
    list.innerHTML = MochiGit.skeleton('加载中…', { rows: 6, avatar: false });
    try {
      const items = await cached(full, `tasks:${kind}:${state}`, () => api('listIssues', full, { kind, state }));
      if (!still()) return;
      const STATE = { open: '未关闭', closed: '已关闭', merged: '已合并' };
      list.innerHTML = items.length
        ? items
            .map(
              (t) => `<div class="task" data-url="${esc(t.url)}">
          <span class="state ${esc(t.state)}"><i></i>${STATE[t.state] || esc(t.state)}</span>
          <div class="mid">
            <div class="t"><span${MochiGit.zhAttr(t.title)}>${esc(MochiGit.zhText(t.title))}</span>${t.labels.map((l) => `<span class="label"><i style="background:#${/^[0-9a-f]{6}$/i.test(l.color) ? l.color : '999999'}"></i>${esc(l.name)}</span>`).join('')}</div>
            <div class="m">#${t.number} · ${esc(t.user.login || '')} · ${esc(MochiGit.relTime(t.time))}更新${t.comments != null ? ` · ${t.comments} 条评论` : ''}</div>
          </div></div>`
            )
            .join('')
        : MochiGit.emptyHtml(`没有${kind === 'pr' ? ' PR' : ' Issue'}`, kind === 'pr' ? 'gitPr' : 'issue');
    } catch (err) {
      if (still()) list.innerHTML = MochiGit.errorView(err);
    }
  }

  // 「讨论」：和 Issue 一样的一行一条
  async function loadDiscs(full, state, list) {
    const still = () => current === full && currentTab === 'tasks' && taskKind === 'disc' && $('#task-state').value === state;
    list.innerHTML = MochiGit.skeleton('加载中…', { rows: 6, avatar: false });
    try {
      const r = await cached(full, `tasks:disc:${state}`, () => api('listDiscussions', full, { state }));
      if (!still()) return;
      const STATE = { open: '进行中', closed: '已关闭', answered: '已解答', asking: '等人回答' };
      list.innerHTML = !r.enabled
        ? MochiGit.emptyHtml('这个仓库没有开「讨论」', 'message')
        : r.list.length
          ? r.list.map((t) => `<div class="task" data-url="${esc(t.url)}"><span class="state ${esc(t.state)}"><i></i>${STATE[t.state]}</span><div class="mid"><div class="t"><span${MochiGit.zhAttr(t.title)}>${esc(MochiGit.zhText(t.title))}</span>${t.category ? `<span class="label">${esc(t.category)}</span>` : ''}</div><div class="m">#${t.number} · ${esc(t.user.login)} · ${esc(MochiGit.relTime(t.time))}更新 · ${t.comments} 条评论${t.votes ? ` · ${t.votes} 人赞成` : ''}</div></div></div>`).join('')
          : MochiGit.emptyHtml('没有讨论', 'message');
    } catch (err) {
      if (still()) list.innerHTML = MochiGit.errorView(err);
    }
  }

  // 群聊：按类型看、跳到新的
  function bindChatKinds() {
    $('#chat-kinds').addEventListener('click', (e) => {
      if (e.target.closest('[data-talk]')) return detail.open(current, 'talk', 'all');
      const b = e.target.closest('[data-ck]');
      if (b && b.dataset.ck !== chatKind) setChatKind(b.dataset.ck);
    });
    // 右键一条消息：稍后看、复制链接、去浏览器
    $('#chat-list').addEventListener('contextmenu', (e) => {
      const ev = e.target.closest('.event');
      const st = chatState.get(current);
      const m = ev && st && st.messages.find((x) => x.id === ev.closest('.msg').dataset.id);
      if (!m || !m.url || String(window.getSelection() || '').trim()) return;
      e.preventDefault();
      const full = current;
      const g = MochiGit.parseGitHub(m.url);
      const tab = g && ['thread', 'commit', 'disc'].includes(g.kind) ? `${g.kind}:${g.id}` : m.type === 'release' ? 'releases' : '';
      MochiGit.contextMenu(e.clientX, e.clientY, [
        ...(tab ? [{ label: '稍后看…', action: () => MochiGit.laterMenu(e.clientX, e.clientY, { full, tab, title: String(m.text || '').split('\n')[0] }) }, 'sep'] : []),
        { label: '复制链接', action: () => api('copyText', m.url).then(() => MochiGit.toast('复制好了'), (err) => MochiGit.toast(MochiGit.errorText(err), true)) },
        { label: '在浏览器打开', action: () => MochiGit.openExternal(m.url) },
      ]);
    });
    $('#chat-jump').addEventListener('click', () => {
      const sep = $('#chat-list .new-sep');
      $('#chat-jump').classList.add('hidden');
      if (sep) sep.scrollIntoView({ block: 'start', behavior: document.documentElement.dataset.motion === 'reduce' ? 'auto' : 'smooth' });
    });
    $('#chat-scroll').addEventListener('scroll', () => {
      const b = $('#chat-jump');
      if (b.classList.contains('hidden')) return;
      const sep = $('#chat-list .new-sep');
      if (!sep || sep.getBoundingClientRect().bottom > $('#chat-scroll').getBoundingClientRect().top) b.classList.add('hidden');
    });
  }

  function bindTasks() {
    bindChatKinds();
    $('#task-new').addEventListener('click', () => current && onQuick('issue'));
    $('#task-kind').addEventListener('click', (e) => {
      const b = e.target.closest('[data-kind]');
      if (!b) return;
      taskKind = b.dataset.kind;
      document.querySelectorAll('#task-kind button').forEach((x) => x.classList.toggle('on', x === b));
      const repo = repoInfo.get(current);
      if (repo) loadTasks(repo);
    });
    $('#task-state').addEventListener('change', () => {
      const repo = repoInfo.get(current);
      if (repo) loadTasks(repo);
    });
    $('#task-list').addEventListener('click', (e) => {
      const t = e.target.closest('.task');
      if (t && !openLink(t.dataset.url, e)) MochiGit.openExternal(t.dataset.url);
    });
  }

  // ---------- 设置 ----------
  // 笔记写了没点「保存笔记」就离开（切标签、换仓库、点刷新、关窗口、手机切到后台）也不能丢：停笔一秒自动存，离开时再存一次。
  // 整篇删空的不自动存（存空的等于删掉这篇笔记），点「保存笔记」才算
  let note = null; // 正在编辑的笔记 { full, input, msg, saved: 上次存下的内容 }
  let noteTimer = null;
  async function saveNote(byHand) {
    clearTimeout(noteTimer);
    const n = note;
    if (!n) return;
    const text = n.input.value;
    if (byHand !== true && (text === n.saved || !text.trim())) return;
    const before = n.saved;
    n.saved = text;
    try {
      await api('saveNote', n.full, text);
      if (n.input.value === text) n.msg.textContent = '已保存 ' + MochiGit.listTime(new Date().toISOString());
    } catch (err) {
      n.saved = before;
      MochiGit.toast(MochiGit.errorText(err), true);
    }
  }
  window.addEventListener('beforeunload', () => saveNote());
  window.addEventListener('pagehide', () => saveNote());
  document.addEventListener('visibilitychange', () => document.hidden && saveNote());

  // offErr：连不上网、仓库信息没拿到。会话设置都要向 GitHub 要资料，先不显示；笔记在本机，照样能看能改
  async function loadSettings(repo, offErr) {
    await saveNote();
    const pane = $('#pane-settings');
    // 只在本面板里找元素：别的面板里的外部内容可能带同名 id
    const q = (sel) => pane.querySelector(sel);
    const full = repo.full_name;
    pane.innerHTML = MochiGit.skeleton('加载中…', { rows: 4, avatar: false });
    const real = repo.real_name;
    let noteText = '';
    try {
      noteText = await api('getNote', full);
    } catch (err) {
      pane.innerHTML = MochiGit.errorView(err);
      return;
    }
    if (current !== full || currentTab !== 'settings') return;
    pane.innerHTML = `
      ${offErr ? MochiGit.errorView(offErr) : `<div class="set-section">
        <h3>会话设置</h3>
        <div class="set-row"><span class="lbl">置顶</span><label class="switch"><input type="checkbox" id="set-pin" ${repo.pinned ? 'checked' : ''}><span></span></label><span class="help">置顶后，主面板星标列表里名字前带图钉</span></div>
        <div class="set-row"><span class="lbl">消息免打扰</span><label class="switch"><input type="checkbox" id="set-mute" ${repo.muted ? 'checked' : ''}><span></span></label><span class="help">不再显示未读数</span></div>
        <div class="set-row"><span class="lbl">备注名</span><input class="input remark-input" id="set-remark" maxlength="60" value="${esc(repo.remark || '')}" placeholder="显示在星标列表里，代替 owner/repo"><button class="btn small" id="set-remark-save">保存</button></div>
        <div class="set-row"><span class="lbl">Star</span><span id="set-star-state"><span class="muted">查询中…</span></span>
          <button class="btn small hidden" id="set-star-btn"></button>
          <button class="btn small" id="set-browser">在浏览器打开</button></div>
      </div>`}
      <div class="set-section">
        <h3>星标笔记 <span class="h3-sub">Markdown，只存在本机；会出现在主面板「动态」里，像一篇篇思想随笔</span></h3>
        <div class="note-editor">
          <textarea class="input" id="note-input" placeholder="为什么 star 它？读到了什么？打算怎么用？">${esc(noteText)}</textarea>
          <div class="note-preview md" id="note-preview"></div>
        </div>
        <div class="set-row last"><button class="btn primary" id="note-save">保存笔记</button><span class="help" id="note-msg">写完会自动保存，${MochiGit.modKey}S 也可以</span></div>
      </div>`;
    const preview = q('#note-preview');
    const input = q('#note-input');
    const renderPreview = () => (preview.innerHTML = input.value.trim() ? MochiGit.renderMarkdown(input.value) : '<span class="muted">预览</span>');
    renderPreview();
    note = { full, input, msg: q('#note-msg'), saved: noteText };
    let t = null;
    input.addEventListener('input', () => {
      clearTimeout(t);
      t = setTimeout(renderPreview, 150);
      note.msg.textContent = input.value.trim() ? '未保存' : '未保存（点「保存笔记」会删掉这篇笔记）';
      clearTimeout(noteTimer);
      noteTimer = setTimeout(saveNote, 1000);
    });
    q('#note-save').addEventListener('click', () => saveNote(true));
    input.addEventListener('keydown', (e) => {
      if (e.key.toLowerCase() === 's' && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        saveNote(true);
      }
    });
    if (offErr) return;
    q('#set-pin').addEventListener('change', async (e) => {
      try {
        await api('setPinned', repo.id, e.target.checked);
        repo.pinned = e.target.checked;
        renderHeader(repo);
      } catch (err) {
        e.target.checked = !e.target.checked;
        MochiGit.toast(MochiGit.errorText(err), true);
      }
    });
    q('#set-mute').addEventListener('change', async (e) => {
      try {
        await api('setMuted', repo.id, e.target.checked);
        repo.muted = e.target.checked;
        renderHeader(repo);
      } catch (err) {
        e.target.checked = !e.target.checked;
        MochiGit.toast(MochiGit.errorText(err), true);
      }
    });
    q('#set-remark').addEventListener('keydown', (e) => e.key === 'Enter' && !e.isComposing && q('#set-remark-save').click());
    q('#set-remark-save').addEventListener('click', async () => {
      try {
        const v = q('#set-remark').value.trim();
        await api('setRemark', repo.id, v);
        repo.remark = v;
        renderHeader(repo);
        MochiGit.toast('备注已保存');
      } catch (err) {
        MochiGit.toast(MochiGit.errorText(err), true);
      }
    });
    q('#set-browser').addEventListener('click', () => MochiGit.openExternal(repo.html_url));
    // star 状态要问 GitHub，网络慢或断网时要等：上面的笔记（在本机）先显示出来，不陪着等
    const starState = q('#set-star-state');
    const starBtn = q('#set-star-btn');
    const showStar = (starred) => {
      starState.innerHTML = starred === null ? '<span class="muted">没查到（网络恢复后点「刷新」）</span>' : starred ? '已 Star' : '还没 Star';
      starBtn.className = 'btn small ' + (starred === null ? 'hidden' : starred ? 'danger' : 'primary');
      starBtn.textContent = starred ? '取消 Star' : 'Star 它';
      starBtn.dataset.on = starred ? '1' : '';
    };
    starBtn.addEventListener('click', async () => {
      const on = !!starBtn.dataset.on;
      if (on) {
        const ok = await MochiGit.confirmDialog({ title: '取消 Star', message: `确定取消 Star「${real}」吗？`, okText: '取消 Star', cancelText: '再想想', danger: true });
        if (!ok) return;
      }
      starBtn.disabled = true;
      try {
        await api(on ? 'unstarRepo' : 'starRepo', real);
        if (!on) MochiGit.starBurst(starBtn);
        MochiGit.toast(on ? '已取消 Star' : '已 Star');
        showStar(!on);
      } catch (err) {
        MochiGit.toast(MochiGit.errorText(err), true);
      }
      starBtn.disabled = false;
    });
    api('isStarred', real).then(showStar, () => showStar(null));
  }

  // ---------- 右侧栏：AI + 贡献者 ----------
  function showAiPanel(full) {
    const box = $('#side-ai');
    let panel = aiPanels.get(full);
    if (!panel) {
      panel = MochiGit.createAiChat({ scope: full, title: 'AI 助手 · ' + full.split('/')[1], placeholder: '问问这个仓库…（Enter 发送）',
        // AI 看的是默认分支，链接也在默认分支里打开
        files: async () => new Set((await cached(full, 'tree', () => api('getTree', full, repoInfo.get(full).default_branch))).tree.filter((t) => t.type === 'blob').map((t) => t.path)),
        onRef(path, line) {
          if (full !== current) return;
          document.documentElement.classList.remove('side-open'); // 手机上 AI 那一栏盖着文件
          goLine = line ? { path, line } : null;
          openFile(path);
        },
      });
      aiPanels.set(full, panel);
      box.appendChild(panel.el);
    }
    for (const [k, p] of aiPanels) p.el.classList.toggle('hidden', k !== full);
  }

  // 带着正在看的内容问右边的 AI（手机上先把 AI 那一栏铺出来）
  function askAi(full, question, about) {
    if (full !== current || !aiPanels.get(full)) return;
    if (MochiGit.isMobile) document.documentElement.classList.add('side-open');
    aiPanels.get(full).ask(question, about);
  }

  async function loadMembers(full) {
    const head = $('#members-head');
    const list = $('#members-list');
    head.textContent = '贡献者';
    list.innerHTML = MochiGit.skeleton('加载中…', { rows: 4 });
    try {
      const members = await cached(full, 'contributors', () => api('getContributors', full));
      if (current !== full) return;
      const repo = repoInfo.get(full);
      head.innerHTML = `贡献者 <span class="count">${members.length >= 100 ? '100+' : members.length}</span>`;
      const maxC = Math.max(1, ...members.map((m) => Number(m.contributions) || 0));
      // 群主徽标：仓库主人在贡献者里就标在他身上；不在（组织仓库、主人没提交过）就标在第一位。
      // 主人在列表里但不是第一位时，第一位标「第一贡献者」——有意偏离「第一位标 Owner」的原需求，免得把别人标成群主。
      const ownerLogin = repo && repo.owner ? repo.owner.login : '';
      const ownerInList = !!ownerLogin && members.some((m) => m.login === ownerLogin);
      list.innerHTML = members.length
        ? members
            .map((m, i) => {
              let badge = '';
              if ((ownerInList && m.login === ownerLogin) || (!ownerInList && i === 0)) badge = '<span class="role r-owner">群主</span>';
              else if (i === 0) badge = '<span class="role r-owner">第一贡献者</span>';
              else if (m.type === 'Bot') badge = '<span class="role r-bot">机器人</span>';
              const pct = Math.max(2, Math.round(((Number(m.contributions) || 0) / maxC) * 100));
              return `<div class="member" data-url="${esc(m.url)}" data-login="${esc(m.login)}" title="${esc(m.login)} · ${m.contributions} 次贡献">
            ${MochiGit.avatar(m.avatar_url, m.login, 'xs')}
            <div class="m-mid"><div class="m-top"><span class="login">${esc(m.login)}</span>${badge}</div><span class="bar"><i style="width:${pct}%"></i></span></div>
            <span class="cnt">${MochiGit.fmtNum(m.contributions)}</span></div>`;
            })
            .join('')
        : MochiGit.emptyHtml('没有贡献者数据', 'users');
    } catch (err) {
      if (current === full) list.innerHTML = MochiGit.errorView(err);
    }
  }

  function bindSplitter() {
    const side = $('#side');
    const top = $('#side-ai');
    const bar = $('#splitter');
    const saved = Number(localStorage.getItem('mochigit.split'));
    if (saved > 0.2 && saved < 0.9) top.style.height = saved * 100 + '%';
    bar.addEventListener('pointerdown', (e) => {
      bar.setPointerCapture(e.pointerId);
      bar.classList.add('dragging');
      const rect = side.getBoundingClientRect();
      const move = (ev) => {
        const ratio = Math.min(0.88, Math.max(0.22, (ev.clientY - rect.top) / rect.height));
        top.style.height = ratio * 100 + '%';
        localStorage.setItem('mochigit.split', String(ratio));
      };
      const up = () => {
        bar.classList.remove('dragging');
        bar.removeEventListener('pointermove', move);
        bar.removeEventListener('pointerup', up);
      };
      bar.addEventListener('pointermove', move);
      bar.addEventListener('pointerup', up);
    });
  }

  init();
})();
