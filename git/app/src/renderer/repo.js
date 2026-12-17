// MochiGit · Author: LiuZeen
// 仓库窗口：左边竖栏切换仓库，中间六个标签（群聊 / README / 发布 / 文件 / Issues & PR / 设置），右边 AI 助手 + 贡献者一直在。
(function () {
  'use strict';
  const MochiGit = window.MochiGit;
  const { esc, icons, api } = MochiGit;
  const $ = (sel, root = document) => root.querySelector(sel);

  const OPEN_KEY = 'mochigit.openRepos';
  const TABS = ['chat', 'readme', 'releases', 'files', 'tasks', 'settings'];

  let session = { loggedIn: false };
  let openList = []; // [{ full_name, avatar_url }]
  let current = null; // 当前仓库 full_name
  let currentTab = 'chat';
  const repoInfo = new Map(); // full_name → repo
  const chatState = new Map(); // full_name → { messages, hasMore, loaded, loading, discussions }
  const cache = new Map(); // `${full}|${kind}` → data
  const aiPanels = new Map(); // full_name → ai chat
  const treeState = new Map(); // full_name → { expanded:Set, selected }
  let taskKind = 'issue';
  let updateInk = () => {};

  // ---------- 初始化 ----------
  async function init() {
    document.querySelector('[data-quick="browser"]').insertAdjacentHTML('beforeend', icons.external);
    document.querySelector('[data-quick="issue"]').innerHTML = icons.issue;
    document.querySelector('[data-quick="clone"]').innerHTML = icons.copy;
    document.querySelector('[data-quick="refresh"]').innerHTML = icons.refresh;
    $('#btn-send').insertAdjacentHTML('afterbegin', icons.send);
    updateInk = MochiGit.inkTabs($('#repo-tabs'), '.rtab.active', 20);
    const insIcons = { smile: icons.smile, code: icons.code, link: icons.link, image: icons.image };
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
    bindChat();
    bindFiles();
    bindTasks();
    bindSplitter();
    $('#members-list').addEventListener('click', (e) => {
      const m = e.target.closest('.member');
      if (m) MochiGit.openExternal(m.dataset.url);
    });

    window.mochigit.onRepoOpen(({ fullName, tab }) => openRepo(fullName, tab));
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

  function openRepo(fullName, tab) {
    if (!openList.some((o) => o.full_name.toLowerCase() === fullName.toLowerCase())) {
      openList.push({ full_name: fullName, avatar_url: '' });
      saveOpenList();
    }
    const real = openList.find((o) => o.full_name.toLowerCase() === fullName.toLowerCase()).full_name;
    activate(real, TABS.includes(tab) ? tab : currentTab);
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
    current = fullName;
    document.title = fullName + ' · MochiGit';
    renderSessionBar();
    $('#repo-name').textContent = fullName;
    $('#repo-meta').textContent = '';
    $('#repo-desc').textContent = '';
    showAiPanel(fullName);
    switchTab(tab || 'chat', true);

    let repo = repoInfo.get(fullName);
    if (!repo) {
      try {
        repo = await api('getRepo', fullName);
        repoInfo.set(fullName, repo);
      } catch (err) {
        if (current === fullName) {
          $('#repo-desc').textContent = MochiGit.errorText(err);
          showPaneError(err);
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
    api('markSeen', fullName).catch(() => {});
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
      sub.textContent = repo.full_name;
      nameEl.append(sub);
    } else {
      const [o, n] = repo.full_name.split('/');
      const owner = document.createElement('span');
      owner.className = 'owner';
      owner.textContent = o + ' / ';
      nameEl.append(owner, n);
    }
    const pills = [pillEl('star', icons.star, MochiGit.fmtNum(repo.stargazers_count), `${repo.stargazers_count} 个 star`)];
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
    $('#repo-desc').textContent = repo.description || '';
    $('#repo-desc').title = repo.description || '';
  }

  function showPaneError(err) {
    const pane = $('#pane-' + currentTab);
    if (currentTab === 'chat') $('#chat-list').innerHTML = MochiGit.errorBox(esc(MochiGit.errorText(err)));
    else if (pane) pane.innerHTML = MochiGit.errorBox(esc(MochiGit.errorText(err)));
  }

  // ---------- 标签 ----------
  function switchTab(tab, silent) {
    currentTab = tab;
    document.querySelectorAll('.rtab').forEach((t) => {
      t.classList.toggle('active', t.dataset.tab === tab);
      t.setAttribute('aria-selected', String(t.dataset.tab === tab));
    });
    updateInk();
    TABS.forEach((t) => $('#pane-' + t).classList.toggle('hidden', t !== tab));
    if (!silent && current && repoInfo.get(current)) loadTab(tab);
  }

  function loadTab(tab) {
    const repo = repoInfo.get(current);
    if (!repo) return;
    if (tab === 'chat') loadChat(repo);
    else if (tab === 'readme') loadReadme(repo);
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
    const repo = repoInfo.get(current);
    if (!repo) return;
    if (q === 'browser') MochiGit.openExternal(repo.html_url);
    else if (q === 'issue') MochiGit.openExternal(repo.html_url + '/issues/new');
    else if (q === 'clone') {
      const url = `https://github.com/${repo.full_name}.git`;
      if (navigator.clipboard) {
        navigator.clipboard.writeText(url).then(
          () => MochiGit.toast('已复制：' + url),
          () => MochiGit.alertDialog('克隆地址', url)
        );
      } else MochiGit.alertDialog('克隆地址', url);
    } else if (q === 'refresh') {
      for (const k of [...cache.keys()]) if (k.startsWith(current + '|')) cache.delete(k);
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
        <div class="event ev-${esc(type)}" data-url="${esc(m.url || '')}" title="点击在浏览器打开">
          <div class="ev-head"><span class="ev-type">${icon}${esc(TYPE_LABEL[type])}</span>${m.sub ? `<span class="ev-ref">${esc(m.sub)}</span>` : ''}${diffHtml(m.stats)}</div>
          <div class="ev-text">${esc(type === 'release' ? String(m.text || '').replace(/^发布了\s*/, '') : m.text)}</div>
        </div>
      </div>
    </div>`;
  }

  function renderChatList(st) {
    const list = $('#chat-list');
    list.innerHTML = st.messages.length
      ? st.messages.map((m, i) => msgHtml(m, st.messages[i - 1])).join('')
      : MochiGit.emptyHtml('这个仓库最近没有动态', 'message');
    renderMoreBar(st);
  }

  function renderMoreBar(st) {
    $('#chat-more').innerHTML = st.loading ? '<span class="more-loading">正在加载更早的消息…</span>' : st.hasMore ? `<button data-act="older">${icons.clock}查看更多消息</button>` : st.messages.length ? '<span>没有更早的消息了</span>' : '';
  }

  async function loadChat(repo) {
    const full = repo.full_name;
    let st = chatState.get(full);
    renderComposer(repo);
    if (st && st.loaded) {
      renderChatList(st);
      scrollChatBottom();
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
      // 第一屏太少就多拉两次
      for (let i = 0; i < 2 && st.messages.length < 20 && st.hasMore; i++) {
        const more = await api('getTimeline', full, {});
        st.messages = more.messages.concat(st.messages);
        st.hasMore = more.hasMore;
      }
      st.loaded = true;
    } catch (err) {
      st.loading = false;
      chatState.delete(full);
      if (current === full && currentTab === 'chat') $('#chat-list').innerHTML = MochiGit.errorBox(esc(MochiGit.errorText(err)));
      return;
    }
    st.loading = false;
    if (current !== full || currentTab !== 'chat') return;
    renderChatList(st);
    scrollChatBottom();
  }

  function scrollChatBottom() {
    const sc = $('#chat-scroll');
    sc.scrollTop = sc.scrollHeight;
  }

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
    } catch (err) {
      MochiGit.toast(MochiGit.errorText(err), true);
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
      // 默认选中第一个能回复的
      const first = list.find((d) => d.canComment !== false);
      if (first) sel.value = first.id;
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
      message: `将以 ${who} 的身份，在 ${repo.full_name} 的讨论帖「${discTitle}」下公开发表评论：\n\n${text.slice(0, 300)}${text.length > 300 ? '…' : ''}\n\n所有人都能看到，确认发送吗？`,
      okText: '发送',
    });
    if (!ok) return;
    const btn = $('#btn-send');
    btn.disabled = true;
    try {
      const c = await api('postDiscussionComment', discId, text);
      // 只有输入框还是刚才那段话才清空（发送期间又改了就留着）
      if ($('#composer-input').value.trim() === text) $('#composer-input').value = '';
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
      if (sc.scrollTop < 40) loadOlder();
    });
    sc.addEventListener('click', (e) => {
      if (e.target.closest('[data-act="older"]')) return loadOlder();
      const b = e.target.closest('.event');
      if (b && b.dataset.url) MochiGit.openExternal(b.dataset.url);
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
        MochiGit.contextMenu(r.left, r.top - 290, emojis.map((em) => ({ label: em, action: () => insertAtCursor(em) })));
      } else if (k === 'code') insertAtCursor('\n```\n\n```\n');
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
    const rawBase = `https://raw.githubusercontent.com/${repo.full_name}/${branch}/${dir}`;
    const blobBase = `https://github.com/${repo.full_name}/blob/${branch}/${dir}`;
    const isAbs = (u) => /^[a-z][a-z0-9+.-]*:/i.test(u) || u.startsWith('//');
    const pending = []; // 私有仓库：要在主进程带 token 读的图片 [{ img, path, ref }]
    frag.querySelectorAll('img[src]').forEach((img) => {
      const src = img.getAttribute('src');
      if (repo.private) {
        const own = ownImagePath(src, repo.full_name, dir, branch);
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
      const html = r.html || MochiGit.renderMarkdown(r.text);
      const frag = window.DOMPurify.sanitize(html, { ...MochiGit.PURIFY_CONFIG, RETURN_DOM_FRAGMENT: true });
      const pendingImages = fixReadmeLinks(frag, repo, r.path || 'README.md');
      pane.innerHTML = `<div class="readme-path">${icons.book}<span class="file">${esc(r.path || 'README.md')}</span><span class="branch">${esc(repo.default_branch || '')}</span></div>`;
      const box = document.createElement('div');
      box.className = 'md readme';
      box.appendChild(frag);
      pane.appendChild(box);
      if (pendingImages.length) loadPrivateImages(pendingImages, full);
    } catch (err) {
      if (current === full) pane.innerHTML = MochiGit.errorBox(esc(MochiGit.errorText(err)));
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
      if (!list.length) {
        pane.innerHTML = MochiGit.emptyHtml('还没有发布过版本', 'tag');
        return;
      }
      pane.innerHTML = list
        .map(
          (r) => `<div class="release">
        <div class="release-head">
          <span class="rname" data-url="${esc(r.url)}">${esc(r.name)}</span>
          <span class="tag">${icons.tag}${esc(r.tag)}</span>
          ${r.prerelease ? '<span class="pill">预发布</span>' : ''}
          <span class="when">${esc(r.author.login || '')} · ${esc(MochiGit.chatTime(r.time))}</span>
        </div>
        <div class="md">${r.body ? MochiGit.renderMarkdown(r.body) : '<span class="muted">没有发布说明</span>'}</div>
        ${r.assets.length ? `<div class="assets">${r.assets.map((a) => `<a class="asset" href="${esc(a.url)}">${icons.download}<span>${esc(a.name)}</span><span class="muted">${MochiGit.fmtSize(a.size)}</span></a>`).join('')}</div>` : ''}
      </div>`
        )
        .join('');
      pane.querySelectorAll('.rname').forEach((el) => el.addEventListener('click', () => MochiGit.openExternal(el.dataset.url)));
    } catch (err) {
      if (current === full) pane.innerHTML = MochiGit.errorBox(esc(MochiGit.errorText(err)));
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

  function renderTree(full) {
    const data = cache.get(`${full}|tree`);
    if (!data) return;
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
    walk('', 0);
    $('#file-tree').innerHTML =
      (data.truncated ? '<div class="error-box" style="margin:6px">文件太多，GitHub 返回的树不完整。</div>' : '') + (rows.join('') || MochiGit.emptyHtml('空仓库', 'folder'));
  }

  async function loadFiles(repo) {
    const full = repo.full_name;
    const ts = treeState.get(full);
    if (!cache.has(`${full}|tree`)) {
      $('#file-tree').innerHTML = MochiGit.skeleton('加载文件树…', { rows: 8, avatar: false });
      $('#file-view').innerHTML = '';
    }
    try {
      await cached(full, 'tree', () => api('getTree', full, repo.default_branch));
    } catch (err) {
      if (current === full) $('#file-tree').innerHTML = MochiGit.errorBox(esc(MochiGit.errorText(err)));
      return;
    }
    if (current !== full || currentTab !== 'files') return;
    renderTree(full);
    if (ts && ts.selected) showFile(full, ts.selected);
    else $('#file-view').innerHTML = MochiGit.emptyHtml('点左边的文件查看内容', 'fileCode');
  }

  async function showFile(full, path) {
    const repo = repoInfo.get(full);
    const view = $('#file-view');
    view.innerHTML = MochiGit.skeleton('加载文件…', { rows: 6, avatar: false });
    try {
      const f = await cached(full, 'file:' + path, () => api('getFile', full, path, repo.default_branch));
      if (current !== full) return;
      const head = `<div class="file-head">${MochiGit.fileIcon(path.slice(path.lastIndexOf('/') + 1), false)}<span class="path">${esc(path)}</span><span class="size">${MochiGit.fmtSize(f.size)}</span><a href="${esc(f.html_url)}">${icons.external}在浏览器打开</a></div>`;
      if (f.kind === 'text') {
        const lines = f.text.split('\n');
        const shown = lines.slice(0, 5000);
        view.innerHTML = `${head}<pre class="code">${shown.map((l) => `<span class="ln">${esc(l) || ' '}</span>`).join('')}</pre>${
          lines.length > 5000 ? `<div class="empty">文件有 ${lines.length} 行，只显示前 5000 行。</div>` : ''
        }`;
      } else if (f.kind === 'image') {
        view.innerHTML = `${head}<div class="file-img"><img src="${esc(f.dataUrl)}" alt="${esc(path)}"></div>`;
      } else if (f.kind === 'binary') {
        view.innerHTML = `${head}<div class="empty">这是二进制文件，没法在这里显示。<br><a href="${esc(f.html_url)}">在浏览器打开</a></div>`;
      } else {
        view.innerHTML = `${head}<div class="empty">文件太大（超过 1 MB），请<a href="${esc(f.html_url)}">在浏览器打开</a>。</div>`;
      }
    } catch (err) {
      if (current === full) view.innerHTML = MochiGit.errorBox(esc(MochiGit.errorText(err)));
    }
  }

  function bindFiles() {
    $('#file-tree').addEventListener('click', (e) => {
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
    const state = $('#task-state').value;
    const list = $('#task-list');
    list.innerHTML = MochiGit.skeleton('加载中…', { rows: 6, avatar: false });
    try {
      const items = await cached(full, `tasks:${taskKind}:${state}`, () => api('listIssues', full, { kind: taskKind, state }));
      if (current !== full || currentTab !== 'tasks') return;
      const STATE = { open: '未关闭', closed: '已关闭', merged: '已合并' };
      list.innerHTML = items.length
        ? items
            .map(
              (t) => `<div class="task" data-url="${esc(t.url)}">
          <span class="state ${esc(t.state)}"><i></i>${STATE[t.state] || esc(t.state)}</span>
          <div class="mid">
            <div class="t">${esc(t.title)}${t.labels.map((l) => `<span class="label"><i style="background:#${/^[0-9a-f]{6}$/i.test(l.color) ? l.color : '999999'}"></i>${esc(l.name)}</span>`).join('')}</div>
            <div class="m">#${t.number} · ${esc(t.user.login || '')} · ${esc(MochiGit.relTime(t.time))}更新${t.comments != null ? ` · ${t.comments} 条评论` : ''}</div>
          </div></div>`
            )
            .join('')
        : MochiGit.emptyHtml(`没有${taskKind === 'pr' ? ' PR' : ' Issue'}`, taskKind === 'pr' ? 'gitPr' : 'issue');
    } catch (err) {
      if (current === full) list.innerHTML = MochiGit.errorBox(esc(MochiGit.errorText(err)));
    }
  }

  function bindTasks() {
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
      if (t) MochiGit.openExternal(t.dataset.url);
    });
  }

  // ---------- 设置 ----------
  async function loadSettings(repo) {
    const pane = $('#pane-settings');
    // 只在本面板里找元素：别的面板里的外部内容可能带同名 id
    const q = (sel) => pane.querySelector(sel);
    const full = repo.full_name;
    pane.innerHTML = MochiGit.skeleton('加载中…', { rows: 4, avatar: false });
    let note = '';
    let starred = null;
    try {
      [note, starred] = await Promise.all([api('getNote', full), api('isStarred', full).catch(() => null)]);
    } catch (err) {
      pane.innerHTML = MochiGit.errorBox(esc(MochiGit.errorText(err)));
      return;
    }
    if (current !== full || currentTab !== 'settings') return;
    pane.innerHTML = `
      <div class="set-section">
        <h3>会话设置</h3>
        <div class="set-row"><span class="lbl">置顶</span><label class="switch"><input type="checkbox" id="set-pin" ${repo.pinned ? 'checked' : ''}><span></span></label><span class="help">置顶后，主面板星标列表里名字前带图钉</span></div>
        <div class="set-row"><span class="lbl">消息免打扰</span><label class="switch"><input type="checkbox" id="set-mute" ${repo.muted ? 'checked' : ''}><span></span></label><span class="help">不再显示未读数</span></div>
        <div class="set-row"><span class="lbl">备注名</span><input class="input remark-input" id="set-remark" maxlength="60" value="${esc(repo.remark || '')}" placeholder="显示在星标列表里，代替 owner/repo"><button class="btn small" id="set-remark-save">保存</button></div>
        <div class="set-row"><span class="lbl">Star</span><span>${starred === null ? '<span class="muted">未知</span>' : starred ? '已 Star' : '还没 Star'}</span>
          ${starred === false ? '<button class="btn small primary" id="set-star">Star 它</button>' : ''}
          ${starred ? '<button class="btn small danger" id="set-unstar">取消 Star</button>' : ''}
          <button class="btn small" id="set-browser">在浏览器打开</button></div>
      </div>
      <div class="set-section">
        <h3>星标笔记 <span class="h3-sub">Markdown，只存在本机；会出现在主面板「动态」里，像一篇篇思想随笔</span></h3>
        <div class="note-editor">
          <textarea class="input" id="note-input" placeholder="为什么 star 它？读到了什么？打算怎么用？">${esc(note)}</textarea>
          <div class="note-preview md" id="note-preview"></div>
        </div>
        <div class="set-row last"><button class="btn primary" id="note-save">保存笔记</button><span class="help" id="note-msg">${MochiGit.modKey}S 也能保存</span></div>
      </div>`;
    const preview = q('#note-preview');
    const input = q('#note-input');
    const renderPreview = () => (preview.innerHTML = input.value.trim() ? MochiGit.renderMarkdown(input.value) : '<span class="muted">预览</span>');
    renderPreview();
    let t = null;
    input.addEventListener('input', () => {
      clearTimeout(t);
      t = setTimeout(renderPreview, 150);
      q('#note-msg').textContent = '未保存';
    });
    const saveNote = async () => {
      try {
        await api('saveNote', full, input.value);
        q('#note-msg').textContent = '已保存 ' + MochiGit.listTime(new Date().toISOString());
      } catch (err) {
        MochiGit.toast(MochiGit.errorText(err), true);
      }
    };
    q('#note-save').addEventListener('click', saveNote);
    input.addEventListener('keydown', (e) => {
      if (e.key === 's' && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        saveNote();
      }
    });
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
    const starBtn = q('#set-star');
    if (starBtn)
      starBtn.addEventListener('click', async () => {
        try {
          await api('starRepo', full);
          MochiGit.starBurst(starBtn);
          MochiGit.toast('已 Star');
          loadSettings(repo);
        } catch (err) {
          MochiGit.toast(MochiGit.errorText(err), true);
        }
      });
    const unstarBtn = q('#set-unstar');
    if (unstarBtn)
      unstarBtn.addEventListener('click', async () => {
        const ok = await MochiGit.confirmDialog({ title: '取消 Star', message: `确定取消 Star「${full}」吗？`, okText: '取消 Star', cancelText: '再想想', danger: true });
        if (!ok) return;
        try {
          await api('unstarRepo', full);
          MochiGit.toast('已取消 Star');
          loadSettings(repo);
        } catch (err) {
          MochiGit.toast(MochiGit.errorText(err), true);
        }
      });
  }

  // ---------- 右侧栏：AI + 贡献者 ----------
  function showAiPanel(full) {
    const box = $('#side-ai');
    let panel = aiPanels.get(full);
    if (!panel) {
      panel = MochiGit.createAiChat({ scope: full, title: 'AI 助手 · ' + full.split('/')[1], placeholder: '问问这个仓库…（Enter 发送）' });
      aiPanels.set(full, panel);
      box.appendChild(panel.el);
    }
    for (const [k, p] of aiPanels) p.el.classList.toggle('hidden', k !== full);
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
              return `<div class="member" data-url="${esc(m.url)}" title="${esc(m.login)} · ${m.contributions} 次贡献">
            ${MochiGit.avatar(m.avatar_url, m.login, 'xs')}
            <div class="m-mid"><div class="m-top"><span class="login">${esc(m.login)}</span>${badge}</div><span class="bar"><i style="width:${pct}%"></i></span></div>
            <span class="cnt">${MochiGit.fmtNum(m.contributions)}</span></div>`;
            })
            .join('')
        : MochiGit.emptyHtml('没有贡献者数据', 'users');
    } catch (err) {
      if (current === full) list.innerHTML = MochiGit.errorBox(esc(MochiGit.errorText(err)));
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
