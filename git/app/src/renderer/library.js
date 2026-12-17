// MochiGit · Author: LiuZeen
// 主面板「本地收藏」：收藏目录里的文件夹、网页快照和文献，先文件夹后文件。
// 文件都在收藏目录里（资源管理器里也能看到），这里只负责浏览、整理和预览；增删改都交给主进程。
// 用法：MochiGit.libraryView.mount(容器)，切到「本地收藏」时 show()，搜索框变化时 search(q)
(function () {
  'use strict';
  const MochiGit = window.MochiGit;
  const { esc, icons, api } = MochiGit;

  const KIND = {
    web: { icon: 'globe', label: '网页快照' },
    pdf: { icon: 'filePdf', label: 'PDF' },
    image: { icon: 'fileImage', label: '图片' },
    doc: { icon: 'fileText', label: '文档' },
    text: { icon: 'fileText', label: '文本' },
    slides: { icon: 'file', label: '演示文稿' },
    sheet: { icon: 'file', label: '表格' },
    book: { icon: 'book', label: '电子书' },
    note: { icon: 'note', label: '心得' },
    file: { icon: 'file', label: '文件' },
  };
  const DRAG_TYPE = 'application/x-mochigit-lib';

  // 树形：文件夹在原地展开 / 收起（像 QQ 的好友分组），不再点进去。展开着哪些文件夹记在 localStorage
  const OPEN_KEY = 'mochigit.lib.open';
  const loadOpen = () => {
    try {
      const a = JSON.parse(localStorage.getItem(OPEN_KEY) || '[]');
      return new Set(Array.isArray(a) ? a.filter((x) => typeof x === 'string') : []);
    } catch {
      return new Set();
    }
  };
  const st = {
    root: null, // 容器
    tree: new Map(), // 文件夹 rel → { folders, items }（'' 是收藏最外层）
    open: loadOpen(),
    query: '',
    results: null,
    selected: null, // rel
    error: null,
    loading: false,
    shown: false,
  };
  let seq = 0;

  const host = (url) => {
    try {
      return new URL(url).hostname.replace(/^www\./, '');
    } catch {
      return '';
    }
  };
  const fmtDay = (iso) => {
    const d = new Date(iso);
    return isNaN(d) ? '' : `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };

  function mount(container) {
    st.root = container;
    container.addEventListener('click', onClick);
    container.addEventListener('dblclick', onDblClick);
    container.addEventListener('contextmenu', onContextMenu);
    container.addEventListener('keydown', onKey);
    container.addEventListener('dragstart', onDragStart);
    container.addEventListener('dragover', onDragOver);
    container.addEventListener('dragleave', onDragLeave);
    container.addEventListener('drop', onDrop);
    if (window.mochigit && window.mochigit.onLibraryChanged) {
      window.mochigit.onLibraryChanged(() => {
        if (st.shown) refresh();
      });
    }
  }

  function show() {
    st.shown = true;
    refresh();
    api('libInfo')
      .then((info) => setExtensionSeen(!!info.extensionSeenAt))
      .catch(() => {});
  }
  function hide() {
    st.shown = false;
  }

  const saveOpen = () => localStorage.setItem(OPEN_KEY, JSON.stringify([...st.open]));

  // 重读最外层和所有展开着的文件夹（被删掉 / 改了名的从展开记录里去掉）
  async function refresh() {
    if (st.query) return runSearch();
    const my = ++seq;
    if (!st.tree.has('')) {
      st.loading = true;
      render();
    }
    const rels = ['', ...st.open];
    const got = await Promise.all(rels.map((r) => api('libList', r).then((d) => [r, d], (err) => [r, null, err])));
    if (my !== seq) return;
    const tree = new Map();
    let rootErr = null;
    for (const [r, d, err] of got) {
      if (d) tree.set(r, d);
      else if (r === '') rootErr = err;
      else st.open.delete(r);
    }
    saveOpen();
    // 刷新进行的同时展开了别的文件夹：那次展开读到的内容在旧表里，合并过来，免得它一直显示「正在读取…」
    for (const r of st.open) if (!tree.has(r) && st.tree.has(r)) tree.set(r, st.tree.get(r));
    st.tree = tree;
    st.error = rootErr;
    st.loading = false;
    render();
  }

  // 展开 / 收起一个文件夹（第一次展开时读它的内容）
  async function toggle(rel, force) {
    const willOpen = force === undefined ? !st.open.has(rel) : force;
    if (willOpen) st.open.add(rel);
    else st.open.delete(rel);
    saveOpen();
    render();
    if (willOpen && !st.tree.has(rel)) {
      try {
        st.tree.set(rel, await api('libList', rel));
      } catch (err) {
        st.open.delete(rel);
        saveOpen();
        MochiGit.toast(MochiGit.errorText(err), true);
      }
      render();
    }
  }
  // 展开到某个文件夹（它和它的上级都展开）
  function reveal(rel) {
    const parts = rel ? rel.split('/') : [];
    for (let i = 1; i <= parts.length; i++) st.open.add(parts.slice(0, i).join('/'));
    saveOpen();
    refresh();
  }
  // 新建文件夹、导入放到哪：选中的是文件夹就放进去，选中的是文件就放到它所在的文件夹，没选就放最外层
  function curFolder() {
    if (!st.selected) return '';
    if (isFolder(st.selected)) return st.selected;
    return itemOf(st.selected) ? parentOf(st.selected) : '';
  }

  function search(q) {
    st.query = q.trim();
    if (!st.query) {
      st.results = null;
      return refresh();
    }
    runSearch();
  }
  async function runSearch() {
    const my = ++seq;
    try {
      const r = await api('libSearch', st.query);
      if (my !== seq) return;
      st.results = r;
      st.error = null;
    } catch (err) {
      if (my !== seq) return;
      st.error = err;
    }
    render();
  }

  // ---------- 画 ----------
  function crumbs() {
    return `<span class="lib-crumb cur" data-drop="" title="拖到这里 = 放到最外层">${icons.library}<span>收藏</span></span>`;
  }

  const indent = (depth) => (depth ? ` style="padding-left:calc(var(--sp-3) + ${depth * 18}px)"` : '');

  function folderRow(f, depth, isOpen) {
    const sel = st.selected === f.rel ? ' selected' : '';
    return `<div class="lib-row folder${sel}${isOpen ? ' open' : ''}" tabindex="0" draggable="true" data-rel="${esc(f.rel)}" data-folder="1" data-drop="${esc(f.rel)}" data-depth="${depth}" aria-expanded="${isOpen}"${indent(depth)}>
      <span class="lib-caret">${icons.chevronRight}</span>
      <span class="lib-ic folder">${isOpen ? icons.folderOpen : icons.folder}</span>
      <span class="lib-name">${esc(f.name)}</span>
      <span class="lib-count">${f.count}</span>
    </div>`;
  }

  // 一层的内容：先文件夹（展开的接着画它里面的东西，往里缩进），再文件
  function level(rel, depth) {
    const d = st.tree.get(rel);
    if (!d) return '';
    let html = '';
    for (const f of d.folders) {
      const isOpen = st.open.has(f.rel);
      html += folderRow(f, depth, isOpen);
      if (!isOpen) continue;
      if (!st.tree.has(f.rel)) html += `<div class="lib-sub-hint"${indent(depth + 1)}>正在读取…</div>`;
      else html += level(f.rel, depth + 1) || `<div class="lib-sub-hint" data-drop="${esc(f.rel)}"${indent(depth + 1)}>空文件夹，把文件拖到这里就收进来</div>`;
    }
    for (const it of d.items) html += itemRow(it, false, depth);
    return html;
  }

  function itemRow(it, showPath, depth = 0) {
    const k = KIND[it.kind] || KIND.file;
    const sel = st.selected === it.rel ? ' selected' : '';
    const where = showPath ? it.rel.split('/').slice(0, -1).join(' / ') || '收藏' : '';
    const ext = it.ext ? it.ext.toUpperCase() : '';
    const what = it.url ? host(it.url) : k.label + (ext && ext !== k.label ? ' · ' + ext : '');
    const sub = [it.hit ? `在${it.hit}里找到` : '', where, what, fmtDay(it.addedAt), MochiGit.fmtSize(it.size)].filter(Boolean).join(' · ');
    const tags = it.tags.length ? `<div class="lib-tags">${it.tags.map((t) => `<span class="lib-tag">${esc(t)}</span>`).join('')}</div>` : '';
    const note = it.note ? `<div class="lib-note">${esc(it.note.split('\n')[0].slice(0, 120))}</div>` : '';
    // 心得和批注挂在原文件下面：点「心得」直接打开阅读窗口的心得
    const chips = [
      it.noteRel ? `<button class="lib-chip note" data-note="${esc(it.rel)}" title="打开心得（${esc(it.noteRel.split('/').pop())}）">${icons.note}<span>心得</span></button>` : '',
      it.annots ? `<span class="lib-chip" title="${it.annots} 条高亮和批注">${icons.bookmark}<span>批注 ${it.annots}</span></span>` : '',
    ].join('');
    const chipRow = chips ? `<div class="lib-chips">${chips}</div>` : '';
    return `<div class="lib-row lib-file kind-${esc(it.isNote ? 'note' : it.kind)}${sel}" tabindex="0" draggable="true" data-rel="${esc(it.rel)}" data-depth="${depth}" title="${esc(it.title)}"${indent(depth)}>
      <span class="lib-ic">${icons[(it.isNote ? KIND.note : k).icon] || icons.file}</span>
      <div class="lib-main">
        <div class="lib-title">${esc(it.title)}</div>
        <div class="lib-sub">${esc(sub)}</div>
        ${tags}${note}${chipRow}
      </div>
    </div>`;
  }

  function render() {
    const box = st.root;
    if (!box) return;
    const head = `<div class="lib-head">
      <div class="lib-crumbs">${st.query ? `<span class="lib-crumb cur">${icons.search}<span>搜索「${esc(st.query)}」</span></span>` : crumbs()}</div>
      <div class="lib-tools">
        <button class="icon-btn" data-act="mkdir" title="新建文件夹">${icons.folderPlus}</button>
        <button class="icon-btn" data-act="import" title="导入文献和文件（也可以直接把文件拖进来）">${icons.filePlus}</button>
        <button class="icon-btn" data-act="more" title="更多">${icons.more}</button>
      </div>
    </div>`;
    let body = '';
    if (st.error) body = MochiGit.errorBox(esc(MochiGit.errorText(st.error)));
    else if (st.query) {
      const r = st.results || [];
      body = r.length ? r.map((it) => itemRow(it, true)).join('') : MochiGit.emptyHtml(`没有找到「${st.query}」`, 'search');
    } else if (st.loading || !st.tree.has('')) body = MochiGit.skeleton('正在读取收藏…', { rows: 5, avatar: false });
    else {
      const top = st.tree.get('');
      if (!top.folders.length && !top.items.length) {
        body = MochiGit.emptyHtml(
          '还没有收藏。把 PDF、文档拖进来，或者用浏览器插件一键保存网页',
          'folder',
          `<div class="lib-empty-acts"><button class="btn small" data-act="import">导入文件</button><button class="btn small" data-act="extension">安装浏览器插件</button></div>`,
          'hug'
        );
      } else body = level('', 0);
    }
    box.innerHTML = head + tipHtml() + `<div class="lib-list">${body}</div><div class="lib-drop-hint">${icons.download}<span>松开就收藏；放到文件夹上就收进那个文件夹</span></div>`;
  }

  // ---------- 找条目 ----------
  function itemOf(rel) {
    if (st.query) return (st.results || []).find((x) => x.rel === rel);
    for (const d of st.tree.values()) {
      const hit = d.items.find((x) => x.rel === rel);
      if (hit) return hit;
    }
    return undefined;
  }
  function isFolder(rel) {
    for (const d of st.tree.values()) if (d.folders.some((f) => f.rel === rel)) return true;
    return false;
  }
  const parentOf = (rel) => rel.split('/').slice(0, -1).join('/');

  // ---------- 操作 ----------
  async function act(fn, okMsg) {
    try {
      const r = await fn();
      if (okMsg) MochiGit.toast(okMsg);
      refresh();
      return r;
    } catch (err) {
      MochiGit.toast(MochiGit.errorText(err), true);
      return null;
    }
  }

  function open(rel) {
    if (isFolder(rel)) return toggle(rel);
    const it = itemOf(rel);
    if (it) api('libOpen', it).catch((e) => MochiGit.toast(MochiGit.errorText(e), true));
  }
  // 写心得：在阅读窗口里打开这份收藏的心得（没有就新建「<名字>.心得.md」）
  function writeNote(rel) {
    api('libNote', rel).catch((e) => MochiGit.toast(MochiGit.errorText(e), true));
  }

  async function mkdir() {
    const parent = curFolder();
    const name = await MochiGit.promptDialog({ title: parent ? `在「${parent.split('/').pop()}」里新建文件夹` : '新建文件夹', placeholder: '文件夹名字', value: '新建文件夹', okText: '新建' });
    if (name === null || !name.trim()) return;
    if (parent) st.open.add(parent);
    act(() => api('libMkdir', parent, name.trim()));
  }

  async function rename(rel) {
    const it = itemOf(rel);
    const cur = it ? it.name : rel.split('/').pop();
    const name = await MochiGit.promptDialog({ title: it ? '重命名文件' : '重命名文件夹', value: cur, okText: '改名' });
    if (name === null || !name.trim() || name.trim() === cur) return;
    const out = await act(() => api('libRename', rel, name.trim()));
    // 文件夹改了名：展开记录跟着换成新路径
    if (out && !it) {
      for (const r of [...st.open]) {
        if (r === rel || r.startsWith(rel + '/')) {
          st.open.delete(r);
          st.open.add(out + r.slice(rel.length));
        }
      }
      saveOpen();
      refresh();
    }
  }

  async function remove(rel) {
    const it = itemOf(rel);
    const extra = !it ? '\n文件夹里的所有文件会一起移走。' : it.noteRel ? '\n它的心得会一起移走，高亮和批注也会删掉。' : it.annots ? '\n它的高亮和批注会一起删掉。' : '';
    const ok = await MochiGit.confirmDialog({
      title: '删除',
      message: `把「${it ? it.title : rel.split('/').pop()}」移到${MochiGit.isMac ? '废纸篓' : '回收站'}？${extra}\n需要的话可以从${MochiGit.isMac ? '废纸篓' : '回收站'}还原。`,
      okText: `移到${MochiGit.isMac ? '废纸篓' : '回收站'}`,
      danger: true,
    });
    if (ok) act(() => api('libRemove', [rel]), `已移到${MochiGit.isMac ? '废纸篓' : '回收站'}`);
  }

  // 移动到…：列出所有文件夹，点一个
  async function moveTo(rel) {
    let folders;
    try {
      folders = await api('libFolders');
    } catch (err) {
      return MochiGit.toast(MochiGit.errorText(err), true);
    }
    const from = parentOf(rel);
    const mask = document.createElement('div');
    mask.className = 'modal-mask';
    mask.innerHTML = `<div class="modal lib-move" role="dialog" aria-label="移动到">
      <div class="modal-title">移动到…</div>
      <div class="lib-move-list">${folders
        .map((f) => {
          const bad = f.rel === from || f.rel === rel || f.rel.startsWith(rel + '/');
          return `<button class="lib-move-item" data-to="${esc(f.rel)}" ${bad ? 'disabled' : ''} style="padding-left:${12 + f.depth * 16}px">${icons.folder}<span>${esc(f.name)}</span></button>`;
        })
        .join('')}</div>
      <div class="modal-foot"><button class="btn" data-x="1">取消</button></div></div>`;
    const close = () => {
      mask.remove();
      document.removeEventListener('keydown', onEsc, true);
    };
    const onEsc = (e) => {
      if (e.key === 'Escape') {
        e.stopImmediatePropagation();
        close();
      }
    };
    mask.addEventListener('click', (e) => {
      if (e.target === mask || e.target.closest('[data-x]')) return close();
      const b = e.target.closest('[data-to]');
      if (!b || b.disabled) return;
      close();
      act(() => api('libMove', [rel], b.dataset.to), '已移动');
    });
    document.addEventListener('keydown', onEsc, true);
    document.body.appendChild(mask);
  }

  // 标签和备注（一两句话的备忘；长的读后感写进心得）
  function editMeta(rel) {
    const it = itemOf(rel);
    if (!it) return;
    const mask = document.createElement('div');
    mask.className = 'modal-mask';
    mask.innerHTML = `<div class="modal lib-meta" role="dialog" aria-label="标签和备注">
      <div class="modal-title">标签和备注</div>
      <div class="form lib-meta-form">
        <label>标题<input class="input" data-f="title" maxlength="300" value="${esc(it.title)}"></label>
        <label>来源网址<input class="input" data-f="url" maxlength="2000" value="${esc(it.url)}" placeholder="（可选）https://…" spellcheck="false"></label>
        <label>标签<input class="input" data-f="tags" value="${esc(it.tags.join('，'))}" placeholder="用逗号或空格分开，例如：量子 讲义"></label>
        <label>备注<textarea class="input" data-f="note" rows="4" placeholder="为什么收藏它、读到哪了…（长的读后感用右键「写心得」）">${esc(it.note)}</textarea></label>
      </div>
      <div class="modal-foot"><button class="btn" data-x="1">取消</button><button class="btn primary" data-save="1">保存</button></div></div>`;
    const close = () => {
      mask.remove();
      document.removeEventListener('keydown', onEsc, true);
    };
    const onEsc = (e) => {
      if (e.key === 'Escape') {
        e.stopImmediatePropagation();
        close();
      }
    };
    const save = () => {
      const v = (f) => mask.querySelector(`[data-f="${f}"]`).value;
      close();
      act(() => api('libMeta', rel, { title: v('title'), url: v('url'), tags: v('tags'), note: v('note') }), '已保存');
    };
    mask.addEventListener('click', (e) => {
      if (e.target === mask || e.target.closest('[data-x]')) return close();
      if (e.target.closest('[data-save]')) save();
    });
    mask.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey || e.target.tagName === 'INPUT')) {
        e.preventDefault();
        save();
      }
    });
    document.addEventListener('keydown', onEsc, true);
    document.body.appendChild(mask);
    mask.querySelector('[data-f="tags"]').focus();
  }

  function moreMenu(btn) {
    const r = btn.getBoundingClientRect();
    MochiGit.contextMenu(r.left - 150, r.bottom + 4, [
      { label: `在${MochiGit.fileManager}中打开`, action: () => api('libOpenRoot').catch(() => {}) },
      { label: '安装浏览器插件…', action: installExtension },
      { label: '收藏位置和插件配对码…', action: () => MochiGit.openSettings && MochiGit.openSettings('library') },
    ]);
  }

  // 安装浏览器插件的向导：一步步来，插件带对配对码连上后顶上变成「✓ 插件已连上」
  async function installExtension() {
    let folder = '';
    let token = '';
    let browsers = { chrome: false, edge: false };
    try {
      [folder, token, browsers] = await Promise.all([api('libInstallExtension', false), api('libToken'), api('libBrowsers').catch(() => browsers)]);
    } catch (err) {
      return MochiGit.toast(MochiGit.errorText(err), true);
    }
    const mask = document.createElement('div');
    mask.className = 'modal-mask';
    mask.innerHTML = `<div class="modal lib-guide" role="dialog" aria-label="安装浏览器插件">
      <div class="modal-title">安装浏览器插件 <span class="lib-guide-state" id="lg-state">等待插件连接…</span></div>
      <div class="lib-guide-body">
        <p class="lib-guide-lead">装好后，在任何网页上点浏览器工具栏的 MochiGit 图标，就能把整页（或当前的 PDF）存进本地收藏。支持 Chrome 和 Edge。</p>
        ${
          browsers.edgeStore && browsers.edge
            ? `<div class="lib-guide-store">
          <div class="lib-guide-store-text"><b>用 Edge：从商店一键安装</b>
            <div class="lib-guide-fine">商店页点「获取」；装好后在欢迎页点「连接 MochiGit」，MochiGit 弹框时点「允许」。</div></div>
          <button class="btn primary small" data-edge-store="1">在 Edge 商店打开</button></div>
        <div class="lib-guide-or">用 Chrome，或者不想用商店：按下面的步骤手动安装</div>`
            : ''
        }
        <ol class="lib-guide-steps">
          <li><b>打开浏览器的扩展页</b>
            <div class="lib-guide-row">
              <button class="btn small" data-browser="chrome" ${browsers.chrome ? '' : 'disabled title="没找到 Chrome"'}>在 Chrome 中打开</button>
              <button class="btn small" data-browser="edge" ${browsers.edge ? '' : 'disabled title="没找到 Edge"'}>在 Edge 中打开</button>
            </div>
            <div class="lib-guide-fine">也可以在地址栏输入 <code>chrome://extensions</code>（Edge 是 <code>edge://extensions</code>）。</div></li>
          <li><b>打开「开发者模式」</b><div class="lib-guide-fine">Chrome 在页面右上角；Edge 在左边栏最下面。</div></li>
          <li><b>点「加载已解压的扩展程序」，选这个文件夹</b>
            <div class="lib-guide-path"><code>${esc(folder)}</code></div>
            <div class="lib-guide-row">
              <button class="btn small" data-copy-path="1">复制路径</button>
              <button class="btn small" data-open-folder="1">打开文件夹</button>
            </div>
            <div class="lib-guide-fine">在弹出的选择窗口最上面的地址栏粘贴这个路径，再点「选择文件夹」最快。</div></li>
          <li><b>把插件固定到工具栏</b>
            <div class="lib-guide-fine">装好后浏览器会自动打开插件的欢迎页，跟着做：Chrome 点地址栏右边的拼图图标，在「MochiGit 收藏助手」右边点图钉；Edge 点「扩展」图标，再点它右边的眼睛「在工具栏中显示」。</div></li>
          <li><b>和 MochiGit 连接</b>
            <div class="lib-guide-fine">在欢迎页点「连接 MochiGit」，MochiGit 会弹出确认框，点「允许」就好。连不上的话，复制下面的配对码，粘贴到欢迎页的「手动填配对码」里。</div>
            <div class="lib-guide-row"><code class="lib-guide-token">${esc(token)}</code><button class="btn small" data-copy-token="1">复制配对码</button></div></li>
        </ol>
      </div>
      <div class="modal-foot"><button class="btn primary" data-x="1">好的</button></div></div>`;
    let timer = null;
    const close = () => {
      clearInterval(timer);
      offPaired();
      mask.remove();
      document.removeEventListener('keydown', onEsc, true);
    };
    const onEsc = (e) => {
      if (e.key === 'Escape') {
        e.stopImmediatePropagation();
        close();
      }
    };
    const markConnected = () => {
      const st = mask.querySelector('#lg-state');
      st.textContent = '✓ 插件已连上';
      st.classList.add('ok');
      clearInterval(timer);
      setExtensionSeen(true);
    };
    const since = Date.now() - 1000;
    const check = () =>
      api('libInfo')
        .then((info) => {
          if (info.extensionSeenAt && Date.parse(info.extensionSeenAt) >= since) markConnected();
        })
        .catch(() => {});
    timer = setInterval(check, 2000);
    const offPaired = window.mochigit.onExtensionPaired ? window.mochigit.onExtensionPaired(markConnected) : () => {};
    mask.addEventListener('click', (e) => {
      if (e.target === mask || e.target.closest('[data-x]')) return close();
      const b = e.target.closest('button');
      if (!b) return;
      if (b.dataset.edgeStore) api('libOpenEdgeStore').catch((err) => MochiGit.toast(MochiGit.errorText(err), true));
      else if (b.dataset.browser) api('libOpenExtensionsPage', b.dataset.browser).catch((err) => MochiGit.toast(MochiGit.errorText(err), true));
      else if (b.dataset.copyPath) api('copyText', folder).then(() => MochiGit.toast('路径已复制'));
      else if (b.dataset.openFolder) api('libInstallExtension', true).catch(() => {});
      else if (b.dataset.copyToken) api('copyText', token).then(() => MochiGit.toast('配对码已复制'));
    });
    document.addEventListener('keydown', onEsc, true);
    document.body.appendChild(mask);
  }

  // 插件有没有连上过：没连上过时收藏页顶上提示一下（可以关掉）
  let extensionSeen = true;
  const TIP_KEY = 'mochigit.lib.extTipClosed';
  function setExtensionSeen(v) {
    extensionSeen = v;
    if (st.shown) render();
  }
  function tipHtml() {
    if (extensionSeen || localStorage.getItem(TIP_KEY) === '1') return '';
    return `<div class="lib-tip">${icons.bookmark}<span>装上浏览器插件，在网页上一键收藏</span><button class="btn small" data-act="extension">安装引导</button><button class="icon-btn" data-act="close-tip" title="不再提示">${icons.close}</button></div>`;
  }

  // ---------- 事件 ----------
  function rowOf(el) {
    return el.closest && el.closest('.lib-row');
  }

  function onClick(e) {
    const actBtn = e.target.closest('[data-act]');
    if (actBtn) {
      const a = actBtn.dataset.act;
      if (a === 'mkdir') mkdir();
      else if (a === 'import') {
        const dest = curFolder();
        if (dest) st.open.add(dest);
        act(() => api('libImportDialog', dest));
      }
      else if (a === 'more') moreMenu(actBtn);
      else if (a === 'extension') installExtension();
      else if (a === 'close-tip') {
        localStorage.setItem(TIP_KEY, '1');
        render();
      }
      return;
    }
    const noteChip = e.target.closest('[data-note]');
    if (noteChip) return writeNote(noteChip.dataset.note);
    const row = rowOf(e.target);
    if (!row) return;
    st.selected = row.dataset.rel;
    st.root.querySelectorAll('.lib-row.selected').forEach((r) => r.classList.remove('selected'));
    row.classList.add('selected');
    if (row.dataset.folder) toggle(row.dataset.rel); // 点文件夹 = 在原地展开 / 收起
  }

  function onDblClick(e) {
    const row = rowOf(e.target);
    if (row && !row.dataset.folder) open(row.dataset.rel);
  }

  function onContextMenu(e) {
    const row = rowOf(e.target);
    if (!row) return;
    e.preventDefault();
    const rel = row.dataset.rel;
    const folder = !!row.dataset.folder;
    const it = folder ? null : itemOf(rel);
    const r = row.getBoundingClientRect();
    const x = e.clientX || r.left + 24;
    const y = e.clientY || r.bottom;
    const items = folder
      ? [
          { label: st.open.has(rel) ? '收起' : '展开', action: () => toggle(rel) },
          { label: `在${MochiGit.fileManager}中显示`, action: () => api('libReveal', rel).catch(() => {}) },
          'sep',
          { label: '重命名…', action: () => rename(rel) },
          { label: '移动到…', action: () => moveTo(rel) },
          'sep',
          { label: `删除（移到${MochiGit.isMac ? '废纸篓' : '回收站'}）`, danger: true, action: () => remove(rel) },
        ]
      : [
          { label: it && (it.isNote || ['web', 'pdf', 'image', 'text'].includes(it.kind)) ? '在阅读窗口打开' : '打开', action: () => open(rel) },
          ...(it && !it.isNote ? [{ label: it.noteRel ? '打开心得' : '写心得…', action: () => writeNote(rel) }] : []),
          ...(it && /^https?:/i.test(it.url) ? [{ label: '打开原网页', action: () => api('libOpenUrl', it.url).catch((err) => MochiGit.toast(MochiGit.errorText(err), true)) }] : []),
          'sep',
          { label: '用系统程序打开', action: () => api('libOpenSystem', rel).catch((err) => MochiGit.toast(MochiGit.errorText(err), true)) },
          { label: `在${MochiGit.fileManager}中显示`, action: () => api('libReveal', rel).catch(() => {}) },
          'sep',
          { label: '标签和备注…', action: () => editMeta(rel) },
          { label: '重命名…', action: () => rename(rel) },
          { label: '移动到…', action: () => moveTo(rel) },
          'sep',
          { label: `删除（移到${MochiGit.isMac ? '废纸篓' : '回收站'}）`, danger: true, action: () => remove(rel) },
        ];
    MochiGit.contextMenu(x, y, items);
  }

  function onKey(e) {
    const row = rowOf(e.target);
    if (!row) return;
    const rel = row.dataset.rel;
    const focusRow = (r) => {
      const el = r !== undefined && st.root.querySelector(`.lib-row[data-rel="${CSS.escape(r)}"]`);
      if (el) el.focus();
    };
    if (row.dataset.folder && (e.key === 'ArrowRight' || e.key === 'ArrowLeft')) {
      // 右：没展开就展开，展开了就到第一个子项；左：展开着就收起，收起了就回到上一级文件夹
      e.preventDefault();
      const isOpen = st.open.has(rel);
      if (e.key === 'ArrowRight' && !isOpen) toggle(rel, true).then(() => focusRow(rel));
      else if (e.key === 'ArrowRight') {
        const next = row.nextElementSibling;
        if (next && next.classList.contains('lib-row')) next.focus();
      } else if (isOpen) toggle(rel, false).then(() => focusRow(rel));
      else if (parentOf(rel)) focusRow(parentOf(rel));
      return;
    }
    if (!row.dataset.folder && e.key === 'ArrowLeft' && parentOf(rel)) {
      e.preventDefault();
      return focusRow(parentOf(rel));
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      if (row.dataset.folder) toggle(rel).then(() => focusRow(rel));
      else open(rel);
    } else if (e.key === 'F2') {
      e.preventDefault();
      rename(row.dataset.rel);
    } else if (e.key === 'Delete') {
      e.preventDefault();
      remove(row.dataset.rel);
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const rows = [...st.root.querySelectorAll('.lib-row')];
      const i = rows.indexOf(row) + (e.key === 'ArrowDown' ? 1 : -1);
      if (rows[i]) rows[i].focus();
    }
  }

  // 拖动：列表里的条目拖到文件夹 / 路径上 = 移动；电脑上的文件拖进来 = 收藏到当前（或松开处的）文件夹
  function onDragStart(e) {
    const row = rowOf(e.target);
    if (!row) return;
    e.dataTransfer.setData(DRAG_TYPE, row.dataset.rel);
    e.dataTransfer.effectAllowed = 'move';
  }
  function dropTarget(e) {
    const t = e.target.closest && e.target.closest('[data-drop]');
    return t ? t.dataset.drop : null;
  }
  function onDragOver(e) {
    const types = [...e.dataTransfer.types];
    const internal = types.includes(DRAG_TYPE);
    const files = types.includes('Files');
    if (!internal && !files) return;
    if (st.query && files) return; // 搜索结果里不知道放哪个文件夹
    e.preventDefault();
    e.dataTransfer.dropEffect = internal ? 'move' : 'copy';
    st.root.querySelectorAll('.drop-on').forEach((x) => x.classList.remove('drop-on'));
    const t = e.target.closest && e.target.closest('[data-drop]');
    if (t) t.classList.add('drop-on');
    st.root.classList.toggle('dragging-files', files && !internal);
  }
  function onDragLeave(e) {
    if (e.relatedTarget && st.root.contains(e.relatedTarget)) return;
    st.root.classList.remove('dragging-files');
    st.root.querySelectorAll('.drop-on').forEach((x) => x.classList.remove('drop-on'));
  }
  function onDrop(e) {
    const internalRel = e.dataTransfer.getData(DRAG_TYPE);
    const target = dropTarget(e);
    st.root.classList.remove('dragging-files');
    st.root.querySelectorAll('.drop-on').forEach((x) => x.classList.remove('drop-on'));
    if (internalRel) {
      e.preventDefault();
      if (target === null || target === internalRel || target === parentOf(internalRel)) return;
      act(() => api('libMove', [internalRel], target), '已移动');
      return;
    }
    const files = [...(e.dataTransfer.files || [])];
    if (!files.length) return;
    e.preventDefault();
    const paths = files.map((f) => (window.mochigit.pathForFile ? window.mochigit.pathForFile(f) : '')).filter(Boolean);
    if (!paths.length) return MochiGit.toast('读不到拖进来的文件路径', true);
    const dest = target !== null ? target : '';
    if (dest) st.open.add(dest);
    act(() => api('libImport', paths, dest), `已收藏 ${paths.length} 个`);
  }

  MochiGit.libraryView = { mount, show, hide, search, refresh, installExtension };
})();
