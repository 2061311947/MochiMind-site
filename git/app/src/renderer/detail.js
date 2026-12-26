// MochiGit · Author: LiuZeen
// 仓库窗口里盖在标签内容上面的一层：点一条提交看改了哪些文件，点一个 Issue / PR 像聊天记录一样从头看到尾，能回复、关闭、重新打开。
(function () {
  'use strict';
  const MochiGit = window.MochiGit;
  const { esc, icons, api } = MochiGit;

  const STATE = { open: ['open', '未关闭'], closed: ['closed', '已关闭'], merged: ['merged', '已合并'], draft: ['draft', '草稿'], answered: ['answered', '已解答'], asking: ['asking', '等人回答'] };
  const WORD = { issue: 'Issue', pr: 'PR', disc: '讨论' };
  const REACTS = ['👍', '👎', '😄', '🎉', '😕', '❤️', '🚀', '👀'];
  const FILE_STATE = { added: ['add', '新增'], removed: ['del', '删除'], renamed: ['mv', '改名'], copied: ['add', '复制'] };
  const OPEN_LINES = 400; // 一个文件改动多于这么多行，先收着
  const OPEN_FILES = 20; // 文件多于这么多个，全部先收着

  // ---------- 改动（提交和 PR 共用） ----------
  function patchHtml(patch) {
    let a = 0;
    let b = 0;
    return patch
      .split('\n')
      .map((line) => {
        const h = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@(.*)$/.exec(line);
        if (h) {
          a = Number(h[1]);
          b = Number(h[2]);
          return `<span class="dl hunk"><i></i><i></i><code>${esc(h[3].trim()) || '…'}</code></span>`;
        }
        const c = line[0];
        if (c === '\\') return `<span class="dl note"><i></i><i></i><code>（文件末尾没有换行）</code></span>`;
        const kind = c === '+' ? 'add' : c === '-' ? 'del' : '';
        const na = c === '+' ? '' : a++;
        const nb = c === '-' ? '' : b++;
        return `<span class="dl ${kind}"><i>${na}</i><i>${nb}</i><code>${esc(line.slice(1)) || ' '}</code></span>`;
      })
      .join('');
  }

  // 返回一个元素；文件内容展开时才画
  // onDraw(元素, 文件)：一个文件的改动第一次画出来以后（PR 里在行上显示评论用）
  function filesView(files, { more, url, additions, deletions, onDraw } = {}) {
    const box = document.createElement('div');
    box.className = 'dfs';
    // GitHub 给了总数就用它的：文件太多时这里只有前 300 个
    const add = additions !== undefined ? additions : files.reduce((n, f) => n + f.additions, 0);
    const del = deletions !== undefined ? deletions : files.reduce((n, f) => n + f.deletions, 0);
    box.innerHTML = `<div class="dfs-sum"><span>改了 <b>${files.length}${more ? '+' : ''}</b> 个文件</span><span class="ev-diff"><b class="add">+${add}</b><b class="del">−${del}</b></span>${
      files.length > 1 ? '<button class="btn small" data-all></button>' : ''
    }</div>`;
    const openAll = files.length <= OPEN_FILES;
    files.forEach((f, i) => {
      const cut = f.path.lastIndexOf('/') + 1;
      const [cls, word] = FILE_STATE[f.status] || ['', ''];
      const lines = f.patch ? f.patch.split('\n').length : 0;
      const el = document.createElement('section');
      el.className = 'df';
      el.innerHTML = `<button class="df-head" aria-expanded="false"><span class="arrow">${icons.chevronRight}</span>${MochiGit.fileIcon(f.path.slice(cut), false)}<span class="path" title="${esc(f.path)}"><span class="dir">${esc(f.path.slice(0, cut))}</span><b>${esc(f.path.slice(cut))}</b>${
        f.from ? `<span class="from">← ${esc(f.from)}</span>` : ''
      }</span>${word ? `<span class="fst ${cls}">${word}</span>` : ''}<span class="ev-diff"><b class="add">+${f.additions}</b><b class="del">−${f.deletions}</b></span></button><div class="df-body hidden"></div>`;
      const head = el.firstElementChild;
      const body = el.lastElementChild;
      const show = (on) => {
        head.setAttribute('aria-expanded', String(on));
        body.classList.toggle('hidden', !on);
        if (!on || body.childNodes.length) return;
        if (f.patch) {
          body.innerHTML = `<pre class="diff">${patchHtml(f.patch)}</pre>`;
          if (onDraw) onDraw(body, f);
          return;
        }
        body.innerHTML = `<div class="df-none">${f.why === 'big' ? '这个文件的改动太大，' : f.status === 'renamed' ? '只是改了名字，内容没变。' : '二进制文件，或者没有文字上的改动。'}${f.why === 'big' && url ? `<a href="${esc(url)}">在浏览器里看</a>` : ''}</div>`;
      };
      head.addEventListener('click', () => {
        show(head.getAttribute('aria-expanded') !== 'true');
        label();
      });
      el.show = show;
      if (openAll && lines <= OPEN_LINES && (i < 8 || lines <= 80)) show(true);
      box.append(el);
    });
    const all = box.querySelector('[data-all]');
    const cards = [...box.querySelectorAll('.df')];
    const label = () => all && (all.textContent = cards.every((c) => c.firstElementChild.getAttribute('aria-expanded') === 'true') ? '全部收起' : '全部展开');
    if (all) {
      all.addEventListener('click', () => {
        const on = all.textContent === '全部展开';
        cards.forEach((c) => c.show(on));
        label();
      });
      label();
    }
    if (more) box.insertAdjacentHTML('beforeend', `<div class="df-none">文件太多，后面的没有列出来。${url ? `<a href="${esc(url)}">在浏览器里看全部</a>` : ''}</div>`);
    return box;
  }

  // ---------- 一条提交 ----------
  function commitView(c) {
    const box = document.createElement('div');
    box.className = 'dt-commit';
    box.innerHTML = `<div class="cm-card"><div class="cm-by">${MochiGit.avatar(c.user.avatar_url, c.user.login, 'sm')}<span class="who">${esc(c.user.login)}</span><span class="muted" title="${esc(MochiGit.chatTime(c.time))}">${esc(MochiGit.relTime(c.time))}提交</span>
      <button class="cm-sha" data-copy="${esc(c.sha)}" title="点一下复制完整的提交号">${icons.copy}${esc(c.sha.slice(0, 7))}</button></div>${c.body ? `<pre class="cm-msg">${esc(c.body)}</pre>` : ''}</div>`;
    box.append(filesView(c.files, { more: c.more, url: c.url, additions: c.additions, deletions: c.deletions }));
    return box;
  }

  // ---------- 一个 Issue / PR ----------
  const labelHtml = (l) => `<span class="label"><i style="background:#${/^[0-9a-f]{6}$/i.test(l.color) ? l.color : '999999'}"></i>${esc(l.name)}</span>`;
  // 表情：登录了就能点（点一下加上，再点取消），最后一个是「再加一个」
  const reactHtml = (list, can) => (list.length || can ? `<div class="reacts">${reactInner(list, can)}</div>` : '');
  const reactInner = (list, can) =>
    list.map((r) => (can ? `<button data-react="${r.emoji}" class="${r.mine ? 'mine' : ''}" aria-pressed="${!!r.mine}" title="${r.mine ? '取消' : '我也是'}">${r.emoji} ${r.count}</button>` : `<span>${r.emoji} ${r.count}</span>`)).join('') +
    (can ? '<button class="add" data-react-add title="回应一个表情" aria-label="回应一个表情">☺︎</button>' : '');

  function bubble(m, me) {
    const role = MochiGit.roleInfo(m.role);
    const mine = me && m.user.login === me;
    const el = document.createElement('div');
    el.className = `msg dt-msg ${mine ? 'mine' : ''} ${m.reply ? 'sub' : ''} ${m.answer ? 'answer' : ''}`;
    el.dataset.id = m.id || 'top';
    const can = !!me && !!m.node;
    const word = m.answer ? `<span class="rv rv-approved">${icons.check}答案</span>` : m.type === 'review' ? `<span class="rv rv-${esc(m.kind)}">${esc(m.text)}</span>` : '';
    el.innerHTML = `${MochiGit.avatar(m.user.avatar_url, m.user.login, 'sm')}<div class="msg-body"><div class="msg-meta"><span class="who" data-user="${esc(m.user.login)}">${esc(m.user.login)}</span>${
      m.role && m.role !== 'NONE' ? `<span class="role ${role.cls}">${esc(role.label)}</span>` : ''
    }${word}<span class="msg-time" title="${esc(MochiGit.chatTime(m.time))}">${esc(MochiGit.relTime(m.time))}${m.edited ? ' · 改过' : ''}</span><button class="dt-q" data-quote title="引用这段来回复">引用</button>${m.type === 'comment' && String(m.id).startsWith('d') ? '<button class="dt-q" data-to title="回复这一条">回复</button>' : ''}</div>
      <div class="bub">${m.type === 'code' ? `<div class="bub-code"><div class="muted">${esc(m.path)}${m.line ? ` 第 ${m.line} 行` : ''}${m.outdated ? '（代码后来改过）' : ''}</div><pre class="diff">${patchHtml(m.hunk)}</pre></div>` : ''}<div class="md"></div></div>${reactHtml(m.reactions || [], can)}${m.more ? `<div class="muted dt-lost">还有 ${m.more} 条回复，<a href="${esc(m.url)}" data-out="1">在浏览器里看全部</a></div>` : ''}</div>`;
    const md = el.querySelector('.md');
    if (m.html) md.append(MochiGit.htmlFragment(m.html));
    else if (m.body) md.innerHTML = MochiGit.renderMarkdown(m.body);
    else if (m.type === 'review') el.querySelector('.bub').remove();
    else md.innerHTML = '<span class="muted">没有写内容。</span>';
    el.raw = m.body || '';
    el.item = m;
    return el;
  }

  function eventEl(e) {
    const el = document.createElement('div');
    el.className = 'dt-ev ' + (e.kind || '');
    el.innerHTML = `<span><b>${esc(e.user.login)}</b> ${esc(e.text)}${e.sha ? ` <a href="#" data-commit="${esc(e.sha)}" data-internal="1">${esc(e.sha.slice(0, 7))}</a>` : ''} · ${esc(MochiGit.relTime(e.time))}</span>`;
    return el;
  }

  // 别的文件加进来的页面（构建记录、改文件、发版本……）：
  // { title(v), loading, load(full, id), render(d, 工具), url(full, id, d), asks(d), about(d, v) }；没有 load 的自己画（表单）
  MochiGit.detailViews = {};

  // host：盖在哪上面；ctx：{ repo(full) → 仓库信息, me() → 自己的用户名, onChange(full) 关闭 / 重新打开以后 }
  MochiGit.createDetail = function (host, ctx) {
    const root = document.createElement('div');
    root.className = 'detail hidden';
    root.innerHTML = `<header class="dt-head"><button class="icon-btn" data-dt="back" title="返回（Esc）">${icons.back}</button><div class="dt-title"></div>
      <button class="btn small hidden" data-dt="ask" aria-haspopup="true" title="让 AI 看着这一页回答">${icons.sparkles}问 AI</button><button class="btn small hidden" data-dt="tr">${icons.languages}<span class="lbl">翻译</span></button><button class="icon-btn" data-dt="later" aria-haspopup="true" title="稍后看：先放着，也能定时间提醒">${icons.clock}</button><button class="icon-btn" data-dt="refresh" title="重新加载">${icons.refresh}</button><button class="btn small" data-dt="browser">GitHub ${icons.external}</button></header>
      <div class="dt-tabs hidden"><button class="on" data-part="talk">对话</button><button data-part="files">改动</button></div>
      <div class="dt-body" tabindex="-1"></div><div class="dt-foot hidden"></div>`;
    host.append(root);
    const $ = (s) => root.querySelector(s);
    const body = $('.dt-body');
    const foot = $('.dt-foot');
    const stacks = new Map(); // 仓库 → [{ kind, id, top, part }]，换个仓库再回来还停在原来的地方
    const data = new Map(); // `${full}|${kind}|${id}` → 数据
    const drafts = new Map(); // 还没发出去的回复
    const tr = MochiGit.createTranslate({ roots: () => [...body.querySelectorAll('.bub .md')], btn: $('[data-dt="tr"]'), onShow: () => MochiGit.onContent && MochiGit.onContent() });
    let full = '';
    let turn = 0; // 每换一次内容加一：慢的那次回来时不能盖掉新的

    const stack = () => stacks.get(full) || [];
    const top = () => stack()[stack().length - 1] || null;
    const key = (v) => `${full}|${v.kind}|${v.id}`;

    function keep() {
      const v = top();
      if (!v || root.classList.contains('hidden')) return;
      v.top = body.scrollTop;
      const ta = foot.querySelector('textarea');
      if (ta) drafts.set(key(v), ta.value);
    }

    function setHead(title, state) {
      $('.dt-title').innerHTML = `${state ? `<span class="state ${esc(state[0])}"><i></i>${esc(state[1])}</span>` : ''}<span class="t">${esc(title)}</span>`;
      $('.dt-title').title = title;
    }

    async function show(force) {
      const v = top();
      root.classList.toggle('hidden', !v);
      host.classList.toggle('has-detail', !!v);
      if (!v) return;
      const my = ++turn;
      const at = full;
      const k = key(v);
      const alive = () => my === turn && at === full && top() === v;
      if (force !== 'quiet') {
        foot.classList.add('hidden');
        foot.innerHTML = '';
      }
      $('.dt-tabs').classList.add('hidden');
      $('[data-dt="tr"]').classList.add('hidden');
      $('[data-dt="ask"]').classList.add('hidden');
      tr.reset();
      const ext = MochiGit.detailViews[v.kind];
      foot.onclick = null;
      body.classList.remove('has-ed');
      $('[data-dt="later"]').classList.toggle('hidden', !['thread', 'disc', 'commit', 'cmp', 'run'].includes(v.kind));
      setHead(ext ? ext.title(v) : v.kind === 'commit' ? `提交 ${v.id.slice(0, 7)}` : v.kind === 'cmp' ? v.id.replace('...', ' → ') : v.kind === 'new' ? '新建 Issue' : `#${v.id}`);
      if (force !== 'quiet') body.scrollTop = 0;
      body.oninput = body.onclick = null;
      if (v.kind === 'new') {
        return MochiGit.composeIssue(body, {
          full: at, me: ctx.me, alive,
          open: (n) => self.open(at, 'thread', n),
          done: (n) => {
            const s = stacks.get(at) || [];
            s.splice(s.indexOf(v), 1);
            ctx.onChange(at);
            if (at === full) self.open(at, 'thread', n);
          },
        });
      }
      // 给外面加进来的页面用的
      const kit = {
        v, body, foot, full: at, alive, setHead, run,
        get repo() {
          return ctx.repo(at); // 仓库信息可能比这一页晚到，用的时候再取
        },
        me: ctx.me,
        ask: ctx.ask,
        changed: (what, path) => ctx.onChange(at, what, path),
        open: (kind, id, opts) => self.open(at, kind, id, opts),
        back: () => alive() && self.back(),
        // 做完了：这一页换成别的（建好的 PR、发好的版本）
        replace: (kind, id) => {
          const s = stacks.get(at) || [];
          if (s.includes(v)) s.splice(s.indexOf(v), 1);
          data.delete(`${at}|${v.kind}|${v.id}`);
          if (at !== full) return;
          if (kind) return self.open(at, kind, id);
          show(); // 没有要接着看的：回到下面那一层
          if (!top() && ctx.onClose) ctx.onClose();
        },
        reload(quiet) {
          if (!alive()) return;
          keep();
          show(quiet ? 'quiet' : true);
        },
        redraw: (id) => {
          if (!alive()) return;
          if (id === v.id) return ext.render(data.get(key(v)), kit);
          v.id = id;
          show();
        },
      };
      if (ext && !ext.load) return ext.render(null, kit);
      let d = !force && !(ext && ext.fresh && !v.ed) && data.get(k);
      if (!d) {
        if (force !== 'quiet') body.innerHTML = MochiGit.skeleton(ext ? ext.loading : v.kind === 'cmp' ? '正在比较这两个版本…' : v.kind === 'commit' ? '正在看这条提交改了什么…' : '正在把讨论整理成聊天记录…', { rows: 5, avatar: v.kind !== 'commit' });
        try {
          d = ext ? await ext.load(at, v.id) : v.kind === 'commit' ? await api('getCommit', at, v.id) : v.kind === 'cmp' ? await api('compare', at, ...v.id.split('...')) : v.kind === 'disc' ? await api('getDiscussion', at, Number(v.id)) : await api('getThread', at, Number(v.id));
        } catch (err) {
          if (alive() && force !== 'quiet') body.innerHTML = MochiGit.errorView ? MochiGit.errorView(err) : esc(err.message);
          return;
        }
        data.set(k, d);
        if (data.size > 60) data.delete(data.keys().next().value);
      }
      if (!alive()) return;
      $('[data-dt="ask"]').classList.toggle('hidden', !ctx.ask || (!!ext && !ext.asks));
      if (ext) ext.render(d, kit);
      else if (v.kind === 'commit') {
        setHead(d.title || `提交 ${d.sha.slice(0, 7)}`);
        body.replaceChildren(commitView(d));
      } else if (v.kind === 'cmp') body.replaceChildren(MochiGit.compareView(d));
      else renderThread(d, v, alive);
      body.scrollTop = v.top || 0;
      body.focus({ preventScroll: true });
    }

    function renderThread(d, v, alive) {
      const st = STATE[d.state] || STATE.open;
      setHead(`${d.title} #${d.number}`, [st[0], d.reason ? `${st[1]} · ${d.reason}` : st[1]]);
      const tabs = $('.dt-tabs');
      tabs.classList.toggle('hidden', !d.pr);
      const part = d.pr ? v.part || 'talk' : 'talk';
      tabs.querySelector('[data-part="files"]').textContent = `改动${d.pr ? ` ${d.pr.files}` : ''}`;
      tabs.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.part === part));
      $('[data-dt="tr"]').classList.toggle('hidden', part === 'files');
      const was = tr.mode(); // 发了回复、加载了更多，整个重画：翻着的接着翻（翻过的记着，不花钱）
      tr.reset();
      if (part === 'files') {
        foot.classList.add('hidden');
        return showFiles(d, v, alive);
      }
      const me = ctx.me();
      const list = document.createElement('div');
      list.className = 'dt-list';
      const pr = d.pr;
      const checks = pr && pr.checks && pr.checks.total ? pr.checks : null;
      const facts = [
        pr && `<span title="合到哪里 ← 从哪里来"><code>${esc(pr.base)}</code> ← <code>${esc(pr.head)}</code></span>`,
        pr && `<span>${pr.commits} 个提交</span><span class="ev-diff"><b class="add">+${pr.additions}</b><b class="del">−${pr.deletions}</b></span>`,
        pr && pr.conflict && '<span class="warn">有冲突，要先解决才能合并</span>',
        checks && (checks.failedCount ? `<span class="warn" title="${esc(checks.failed.map((x) => x.name).join('\n'))}">检查：${checks.failedCount} 项没过${checks.failed.some((x) => x.run) ? ` <a href="#" data-run-of="${checks.failed.find((x) => x.run).run}" data-internal="1">看看哪里没过</a>` : ''}</span>` : checks.running ? `<span>检查：还有 ${checks.running} 项在跑</span>` : `<span class="fine">检查：${checks.total} 项全过</span>`),
        d.category && `<span>${esc(d.category)}</span>`,
        d.votes > 0 && `<span>${d.votes} 人赞成</span>`,
        d.milestone && `<span>里程碑 ${esc(d.milestone)}</span>`,
        d.assignees.length && `<span>负责人 ${esc(d.assignees.join('、'))}</span>`,
        d.labels.length && `<span class="labels">${d.labels.map(labelHtml).join('')}</span>`,
      ].filter(Boolean);
      if (facts.length) list.insertAdjacentHTML('beforeend', `<div class="dt-facts">${facts.join('')}</div>`);
      list.append(bubble({ ...d, id: 'top', type: 'comment' }, me));
      // 还有没加载的评论时，比已加载的最后一条更晚的事件先不显示，免得顺序乱
      const until = d.next && d.items.length ? d.items[d.items.length - 1].time : '';
      // 讨论里的回复跟在它回的那条下面，不按时间打散
      const rows = d.kind === 'disc' ? d.items : [...d.items, ...d.side.filter((x) => !until || x.time <= until)].sort((a, b) => (a.time < b.time ? -1 : a.time > b.time ? 1 : 0));
      for (const m of rows) list.append(m.type === 'event' ? eventEl(m) : bubble(m, me));
      if (d.next) list.insertAdjacentHTML('beforeend', `<div class="chat-more"><button data-more>${icons.clock}接着加载（一共 ${d.total} 条评论，现在到第 ${d.items.filter((x) => !x.reply).length} 条）</button></div>`);
      body.replaceChildren(list);
      renderFoot(d, v);
      if (was !== 'src') tr.click();
      if (MochiGit.onContent) MochiGit.onContent();
    }

    async function showFiles(d, v, alive) {
      const k = key(v) + '|files';
      let f = data.get(k);
      if (!f) {
        body.innerHTML = MochiGit.skeleton('正在加载改动…', { rows: 6, avatar: false });
        try {
          f = await api('getPrFiles', full, d.number);
        } catch (err) {
          if (alive() && v.part === 'files') body.innerHTML = MochiGit.errorView(err);
          return;
        }
        data.set(k, f);
      }
      if (alive() && v.part === 'files') body.replaceChildren(filesView(f.files, { more: f.more, url: d.url + '/files', additions: d.pr.additions, deletions: d.pr.deletions, onDraw: lineTalk(full, d) }));
    }

    // ---------- PR：在某一行代码上评论。以前说过的直接显示在那一行下面 ----------
    function lineTalk(at, d) {
      const repo = ctx.repo(at) || {};
      const can = !!ctx.me() && !repo.archived && (d.state === 'open' || d.state === 'draft') && !(d.locked && !repo.can_push);
      return (box, f) => {
        const pre = box.querySelector('pre.diff');
        if (can) pre.classList.add('can-talk');
        const rowOf = (line, side) => [...pre.querySelectorAll('.dl')].find((x) => (side === 'LEFT' ? x.classList.contains('del') && x.children[0] : !x.classList.contains('del') && x.children[1]) && (side === 'LEFT' ? x.children[0] : x.children[1]).textContent === String(line));
        const noteEl = (m) => {
          const el = document.createElement('div');
          el.className = 'dl-note';
          el.innerHTML = `<div class="dl-by">${MochiGit.avatar(m.user.avatar_url, m.user.login, 'xs')}<b data-user="${esc(m.user.login)}">${esc(m.user.login)}</b><span>${esc(MochiGit.relTime(m.time))}</span>${can ? '<button class="dt-q" data-line-reply>回复</button>' : ''}</div><div class="md"></div>`;
          el.querySelector('.md').append(m.html ? MochiGit.htmlFragment(m.html) : document.createTextNode(m.body));
          el.item = m;
          return el;
        };
        const put = (m) => {
          const row = rowOf(m.line, m.side);
          if (!row) return false;
          let last = row;
          while (last.nextElementSibling && last.nextElementSibling.classList.contains('dl-note')) last = last.nextElementSibling;
          last.after(noteEl(m));
          return true;
        };
        d.side.filter((m) => m.type === 'code' && m.path === f.path && !m.outdated).sort((a, b) => (a.time < b.time ? -1 : 1)).forEach(put);
        if (!can) return;
        function form(after, target) {
          pre.querySelectorAll('.dl-form').forEach((x) => x.remove());
          const el = document.createElement('div');
          el.className = 'dl-form';
          el.innerHTML = `<textarea class="input" rows="3" placeholder="${target.to ? '回复这一条…' : `对第 ${target.line} 行说点什么…`}（公开发表，支持 Markdown）"></textarea><div class="row"><button class="btn small ghost" data-lf="en">译成英文</button><span class="grow"></span><button class="btn small" data-lf="no">取消</button><button class="btn small primary" data-lf="go">发表</button></div>`;
          after.after(el);
          const ta = el.querySelector('textarea');
          ta.focus();
          el.addEventListener('click', (e) => {
            const b = e.target.closest('[data-lf]');
            if (!b) return;
            if (b.dataset.lf === 'no') return el.remove();
            if (b.dataset.lf === 'en') return void MochiGit.toEnglish(b, ta);
            run(b, async () => {
              const text = ta.value.trim();
              if (!text) return MochiGit.toast('先写点什么');
              const ok = await MochiGit.confirmDialog({ title: '确认发表', message: `将以 @${ctx.me()} 的身份，在 ${at} 的 #${d.number} 的 ${f.path} 第 ${target.line} 行公开评论：\n\n${text.slice(0, 300)}${text.length > 300 ? '…' : ''}`, okText: '发表' });
              if (!ok) return;
              const m = await api('commentLine', at, d.number, { sha: d.pr.sha, path: f.path, line: target.line, side: target.side, body: text, to: target.to || 0 });
              d.side.push(m);
              el.remove();
              if (!put(m)) after.after(noteEl(m));
              MochiGit.toast('发表好了');
            });
          });
        }
        pre.addEventListener('click', (e) => {
          const reply = e.target.closest('[data-line-reply]');
          if (reply) {
            const el = reply.closest('.dl-note');
            return form(el, { line: el.item.line, side: el.item.side, to: el.item.thread });
          }
          const n = e.target.closest('.dl > i');
          const row = n && n.parentElement;
          if (!row || row.classList.contains('hunk') || row.classList.contains('note')) return;
          const del = row.classList.contains('del');
          form(row, { line: Number(row.children[del ? 0 : 1].textContent), side: del ? 'LEFT' : 'RIGHT' });
        });
      };
    }

    const nextPage = (at, d) => (d.kind === 'disc' ? api('getDiscussion', at, d.number, d.next) : api('getThread', at, d.number, { page: d.next }));
    // 问 AI：讨论先把没加载的评论也拿来（最多 500 条），问改动的带上改动
    function askAi(btn) {
      const v = top();
      const at = full;
      const d = v && data.get(key(v));
      if (!d) return;
      const ext = MochiGit.detailViews[v.kind];
      if (ext) return MochiGit.askAi.pick(btn, ext.asks(d), (question) => run(btn, async () => {
        const about = await ext.about(d, v);
        if (at === full) ctx.ask(at, question, about);
      }));
      const kind = v.kind === 'commit' || v.kind === 'cmp' ? v.kind : d.kind === 'pr' ? 'pr' : 'issue';
      MochiGit.askAi.menu(btn, kind, (question, withFiles) =>
        run(btn, async () => {
          if (kind === 'commit' || kind === 'cmp') return ctx.ask(at, question, MochiGit.askAi[kind](d));
          while (d.next && d.items.length < 500) {
            const r = await nextPage(at, d);
            d.items.push(...r.items);
            d.next = r.next;
          }
          const k = `${at}|thread|${v.id}|files`;
          if (withFiles && !data.get(k)) data.set(k, await api('getPrFiles', at, d.number));
          if (at === full) ctx.ask(at, question, MochiGit.askAi.thread(d, withFiles ? data.get(k).files : null));
        })
      );
    }

    function renderFoot(d, v) {
      const repo = ctx.repo(full) || {};
      const me = ctx.me();
      const can = repo.can_push;
      foot.classList.remove('hidden');
      if (!me || repo.archived || (d.locked && !can)) {
        foot.innerHTML = `<div class="dt-shut">${icons.lock}${!me ? '连上 GitHub 以后才能回复。' : repo.archived ? '仓库已归档（只读），不能回复。' : '这个讨论已经锁定，只有仓库维护者还能回复。'}</div>`;
        return;
      }
      const word = WORD[d.kind];
      const own = d.user.login === me || can;
      const act = d.kind === 'disc' || !own || d.state === 'merged' ? '' : d.state === 'closed' ? `<button class="btn small" data-dt="reopen">重新打开</button>` : `<button class="btn small" data-dt="close">关闭 ${word}</button>`;
      // PR：别人的能评审；有写权限的能合并
      const prActs = d.kind !== 'pr' || d.state === 'merged' || d.state === 'closed' ? '' : `${d.user.login === me ? '' : '<button class="btn small" data-dt="review" aria-haspopup="true">评审…</button>'}${can && d.state === 'open' ? '<button class="btn small" data-dt="merge" aria-haspopup="true">合并…</button>' : ''}`;
      foot.innerHTML = `${v.to ? `<div class="dt-to">回复 @${esc(v.to.login)}<button class="icon-btn" data-to-off title="改成回复整个讨论">${icons.close}</button></div>` : ''}<div class="dt-reply"><textarea rows="1" placeholder="写回复…（公开发表，支持 Markdown）" maxlength="60000"></textarea><div class="dt-acts">${act}${prActs}<span class="grow"></span><button class="btn small ghost" data-dt="en" title="把写的中文译成英文（用你设置的 AI），发之前还能改">译成英文</button><button class="btn primary small" data-dt="send" title="发送（${MochiGit.enterKey}）">${icons.send}发送</button></div></div>`;
      const ta = foot.querySelector('textarea');
      ta.value = drafts.get(key(v)) || '';
      const fit = () => {
        ta.style.height = 'auto';
        ta.style.height = Math.min(180, ta.scrollHeight + 2) + 'px';
      };
      ta.addEventListener('input', fit);
      if (ta.value) fit();
    }

    let busy = false;
    async function run(btn, fn) {
      if (busy) return;
      busy = true;
      if (btn) btn.disabled = true;
      try {
        await fn();
      } catch (err) {
        MochiGit.toast(MochiGit.errorText(err), true);
      }
      busy = false;
      if (btn) btn.disabled = false;
    }

    const send = () =>
      run(foot.querySelector('[data-dt="send"]'), async () => {
        const v = top();
        const at = full;
        const k = key(v);
        const d = data.get(k);
        const ta = foot.querySelector('textarea');
        const text = ta.value.trim();
        if (!text) return MochiGit.toast('先写点什么');
        const ok = await MochiGit.confirmDialog({
          title: '确认发送',
          message: `将以 @${ctx.me()} 的身份，在 ${at} 的 #${d.number}「${d.title}」下公开发表回复：\n\n${text.slice(0, 300)}${text.length > 300 ? '…' : ''}\n\n所有人都能看到，确认发送吗？`,
          okText: '发送',
        });
        if (!ok) return;
        const to = d.kind === 'disc' ? v.to : null;
        const item = d.kind === 'disc' ? await api('replyDiscussion', d.id, text, to ? to.node : '') : await api('replyThread', at, d.number, text);
        // 回复某一条的，放在那一串的最后
        const last = to ? d.items.findLastIndex((x) => x.node === to.node || x.to === to.node) : -1;
        last < 0 ? d.items.push(item) : d.items.splice(last + 1, 0, item);
        v.to = null;
        if (!to) d.total++;
        drafts.delete(k);
        MochiGit.toast('已发送');
        if (at !== full || top() !== v) return;
        if (ta.value.trim() === text) ta.value = '';
        v.top = 0;
        const was = body.scrollTop;
        renderThread(d, v, () => true);
        body.scrollTop = to ? was : body.scrollHeight;
      });

    // 评审、合并做完：重新拿一遍
    function again(at, d, v, word) {
      MochiGit.toast(word);
      data.delete(`${at}|thread|${d.number}`);
      ctx.onChange(at);
      if (at === full && top() === v) show(true);
    }
    // 评审：理由用回复框里写的字
    function review(btn) {
      const v = top();
      const at = full;
      const d = data.get(key(v));
      const ta = foot.querySelector('textarea');
      const go = (event, word, hint) => () =>
        run(btn, async () => {
          const text = ta.value.trim();
          if (!text && event !== 'APPROVE') return ta.focus(), MochiGit.toast(hint);
          const ok = await MochiGit.confirmDialog({ title: word, message: `以 @${ctx.me()} 的身份，对 ${at} 的 #${d.number}「${d.title}」${word}${text ? `，并公开发表：\n\n${text.slice(0, 300)}${text.length > 300 ? '…' : ''}` : '？'}`, okText: word });
          if (!ok) return;
          await api('reviewPr', at, d.number, event, text);
          drafts.delete(key(v));
          if (ta.isConnected) ta.value = '';
          again(at, d, v, `${word}了`);
        });
      const r = btn.getBoundingClientRect();
      MochiGit.contextMenu(r.left, r.top - 110, [
        { label: '批准（回复框里的字一起发）', action: go('APPROVE', '批准') },
        { label: '要求修改', action: go('REQUEST_CHANGES', '要求修改', '先在回复框里写清楚要改什么') },
        { label: '只评论', action: go('COMMENT', '评论', '先在回复框里写评论') },
      ], btn);
    }
    function merge(btn) {
      const v = top();
      const at = full;
      const d = data.get(key(v));
      const c = d.pr.checks;
      const warn = [d.pr.conflict && '有冲突，多半合不了', c && c.failedCount && `还有 ${c.failedCount} 项检查没过`, c && c.running && `还有 ${c.running} 项检查在跑`].filter(Boolean).join('；');
      const go = (method, word) => () =>
        run(btn, async () => {
          const ok = await MochiGit.confirmDialog({ title: '合并 PR', message: `把 #${d.number}「${d.title}」合到 ${at} 的 ${d.pr.base}？\n方式：${word}。${warn ? `\n\n注意：${warn}。` : ''}\n\n合并以后改不回来，只能再提一个反向的 PR。`, okText: '合并', danger: !!warn });
          if (!ok) return;
          await api('mergePr', at, d.number, method, d.pr.sha);
          again(at, d, v, '合并好了');
        });
      const r = btn.getBoundingClientRect();
      MochiGit.contextMenu(r.left, r.top - 110, [
        { label: '合并，每个提交都留着', action: go('merge', '每个提交都留着') },
        { label: '压成一个提交再合并', action: go('squash', '压成一个提交') },
        { label: '变基后合并，不留合并记录', action: go('rebase', '变基，不留合并记录') },
      ], btn);
    }

    // 点表情：先不动，等 GitHub 说好了再换成准的数
    const react = (row, emoji, btn) =>
      run(btn, async () => {
        const m = row.item;
        const r = await api('react', m.node, emoji);
        m.reactions = r.reactions;
        const d = data.get(key(top() || {}));
        if (d && m.id === 'top') d.reactions = r.reactions; // 正文那一条是临时拼出来的
        const box = row.isConnected && row.querySelector('.reacts');
        if (box) box.innerHTML = reactInner(r.reactions, true);
      });
    function pickReact(btn, row) {
      const pop = document.createElement('div');
      pop.className = 'rx-pop';
      pop.setAttribute('role', 'menu');
      pop.innerHTML = REACTS.map((e) => `<button role="menuitem" data-e="${e}">${e}</button>`).join('');
      const r = btn.getBoundingClientRect();
      document.body.append(pop);
      pop.style.left = Math.max(6, Math.min(r.left, innerWidth - pop.offsetWidth - 6)) + 'px';
      pop.style.top = (r.top > pop.offsetHeight + 60 ? r.top - pop.offsetHeight - 4 : r.bottom + 4) + 'px';
      const close = () => {
        pop.remove();
        document.removeEventListener('mousedown', out, true);
        document.removeEventListener('keydown', esc1, true);
        body.removeEventListener('scroll', close);
      };
      const out = (e) => !pop.contains(e.target) && close();
      const esc1 = (e) => {
        if (e.key !== 'Escape') return;
        e.preventDefault();
        e.stopPropagation();
        close();
        btn.focus();
      };
      pop.addEventListener('click', (e) => {
        const b = e.target.closest('[data-e]');
        if (!b) return;
        close();
        react(row, b.dataset.e, btn);
      });
      document.addEventListener('mousedown', out, true);
      document.addEventListener('keydown', esc1, true);
      body.addEventListener('scroll', close);
      pop.querySelector('button').focus();
    }

    const setState = (btn, state) =>
      run(btn, async () => {
        const v = top();
        const at = full;
        const d = data.get(key(v));
        const word = WORD[d.kind];
        const ok = await MochiGit.confirmDialog({
          title: state === 'open' ? `重新打开 ${word}` : `关闭 ${word}`,
          message: `${state === 'open' ? '重新打开' : '关闭'} ${at} 的 #${d.number}「${d.title}」？\n大家都能看到是你操作的，以后还能改回来。`,
          okText: state === 'open' ? '重新打开' : '关闭它',
        });
        if (!ok) return;
        await api('setThreadState', at, d.number, state, state === 'closed' && d.kind === 'issue' ? 'completed' : '');
        MochiGit.toast(state === 'open' ? '已重新打开' : '已关闭');
        data.delete(`${at}|thread|${d.number}`);
        ctx.onChange(at);
        if (at === full && top() === v) show(true);
      });

    root.addEventListener('click', (e) => {
      const b = e.target.closest('[data-dt]');
      const v = top();
      if (b) {
        const act = b.dataset.dt;
        if (act === 'back') return self.back();
        if (act === 'refresh') {
          keep();
          data.delete(key(v) + '|files');
          return show(true);
        }
        if (act === 'later') {
          const r = b.getBoundingClientRect();
          return MochiGit.laterMenu(r.right - 180, r.bottom + 4, { full, tab: `${v.kind}:${v.id}`, title: (($('.dt-title .t') || {}).textContent || '').replace(/ #\d+$/, '') }, b);
        }
        if (act === 'browser') {
          const d = data.get(key(v));
          const ext = MochiGit.detailViews[v.kind];
          if (ext) return MochiGit.openExternal((d && d.url) || ext.url(full, v.id));
          return MochiGit.openExternal((d && d.url) || `https://github.com/${full}/${{ commit: 'commit', disc: 'discussions' }[v.kind] || 'issues'}/${v.id}`);
        }
        if (act === 'send') return send();
        if (act === 'tr') return tr.click(e);
        if (act === 'ask') return askAi(b);
        if (act === 'en') return MochiGit.toEnglish(b, foot.querySelector('textarea'));
        if (act === 'review') return review(b);
        if (act === 'merge') return merge(b);
        if (act === 'close') return setState(b, 'closed');
        if (act === 'reopen') return setState(b, 'open');
      }
      const part = e.target.closest('[data-part]');
      if (part) {
        keep();
        v.part = part.dataset.part;
        v.top = 0;
        return renderThread(data.get(key(v)), v, () => top() === v);
      }
      const copy = e.target.closest('[data-copy]');
      if (copy) return void api('copyText', copy.dataset.copy).then(() => MochiGit.toast('已复制提交号'), (err) => MochiGit.toast(MochiGit.errorText(err), true));
      const ro = e.target.closest('[data-run-of]');
      if (ro) {
        e.preventDefault();
        return self.open(full, 'run', ro.dataset.runOf);
      }
      const c = e.target.closest('[data-commit]');
      if (c) {
        e.preventDefault();
        return self.open(full, 'commit', c.dataset.commit);
      }
      if (e.target.closest('[data-quote]')) return quote(e.target.closest('.dt-msg'));
      const row = e.target.closest('.dt-msg');
      const rx = e.target.closest('[data-react]');
      if (rx) return react(row, rx.dataset.react, rx);
      if (e.target.closest('[data-react-add]')) return pickReact(e.target, row);
      if (e.target.closest('[data-to]')) {
        const d = data.get(key(v));
        keep();
        v.to = { node: row.item.to || row.item.node, login: row.item.user.login };
        renderFoot(d, v);
        const ta = foot.querySelector('textarea');
        return ta ? ta.focus() : MochiGit.toast('这里不能回复', true);
      }
      if (e.target.closest('[data-to-off]')) {
        keep();
        v.to = null;
        return renderFoot(data.get(key(v)), v);
      }
      const more = e.target.closest('[data-more]');
      if (more)
        run(more, async () => {
          const d = data.get(key(v));
          const r = await nextPage(full, d);
          d.items.push(...r.items);
          d.next = r.next;
          if (top() !== v) return;
          const at = body.scrollTop;
          renderThread(d, v, () => true);
          body.scrollTop = at;
        });
    });

    function quote(msg) {
      const ta = foot.querySelector('textarea');
      if (!ta || !msg) return MochiGit.toast('这里不能回复', true);
      const sel = String(window.getSelection() || '').trim();
      const text = (sel && msg.contains(window.getSelection().anchorNode) ? sel : msg.raw).trim().split('\n').slice(0, 12).map((l) => '> ' + l).join('\n');
      ta.value = `${ta.value ? ta.value.replace(/\n*$/, '\n\n') : ''}${text}\n\n`;
      ta.dispatchEvent(new Event('input'));
      ta.focus();
    }

    foot.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        send();
      }
    });
    document.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape' || e.defaultPrevented || !top() || document.querySelector('.modal-mask')) return;
      if (e.target.matches && e.target.matches('.dt-foot textarea, .dt-body textarea, .dt-body input') && e.target.value) return e.target.blur(); // 写了一半：先离开输入框，不关
      if (e.target.matches && e.target.matches('input, textarea, select') && !root.contains(e.target)) return;
      e.preventDefault();
      self.back();
    });

    const self = {
      // 打开一条；force：不用上次的，重新拿
      open(name, kind, id, opts = {}) {
        keep();
        full = name;
        const s = stack();
        const v = top();
        if (!v || v.kind !== kind || v.id !== String(id)) s.push({ kind, id: String(id), top: 0, part: opts.files ? 'files' : 'talk' });
        if (s.length > 30) s.shift();
        stacks.set(full, s);
        show();
      },
      back() {
        keep();
        stack().pop();
        show();
        if (!top() && ctx.onClose) ctx.onClose();
      },
      // 换到别的仓库 / 点了标签
      enter(name) {
        keep();
        full = name;
        show();
      },
      clear() {
        keep();
        stacks.delete(full);
        turn++;
        show();
      },
      // 仓库信息后到：能不能关闭、是不是归档了，这时才知道
      repoReady(name) {
        const v = name === full && top();
        const ext = v && MochiGit.detailViews[v.kind];
        if (ext && ext.needRepo && data.get(key(v))) {
          keep();
          return show();
        }
        const d = v && v.kind === 'thread' && data.get(key(v));
        if (!d || (d.pr && v.part === 'files')) return;
        keep();
        renderFoot(d, v);
      },
      forget(name) {
        for (const k of [...data.keys()]) if (k.startsWith(name + '|')) data.delete(k);
      },
      isOpen: () => !!top(),
    };
    return self;
  };
  MochiGit.filesView = filesView;
})();
