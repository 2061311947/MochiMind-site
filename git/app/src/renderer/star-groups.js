// MochiGit · Author: LiuZeen
// 「星标」列表的分组、筛选、排序、多选。分组只存在本机（src/main/groups.js），没建过分组时列表和以前一样。
(function () {
  'use strict';
  const MochiGit = window.MochiGit;
  const { esc, icons, api } = MochiGit;
  const VIEW_KEY = 'mochigit.starView';
  const SORTS = [['active', '最近活跃'], ['starred', '最近 star'], ['stars', 'star 最多'], ['name', '名字']];
  const CONDS = [['fresh', '有新动态'], ['release', '有新版本'], ['none', '还没分组'], ['muted', '免打扰的'], ['archived', '已归档']];

  // ctx：{ repos() 全部星标, changed() 重画列表, openSubpage(标题, opts), markRead(仓库们), leave() }
  MochiGit.createStarTools = function (ctx) {
    let groups = { list: [], of: {}, only: [] };
    let only = new Set();
    let saved = {};
    try {
      saved = JSON.parse(localStorage.getItem(VIEW_KEY)) || {};
    } catch {
      /* 坏了就用默认 */
    }
    const view = { group: typeof saved.group === 'string' ? saved.group : '', sort: SORTS.some(([k]) => k === saved.sort) ? saved.sort : 'active', lang: '', cond: '' };
    let picking = null; // 多选：选中的仓库 id；null = 没在多选
    let pop = null;
    const chips = document.querySelector('#star-chips');
    const btn = document.querySelector('#btn-filter');
    const oops = (err) => MochiGit.toast(MochiGit.errorText(err), true);

    const keep = () => localStorage.setItem(VIEW_KEY, JSON.stringify({ group: view.group, sort: view.sort }));
    const groupOf = (r) => groups.of[r.id] || '';
    const nameOf = (id) => (groups.list.find((g) => g.id === id) || {}).name || '';
    const countOf = (id) => ctx.repos().filter((r) => groupOf(r) === id).length;

    function use(g) {
      groups = g;
      only = new Set(g.only);
      if (view.group && !groups.list.some((x) => x.id === view.group)) view.group = '';
    }
    async function save(next, undo) {
      const before = groups;
      try {
        use(await api('setGroups', next));
      } catch (err) {
        oops(err);
        return false;
      }
      ctx.changed();
      if (undo) MochiGit.toast(undo, false, { label: '撤销', run: () => save(before) });
      return true;
    }
    const copy = () => ({ list: groups.list.map((g) => ({ ...g })), of: { ...groups.of }, only: [...groups.only] });
    const freeId = (list) => {
      const used = new Set(list.map((g) => g.id));
      let i = 1;
      while (used.has('g' + i)) i++;
      return 'g' + i;
    };

    // ---------- 列表 ----------
    const COND = { fresh: (r) => !r.muted && r.unread > 0, release: (r) => !!r.latestRelease, none: (r) => !groupOf(r), muted: (r) => r.muted, archived: (r) => r.archived };
    const filtering = () => !!(view.lang || view.cond);
    function filter(list) {
      return list.filter((r) => (!view.group || groupOf(r) === view.group) && (!view.lang || (r.language || '其他') === view.lang) && (!view.cond || COND[view.cond](r)));
    }
    function sort(list, prefs) {
      if (view.sort === 'active') return MochiGit.sortRepos(list, prefs);
      const pin = new Set((prefs.pinned || []).map(String));
      const t = (s) => (s ? Date.parse(s) || 0 : 0);
      const by = { starred: (a, b) => t(b.starred_at) - t(a.starred_at), stars: (a, b) => b.stargazers_count - a.stargazers_count, name: (a, b) => a.name.localeCompare(b.name) }[view.sort];
      return list.slice().sort((a, b) => pin.has(String(b.id)) - pin.has(String(a.id)) || by(a, b) || a.full_name.localeCompare(b.full_name));
    }

    // 上面那一排分组：建了分组才有
    function renderChips(on) {
      btn.classList.toggle('hidden', !on);
      btn.classList.toggle('on', filtering() || view.sort !== 'active');
      const show = on && groups.list.length > 0 && !picking;
      chips.classList.toggle('hidden', !show);
      if (!show) return;
      const all = ctx.repos();
      const n = new Map();
      for (const r of all) n.set(groupOf(r), (n.get(groupOf(r)) || 0) + 1);
      const left = chips.scrollLeft;
      chips.innerHTML =
        [['', '全部', all.length], ...groups.list.map((g) => [g.id, g.name, n.get(g.id) || 0])]
          .map(([id, name, k]) => `<button class="chip ${view.group === id ? 'on' : ''}" data-group="${id}" role="tab" aria-selected="${view.group === id}">${esc(name)}<span>${k}</span></button>`)
          .join('') + `<button class="chip edit" data-manage title="整理分组">${icons.sliders}</button>`;
      chips.scrollLeft = left;
      const cur = chips.querySelector('.on');
      if (cur && (cur.offsetLeft < left || cur.offsetLeft + cur.offsetWidth > left + chips.clientWidth)) chips.scrollLeft = cur.offsetLeft - 40;
    }
    // 列表上面的提示条：正在筛选什么 / 正在多选
    function barHtml(count) {
      if (picking) {
        return `<div class="daily-bar pick-bar"><span>选了 <b>${picking.size}</b> 个</span><button class="btn small ghost" data-star="pick-all">全选</button><button class="btn small primary" data-star="move" ${picking.size ? '' : 'disabled'}>移到分组</button><button class="btn small ghost" data-star="pick-more" ${picking.size ? '' : 'disabled'} aria-haspopup="true">更多</button><button class="icon-btn" data-star="pick-end" title="不选了（Esc）">${icons.close}</button></div>`;
      }
      if (!filtering()) return '';
      const what = [view.lang, view.cond && CONDS.find(([k]) => k === view.cond)[1]].filter(Boolean).join(' · ');
      return `<div class="daily-bar">${icons.sliders}<span>${esc(what)}：<b>${count}</b> 个</span><button class="btn small ghost" data-star="clear">看全部</button></div>`;
    }
    const isPicked = (r) => !!picking && picking.has(r.id);

    // ---------- 筛选和排序 ----------
    function closePop() {
      if (!pop) return;
      pop.remove();
      pop = null;
      btn.setAttribute('aria-expanded', 'false');
    }
    function openPop() {
      if (pop) return closePop();
      const langs = new Map();
      for (const r of ctx.repos()) langs.set(r.language || '其他', (langs.get(r.language || '其他') || 0) + 1);
      const top = [...langs].sort((a, b) => b[1] - a[1]).slice(0, 14);
      pop = document.createElement('div');
      pop.className = 'star-pop';
      pop.setAttribute('role', 'dialog');
      pop.setAttribute('aria-label', '筛选和排序');
      const draw = () => {
        const opt = (kind, v, label, on, extra = '') => `<button class="opt ${on ? 'on' : ''}" data-set="${kind}" data-v="${esc(v)}" aria-pressed="${on}">${label}${extra}</button>`;
        pop.innerHTML = `<div class="sp-t">排序</div><div class="sp-row">${SORTS.map(([k, t]) => opt('sort', k, t, view.sort === k)).join('')}</div>
          <div class="sp-t">只看</div><div class="sp-row">${CONDS.filter(([k]) => k !== 'none' || groups.list.length).map(([k, t]) => opt('cond', k, t, view.cond === k)).join('')}</div>
          <div class="sp-t">语言</div><div class="sp-row">${top.map(([l, n]) => opt('lang', l, `<i style="background:${MochiGit.LANG_COLORS[l] || 'var(--gray-400)'}"></i>${esc(l)}`, view.lang === l, `<span>${n}</span>`)).join('')}</div>
          <div class="sp-foot"><button class="btn small" data-set="manage">${groups.list.length ? '整理分组' : '给星标分组'}</button>${filtering() || view.sort !== 'active' ? '<button class="btn small ghost" data-set="reset">恢复默认</button>' : ''}</div>`;
      };
      draw();
      document.body.append(pop);
      const r = btn.getBoundingClientRect();
      pop.style.top = r.bottom + 6 + 'px';
      pop.style.maxHeight = innerHeight - r.bottom - 16 + 'px';
      btn.setAttribute('aria-expanded', 'true');
      pop.addEventListener('click', (e) => {
        const b = e.target.closest('[data-set]');
        if (!b) return;
        const { set, v } = b.dataset;
        if (set === 'manage') {
          closePop();
          return manage();
        }
        if (set === 'reset') Object.assign(view, { sort: 'active', lang: '', cond: '' });
        else if (set === 'sort') view.sort = v;
        else view[set] = view[set] === v ? '' : v;
        keep();
        draw();
        ctx.changed();
      });
    }
    btn.addEventListener('click', openPop);
    document.addEventListener('mousedown', (e) => pop && !pop.contains(e.target) && !btn.contains(e.target) && closePop());
    document.addEventListener(
      'keydown',
      (e) => {
        if (e.key !== 'Escape' || document.querySelector('.modal-mask, .ctx-menu')) return;
        if (pop) closePop();
        else if (picking) endPick();
        else return;
        e.preventDefault();
        e.stopPropagation();
      },
      true
    );
    window.addEventListener('blur', closePop);

    chips.addEventListener('click', (e) => {
      if (e.target.closest('[data-manage]')) return manage();
      const c = e.target.closest('[data-group]');
      if (!c) return;
      view.group = c.dataset.group;
      keep();
      ctx.changed();
    });
    chips.addEventListener('wheel', (e) => {
      if (!e.deltaY || chips.scrollWidth <= chips.clientWidth) return;
      chips.scrollLeft += e.deltaY;
      e.preventDefault();
    }, { passive: false });
    chips.addEventListener('contextmenu', (e) => {
      const c = e.target.closest('[data-group]');
      if (!c || !c.dataset.group) return;
      e.preventDefault();
      MochiGit.contextMenu(e.clientX, e.clientY, [{ label: '改名', action: () => rename(c.dataset.group) }, { label: '整理分组', action: manage }, 'sep', { label: '删掉这个分组', danger: true, action: () => removeGroup(c.dataset.group) }]);
    });

    // ---------- 移到分组 ----------
    async function addGroup(list, name) {
      const n = String(name || '').replace(/\s+/g, ' ').trim().slice(0, 20);
      if (!n) return '';
      const old = list.find((g) => g.name === n);
      if (old) return old.id;
      if (list.length >= 40) {
        MochiGit.toast('最多 40 个分组', true);
        return '';
      }
      const id = freeId(list);
      list.push({ id, name: n });
      return id;
    }
    async function moveTo(repos, id, next = copy()) {
      for (const r of repos) {
        if (id) next.of[r.id] = id;
        else delete next.of[r.id];
      }
      const name = id ? next.list.find((g) => g.id === id).name : '';
      return save(next, `${repos.length > 1 ? `${repos.length} 个仓库` : repos[0].name}${id ? `放进「${name}」了` : '不分组了'}`);
    }
    // 选一个组：点了就移过去，或者当场新建一个
    function choose(repos) {
      const same = repos.every((r) => groupOf(r) === groupOf(repos[0])) ? groupOf(repos[0]) : null;
      const mask = document.createElement('div');
      mask.className = 'modal-mask';
      mask.innerHTML = `<div class="modal" role="dialog" aria-label="移到分组"><div class="modal-title">${repos.length > 1 ? `把 ${repos.length} 个仓库移到` : `把 ${esc(repos[0].name)} 移到`}</div>
        <div class="modal-body gp-body">${groups.list.length ? `<div class="gp-list">${groups.list.map((g) => `<button data-to="${g.id}" class="${same === g.id ? 'on' : ''}">${same === g.id ? icons.check : icons.folder}<span>${esc(g.name)}</span><em>${countOf(g.id)}</em></button>`).join('')}${same !== '' ? `<button data-to="">${icons.close}<span>不分组</span></button>` : ''}</div>` : ''}
          <div class="gp-new"><input class="input" maxlength="20" placeholder="新分组的名字" spellcheck="false"><button class="btn primary" data-new>新建并移过去</button></div></div>
        <div class="modal-foot"><button class="btn" data-no>取消</button></div></div>`;
      const input = mask.querySelector('input');
      const close = () => {
        mask.remove();
        document.removeEventListener('keydown', onKey, true);
      };
      const onKey = (e) => {
        if (e.key === 'Escape' && !e.isComposing) {
          e.stopPropagation();
          close();
        }
      };
      const go = async (id, next) => {
        close();
        if (await moveTo(repos, id, next)) endPick();
      };
      const create = async () => {
        const next = copy();
        const id = await addGroup(next.list, input.value);
        if (id) go(id, next);
        else input.focus();
      };
      mask.addEventListener('click', (e) => {
        const to = e.target.closest('[data-to]');
        if (to) go(to.dataset.to);
        else if (e.target.closest('[data-new]')) create();
        else if (e.target.closest('[data-no]')) close();
      });
      input.addEventListener('keydown', (e) => e.key === 'Enter' && !e.isComposing && create());
      MochiGit.onMaskClick(mask, close);
      document.addEventListener('keydown', onKey, true);
      document.body.append(mask);
      (groups.list.length ? mask.querySelector('[data-to]') : input).focus();
    }

    // ---------- 多选 ----------
    function startPick(repo) {
      picking = new Set(repo ? [repo.id] : []);
      ctx.changed();
    }
    function endPick() {
      if (!picking) return;
      picking = null;
      ctx.changed();
    }
    const picked = () => ctx.repos().filter((r) => picking && picking.has(r.id));
    function toggle(id) {
      if (picking.has(id)) picking.delete(id);
      else picking.add(id);
      ctx.changed();
    }
    // 提示条上的按钮。shown：现在列表里显示着的
    function act(name, shown, el) {
      if (name === 'clear') {
        Object.assign(view, { lang: '', cond: '' });
        return ctx.changed();
      }
      if (name === 'pick-end') return endPick();
      if (name === 'pick-all') {
        const all = shown.every((r) => picking.has(r.id));
        for (const r of shown) all ? picking.delete(r.id) : picking.add(r.id);
        return ctx.changed();
      }
      if (!picking.size) return;
      if (name === 'move') return choose(picked());
      if (name === 'pick-more') {
        const list = picked();
        const r = el.getBoundingClientRect();
        const allOnly = list.every((x) => only.has(x.id));
        const items = [{ label: allOnly ? '有提交也提醒' : '只提醒新版本', action: () => setOnly(list, !allOnly).then(endPick) }];
        if (list.some((x) => !x.muted && x.unread > 0)) items.push({ label: '标为已读', action: () => { ctx.markRead(list.filter((x) => !x.muted && x.unread > 0)); endPick(); } });
        MochiGit.contextMenu(r.left, r.bottom + 4, items, el);
      }
    }
    // 只提醒新版本：提交不算新动态
    function setOnly(repos, on) {
      const next = copy();
      const ids = new Set(repos.map((r) => r.id));
      next.only = next.only.filter((x) => !ids.has(x)).concat(on ? [...ids] : []);
      return save(next, on ? `${repos.length > 1 ? `${repos.length} 个仓库` : repos[0].name}以后只提醒新版本` : `${repos.length > 1 ? `${repos.length} 个仓库` : repos[0].name}有提交也提醒了`);
    }

    // ---------- 整理分组 ----------
    async function rename(id) {
      const v = await MochiGit.promptDialog({ title: '分组改名', value: nameOf(id), okText: '保存', max: 20 });
      if (v === null || !v.trim() || v.trim() === nameOf(id)) return;
      if (groups.list.some((g) => g.id !== id && g.name === v.trim())) return MochiGit.toast('已经有这个名字的分组了', true);
      const next = copy();
      next.list.find((g) => g.id === id).name = v.trim();
      if (await save(next)) redraw();
    }
    async function removeGroup(id) {
      const n = countOf(id);
      const ok = await MochiGit.confirmDialog({ title: '删掉分组', message: `删掉分组「${nameOf(id)}」？\n${n ? `里面的 ${n} 个仓库变成没分组，` : ''}星标不受影响。`, okText: '删掉分组', danger: true });
      if (!ok) return;
      const next = copy();
      next.list = next.list.filter((g) => g.id !== id);
      for (const [r, g] of Object.entries(next.of)) if (g === id) delete next.of[r];
      if (await save(next, '分组删掉了')) redraw();
    }
    // lists：从 GitHub 网页上的星标列表带过来；不然是按主题分
    async function auto(lists) {
      let r;
      try {
        r = await api(lists ? 'groupsFromLists' : 'autoGroups');
      } catch (err) {
        return oops(err);
      }
      if (!r.added.length) return MochiGit.toast(ctx.repos().every((x) => groupOf(x)) ? '全部都分好组了' : lists ? '你的 GitHub 星标列表里没有能带过来的' : '剩下的看不出是哪一类，要自己分', false);
      const ok = await MochiGit.confirmDialog({
        title: lists ? '从 GitHub 的列表带过来' : '按主题自动分组',
        message: `${lists ? '你在 GitHub 网页上分的星标列表，可以这样带过来：' : '看仓库的主题标签和简介，可以这样分：'}\n\n${r.added.map((a) => `${a.name}　${a.count} 个${a.fresh ? '' : '（放进已有的组）'}`).join('\n')}\n\n${r.left ? `还有 ${r.left} 个看不出来，先不分。` : ''}已经分好的不动。分完以后可以随时改。`,
        okText: '就这样分',
      });
      if (ok && (await save(r.groups, '分好了'))) redraw();
    }
    let page = null;
    const redraw = () => page && page.isConnected && drawManage();
    function drawManage() {
      const none = ctx.repos().filter((r) => !groupOf(r)).length;
      page.innerHTML = `<div class="form"><div class="help">像聊天软件的好友分组：一个仓库在一个组里，分组只存在这台${MochiGit.isMobile ? '手机' : '电脑'}上，不影响 GitHub 上的星标。在列表里${MochiGit.isMobile ? '长按' : '右键'}一个仓库可以「移到分组」或者「多选」。</div>
        <div class="row"><button class="btn primary" data-m="new">新建分组</button><button class="btn" data-m="auto">按主题自动分</button><button class="btn" data-m="more" aria-haspopup="true">更多</button></div></div>
        ${groups.list.length ? `<div class="gm-list">${groups.list.map((g, i) => `<div class="gm" data-id="${g.id}"><button class="gm-name" data-m="open" title="看这个组">${icons.folder}<span>${esc(g.name)}</span><em>${countOf(g.id)}</em></button><button class="icon-btn" data-m="up" title="往前移" ${i ? '' : 'disabled'}>${icons.chevronRight}</button><button class="icon-btn" data-m="down" title="往后移" ${i < groups.list.length - 1 ? '' : 'disabled'}>${icons.chevronRight}</button><button class="icon-btn" data-m="name" title="改名">${icons.note}</button><button class="icon-btn" data-m="del" title="删掉">${icons.trash}</button></div>`).join('')}</div><div class="form"><div class="help">${none ? `还有 ${none} 个仓库没分组。` : '全部都分好组了。'}</div></div>` : MochiGit.emptyHtml('还没有分组', 'folder')}`;
    }
    function manage() {
      page = ctx.openSubpage('星标分组');
      drawManage();
      page.addEventListener('click', async (e) => {
        const b = e.target.closest('[data-m]');
        if (!b) return;
        const id = (b.closest('.gm') || { dataset: {} }).dataset.id;
        const m = b.dataset.m;
        if (m === 'auto') return auto();
        if (m === 'more') {
          const r = b.getBoundingClientRect();
          const save2 = (kind) => async () => {
            try {
              const out = await api('exportStars', kind);
              if (!out) return;
              if (out.text === undefined) return MochiGit.toast('存好了：' + out.file, false, { label: '打开所在文件夹', run: () => api('revealExport', out.file).catch(() => {}) });
              await api('copyText', out.text);
              MochiGit.toast(`${ctx.repos().length} 个星标复制成 Markdown 了`);
            } catch (err) {
              oops(err);
            }
          };
          return MochiGit.contextMenu(r.left, r.bottom + 4, [
            { label: '从 GitHub 的列表带过来…', action: () => auto(true) },
            'sep',
            { label: '星标复制成 Markdown', action: save2('md') },
            ...(MochiGit.isMobile ? [] : [{ label: '星标存成 Markdown 文件…', action: save2('md-file') }, { label: '星标存成表格（CSV）…', action: save2('csv') }]),
          ], b);
        }
        if (m === 'name') return rename(id);
        if (m === 'del') return removeGroup(id);
        if (m === 'open') {
          view.group = id;
          keep();
          ctx.changed();
          return ctx.leave();
        }
        if (m === 'new') {
          const v = await MochiGit.promptDialog({ title: '新建分组', placeholder: '比如：工具、论文代码', okText: '新建', max: 20 });
          const next = copy();
          const before = next.list.length;
          if (!v || !(await addGroup(next.list, v))) return;
          if (next.list.length === before) return MochiGit.toast('已经有这个名字的分组了', true);
          if (await save(next)) redraw();
          return;
        }
        const next = copy();
        const i = next.list.findIndex((g) => g.id === id);
        const [g] = next.list.splice(i, 1);
        next.list.splice(m === 'up' ? i - 1 : i + 1, 0, g);
        if (await save(next)) redraw();
      });
    }

    return {
      // 登录以后、别处改了以后
      load: () => api('getGroups').then((g) => (use(g), ctx.changed()), () => {}),
      use: (g) => (use(g), ctx.changed()),
      isOnly: (id) => only.has(id),
      filter, sort, renderChips, barHtml, act, isPicked, toggle, startPick, endPick, closePop, choose, setOnly, manage,
      picking: () => !!picking,
      active: () => !!view.group || filtering(),
      emptyText: () => (view.group && !filtering() ? `「${esc(nameOf(view.group))}」里还没有仓库` : '没有符合的仓库'),
      menu: (repo) => [{ label: '移到分组…', action: () => choose([repo]) }, { label: '多选…', action: () => startPick(repo) }, { label: only.has(repo.id) ? '有提交也提醒' : '只提醒新版本', action: () => setOnly([repo], !only.has(repo.id)) }],
    };
  };
})();
