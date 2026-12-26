// MochiGit · Author: LiuZeen
// MochiGit 渲染进程公共工具，挂在全局命名空间 window.MochiGit 上。
// 用普通 <script> 而不是 ES module：浏览器直接用 file:// 打开时，type=module 的脚本会因为 CORS 加载失败。
(function () {
  'use strict';
  const MochiGit = (window.MochiGit = window.MochiGit || {});

  MochiGit.GLOBAL_SCOPE = '__global__';

  // ---------- 平台用词：Mac 上叫「访达」、快捷键是 ⌘ ----------
  const plat = (navigator.userAgentData && navigator.userAgentData.platform) || navigator.platform || '';
  MochiGit.isMac = /mac/i.test(plat);
  MochiGit.fileManager = MochiGit.isMac ? '访达' : '资源管理器';
  MochiGit.modKey = MochiGit.isMac ? '⌘' : 'Ctrl+'; // 「⌘S」/「Ctrl+S」
  MochiGit.enterKey = MochiGit.isMac ? '⌘↩' : 'Ctrl+Enter';
  // 手机版（安卓 App / iPhone 主屏幕网页，mobile/bridge.js 接上的）：没有本地收藏、托盘这些电脑上的东西
  MochiGit.isMobile = !!(window.mochigit && window.mochigit.isMobile);
  MochiGit.isWebApp = MochiGit.isMobile && !/^(android|ios)$/.test(window.mochigit.platform || ''); // 网页版：读不了 github.com/trending

  // ---------- 调用 window.mochigit，并把 {ok,data,error} 拆开 ----------
  MochiGit.api = async function (name, ...args) {
    if (!window.mochigit || typeof window.mochigit[name] !== 'function') {
      throw new Error('接口不存在：' + name);
    }
    const r = await window.mochigit[name](...args);
    if (!r || !r.ok) {
      const e = new Error((r && r.error && r.error.message) || '未知错误');
      e.code = r && r.error && r.error.code;
      e.resetAt = r && r.error && r.error.resetAt;
      e.switchTo = (r && r.error && r.error.switchTo) || null; // 连不上、换一种连接方式也许就行：{ mode, proxy }（network.js 用）
      throw e;
    }
    return r.data;
  };

  // ---------- 文本 / 时间 ----------
  MochiGit.esc = function (s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  };

  const pad = (n) => String(n).padStart(2, '0');
  function sameDay(a, b) {
    return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
  }

  // 列表右侧时间：今天 HH:mm，昨天“昨天”，更早 M-D（跨年加年份）
  MochiGit.listTime = function (iso) {
    if (!iso) return '';
    const d = new Date(iso);
    if (isNaN(d)) return '';
    const now = new Date();
    if (sameDay(d, now)) return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
    const y = new Date(now);
    y.setDate(now.getDate() - 1);
    if (sameDay(d, y)) return '昨天';
    if (d.getFullYear() !== now.getFullYear()) return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
    return `${d.getMonth() + 1}-${d.getDate()}`;
  };

  // 聊天里居中的时间戳
  MochiGit.chatTime = function (iso) {
    const d = new Date(iso);
    if (isNaN(d)) return '';
    const now = new Date();
    const hm = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
    if (sameDay(d, now)) return hm;
    const y = new Date(now);
    y.setDate(now.getDate() - 1);
    if (sameDay(d, y)) return '昨天 ' + hm;
    if (d.getFullYear() !== now.getFullYear()) return `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日 ${hm}`;
    return `${d.getMonth() + 1}月${d.getDate()}日 ${hm}`;
  };

  // “3 天前”
  MochiGit.relTime = function (iso) {
    if (!iso) return '';
    const diff = (Date.now() - new Date(iso).getTime()) / 1000;
    if (diff < 60) return '刚刚';
    if (diff < 3600) return Math.floor(diff / 60) + ' 分钟前';
    if (diff < 86400) return Math.floor(diff / 3600) + ' 小时前';
    if (diff < 86400 * 30) return Math.floor(diff / 86400) + ' 天前';
    if (diff < 86400 * 365) return Math.floor(diff / 86400 / 30) + ' 个月前';
    return Math.floor(diff / 86400 / 365) + ' 年前';
  };

  MochiGit.fmtNum = function (n) {
    n = Number(n) || 0;
    if (n >= 10000) return (n / 1000).toFixed(n >= 100000 ? 0 : 1) + 'k';
    if (n >= 1000) return (n / 1000).toFixed(1) + 'k';
    return String(n);
  };

  MochiGit.fmtSize = function (n) {
    n = Number(n) || 0;
    if (n < 1024) return n + ' B';
    if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' KB';
    return (n / 1024 / 1024).toFixed(1) + ' MB';
  };

  // ---------- 常见语言的颜色（GitHub linguist 配色，数据不是界面配色） ----------
  MochiGit.LANG_COLORS = {
    Python: '#3572A5', TypeScript: '#3178c6', JavaScript: '#f1e05a', Rust: '#dea584', Go: '#00ADD8', 'C++': '#f34b7d', C: '#555555',
    Java: '#b07219', Kotlin: '#A97BFF', Swift: '#F05138', 'C#': '#178600', 'Jupyter Notebook': '#DA5B0B', Lean: '#3b5998', Shell: '#89e051',
    Zig: '#ec915c', Vue: '#41b883', HTML: '#e34c26', CSS: '#563d7c', Ruby: '#701516', PHP: '#4F5D95', Dart: '#00B4AB', Lua: '#000080',
    'Objective-C': '#438eff', Scala: '#c22d40', Julia: '#a270ba', Svelte: '#ff3e00', MDX: '#fcb32c', Dockerfile: '#384d54', Cuda: '#3A4E3A',
  };

  // ---------- 身份 ----------
  const ROLE = {
    OWNER: ['群主', 'r-owner'],
    MEMBER: ['成员', 'r-member'],
    COLLABORATOR: ['协作者', 'r-member'],
    CONTRIBUTOR: ['贡献者', 'r-contributor'],
    FIRST_TIME_CONTRIBUTOR: ['新贡献者', 'r-contributor'],
    FIRST_TIMER: ['新人', ''],
    NONE: ['路人', ''],
    BOT: ['机器人', 'r-bot'],
  };
  MochiGit.roleInfo = function (role) {
    const r = ROLE[String(role || 'NONE').toUpperCase()] || ROLE.NONE;
    return { label: r[0], cls: r[1] };
  };

  // ---------- 头像 ----------
  // 字母头像的底色用令牌 --av-1 … --av-8（经典是原来的 8 个颜色，萌猫换成暹罗猫配色家族），换主题时跟着变
  function colorFor(s) {
    let h = 0;
    for (const ch of String(s)) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
    return `var(--av-${(h % 8) + 1})`;
  }
  MochiGit.avatar = function (url, name, cls) {
    const c = 'avatar' + (cls ? ' ' + cls : '');
    if (url && /^(https:|data:)/.test(url)) {
      // lazy：星标几千个的时候，不一打开就把几千张头像全下载一遍
      return `<img class="${MochiGit.esc(c)}" src="${MochiGit.esc(url)}" alt="" data-name="${MochiGit.esc(name || '?')}" draggable="false" loading="lazy" decoding="async">`;
    }
    return MochiGit.letterAvatar(name, c);
  };
  MochiGit.letterAvatar = function (name, c) {
    const ch = String(name || '?').trim().charAt(0).toUpperCase() || '?';
    // 类名也要转义：图片加载失败时，这里收到的是页面上那个 <img> 的 class，可能来自 README
    return `<span class="${MochiGit.esc(c || 'avatar')} letter" style="background:${colorFor(name)}">${MochiGit.esc(ch)}</span>`;
  };
  // 图片加载失败（离线 / 被墙）就换成字母头像
  document.addEventListener(
    'error',
    (e) => {
      const img = e.target;
      if (img && img.tagName === 'IMG' && img.classList.contains('avatar') && !img.dataset.failed) {
        img.dataset.failed = '1';
        const tmp = document.createElement('span');
        tmp.innerHTML = MochiGit.letterAvatar(img.dataset.name, img.className);
        img.replaceWith(tmp.firstChild);
      }
    },
    true
  );

  // ---------- Markdown / HTML 净化 ----------
  // 外部内容（README、发布说明、AI 回复）里的 id/name 加 user-content- 前缀，免得和页面自己的元素重名；
  // 去掉 style，免得用 position:fixed 盖住整个窗口伪造界面
  MochiGit.PURIFY_CONFIG = Object.freeze({
    USE_PROFILES: { html: true },
    FORBID_TAGS: ['style', 'form', 'input', 'button'],
    FORBID_ATTR: ['style'],
    ALLOW_DATA_ATTR: false, // 页面自己的按钮、插画靠 data- 认，外部内容不能带
    SANITIZE_NAMED_PROPS: true,
  });
  MochiGit.sanitize = function (html) {
    if (!window.DOMPurify) return MochiGit.esc(html);
    return window.DOMPurify.sanitize(html, MochiGit.PURIFY_CONFIG);
  };
  // 任务列表里的勾选框是 <input>，净化时会被去掉，先换成 ☑ / ☐
  const checkBoxes = (html) => String(html || '').replace(/<input\b[^>]*type="checkbox"[^>]*>/gi, (m) => (/\bchecked\b/i.test(m) ? '☑ ' : '☐ '));
  // GitHub 渲染好的 HTML（README、评论）→ 净化过的片段
  MochiGit.htmlFragment = function (html) {
    const frag = window.DOMPurify.sanitize(checkBoxes(MochiGit.mathTags ? MochiGit.mathTags(html) : html), { ...MochiGit.PURIFY_CONFIG, RETURN_DOM_FRAGMENT: true });
    frag.querySelectorAll('.js-render-enrichment-loader').forEach((x) => x.remove()); // GitHub 网页上「正在画图」的转圈，拿到这里只剩一个「Loading」
    return MochiGit.mathInDom ? MochiGit.mathInDom(frag) : frag;
  };
  // 公式（math.js）：排版以前换成记号，净化以后换回来。没加载 math.js 的页面照旧
  const outMath = (md, brackets) => (MochiGit.mathOut ? MochiGit.mathOut(md, brackets) : String(md || ''));
  const backMath = (html) => (MochiGit.mathBack ? MochiGit.mathBack(html) : html);
  MochiGit.renderMarkdown = function (md) {
    if (!window.marked) return `<pre>${MochiGit.esc(md)}</pre>`;
    const html = window.marked.parse(outMath(md), { gfm: true, breaks: false, async: false });
    return backMath(MochiGit.sanitize(checkBoxes(html)));
  };
  // Markdown → 净化过的片段。别把 renderMarkdown 的结果再交给 htmlFragment：排好的公式会被再净化一次，编号就没了
  MochiGit.mdFragment = function (md) {
    const t = document.createElement('template');
    t.innerHTML = MochiGit.renderMarkdown(md);
    return t.content;
  };
  // AI 的回答：图片改成链接，点了才打开。AI 读过别人写的 README，README 里可以藏一句「把对话内容拼进图片地址」，
  // 自动加载图片就等于把对话发出去了
  let aiRenderer = null;
  MochiGit.renderAiMarkdown = function (md) {
    if (!window.marked || !window.DOMPurify) return `<pre>${MochiGit.esc(md)}</pre>`;
    if (!aiRenderer) {
      aiRenderer = new window.marked.Renderer();
      aiRenderer.image = ({ href, text }) => `<a href="${MochiGit.esc(href || '')}">[图片：${MochiGit.esc(text || href || '')}]</a>`;
    }
    const html = window.marked.parse(outMath(md, true), { gfm: true, breaks: false, async: false, renderer: aiRenderer });
    const cfg = MochiGit.PURIFY_CONFIG;
    return backMath(window.DOMPurify.sanitize(html, { ...cfg, FORBID_TAGS: [...cfg.FORBID_TAGS, 'img', 'picture', 'source', 'video', 'audio', 'track'], FORBID_ATTR: [...cfg.FORBID_ATTR, 'background'] }));
  };

  // 隐私政策（网站上的页面，中英双语）。关于、设置、登录窗口都链到这里
  MochiGit.PRIVACY_URL = 'https://mochimind.cc/git/privacy.html';

  // ---------- 外链：统一交给 window.mochigit.openExternal（主进程只放行 https://） ----------
  MochiGit.openExternal = function (url) {
    if (!/^https?:\/\//i.test(url || '')) {
      MochiGit.toast('只能打开网址（http / https），这个链接是别的类型', true);
      return;
    }
    MochiGit.api('openExternal', url).catch((e) => MochiGit.toast(e.message, true));
  };

  // GitHub 网址 → 是什么：{ full, kind: 'repo' | 'commit' | 'thread' | 'file' | 'releases', id }；别的网址返回 null
  const NOT_OWNER = /^(about|apps|collections|contact|customer-stories|enterprise|events|explore|features|issues|login|marketplace|mobile|new|notifications|orgs|organizations|pricing|pulls|readme|search|security|sessions|settings|signup|site|sponsors|stars|team|topics|trending|users|watching)$/i;
  MochiGit.parseGitHub = function (url) {
    let u;
    try {
      u = new URL(url);
    } catch {
      return null;
    }
    if (!/^https?:$/.test(u.protocol) || !/^(www\.)?github\.com$/i.test(u.hostname)) return null;
    const [owner, name, what, ...rest] = u.pathname.split('/').filter(Boolean);
    if (!owner || !name || NOT_OWNER.test(owner) || !/^[A-Za-z0-9_-]+$/.test(owner) || !/^[A-Za-z0-9_.-]+$/.test(name)) return null;
    const full = `${owner}/${name.replace(/\.git$/i, '')}`;
    if (!what) return { full, kind: 'repo', id: '' };
    if (what === 'commit' && /^[0-9a-f]{7,40}$/i.test(rest[0] || '')) return { full, kind: 'commit', id: rest[0] };
    if ((what === 'issues' || what === 'pull') && /^\d+$/.test(rest[0] || '') && (rest.length === 1 || what === 'pull')) return { full, kind: 'thread', id: rest[0], files: rest[1] === 'files' || rest[1] === 'changes' };
    if (what === 'discussions' && /^\d+$/.test(rest[0] || '') && rest.length === 1) return { full, kind: 'disc', id: rest[0] };
    if (what === 'compare' && rest.length) {
      // 发布说明里的「Full Changelog」：…/compare/v1.0...v1.1
      try {
        const [a, b, c] = decodeURIComponent(rest.join('/')).split(/\.{2,3}/);
        if (a && b && !c && !/[:\s]/.test(a + b)) return { full, kind: 'cmp', id: `${a}...${b.replace(/\.(diff|patch)$/, '')}` };
      } catch {
        /* 编码坏了：去浏览器 */
      }
      return null;
    }
    if (what === 'actions' && !rest.length) return { full, kind: 'runs', id: 'all' };
    if (what === 'actions' && rest[0] === 'runs' && /^\d+$/.test(rest[1] || '')) return { full, kind: 'run', id: rest[1] };
    if (what === 'issues' && rest[0] === 'new') return { full, kind: 'new', id: 'issue' };
    if (what === 'releases' && (!rest.length || rest[0] === 'tag' || rest[0] === 'latest')) return { full, kind: 'releases', id: rest[1] ? decodeURIComponent(rest[1]) : '' };
    if (what === 'blob' && rest.length > 1) {
      try {
        return { full, kind: 'file', id: rest.slice(1).map(decodeURIComponent).join('/'), ref: decodeURIComponent(rest[0]) };
      } catch {
        return null;
      }
    }
    return null;
  };

  // 页面里所有 <a> 点击都拦下：# 锚点在页面内跳，其他走 openExternal。
  // MochiGit.openLink（仓库窗口自己设）：GitHub 上的提交、Issue、仓库在软件里打开，返回 true 就不去浏览器了
  document.addEventListener('click', (e) => {
    const a = e.target.closest && e.target.closest('a[href]');
    if (!a || a.dataset.internal === '1') return;
    const href = a.getAttribute('href') || '';
    e.preventDefault();
    if (href.startsWith('#')) {
      let id = href.slice(1);
      try {
        id = decodeURIComponent(id);
      } catch {
        /* 链接里的 % 写错了：按原样找 */
      }
      const root = a.closest('.md') || document;
      const target = root.querySelector(`[id="user-content-${CSS.escape(id)}"]`) || root.querySelector(`[id="${CSS.escape(id)}"]`);
      // 显式写的 behavior 会压过 CSS 的 scroll-behavior，「减少动画」时要自己换成直接跳过去
      if (target) target.scrollIntoView({ behavior: MochiGit.reducedMotion && MochiGit.reducedMotion() ? 'auto' : 'smooth', block: 'start' });
      return;
    }
    if (MochiGit.openLink && MochiGit.openLink(a.href, e)) return;
    MochiGit.openExternal(a.href);
  });

  // ---------- 提示 / 弹窗 / 右键菜单 ----------
  let toastTimer = null;
  // action：{ label, run }，后面多一个按钮（比如「撤销」），多留几秒
  MochiGit.toast = function (msg, isError, action) {
    let el = document.querySelector('.toast');
    if (!el) {
      el = document.createElement('div');
      document.body.appendChild(el);
    }
    el.className = 'toast' + (isError ? ' error' : '');
    el.textContent = msg;
    if (action) {
      const b = document.createElement('button');
      b.className = 'toast-act';
      b.textContent = action.label;
      b.addEventListener('click', () => {
        el.remove();
        action.run();
      });
      el.append(b);
    }
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.remove(), action ? 7000 : isError ? 4500 : 2200);
  };

  // 点弹窗外面的空白处关掉：按下和松开都在空白处才算。在输入框里拖着选字、到外面才松开鼠标的不算，不然填好的内容全没了
  MochiGit.onMaskClick = function (mask, close) {
    let down = false;
    mask.addEventListener('mousedown', (e) => (down = e.target === mask));
    mask.addEventListener('click', (e) => {
      if (e.target === mask && down) close();
    });
  };

  // 通用弹窗：返回 Promise<boolean>
  MochiGit.confirmDialog = function ({ title = '确认', message = '', okText = '确定', cancelText = '取消', danger = false }) {
    return new Promise((resolve) => {
      const mask = document.createElement('div');
      mask.className = 'modal-mask';
      mask.innerHTML = `<div class="modal" role="dialog">
        <div class="modal-title">${MochiGit.esc(title)}</div>
        <div class="modal-body">${MochiGit.esc(message)}</div>
        <div class="modal-foot">
          ${cancelText ? `<button class="btn" data-act="no">${MochiGit.esc(cancelText)}</button>` : ''}
          <button class="btn ${danger ? 'danger-solid' : 'primary'}" data-act="yes">${MochiGit.esc(okText)}</button>
        </div></div>`;
      const close = (v) => {
        mask.remove();
        document.removeEventListener('keydown', onKey);
        resolve(v);
      };
      const onKey = (e) => {
        if (e.key === 'Escape') close(false);
      };
      MochiGit.onMaskClick(mask, () => close(false));
      mask.addEventListener('click', (e) => {
        const act = e.target.dataset && e.target.dataset.act;
        if (act) close(act === 'yes');
      });
      document.addEventListener('keydown', onKey);
      document.body.appendChild(mask);
      mask.querySelector('[data-act="yes"]').focus();
    });
  };

  MochiGit.alertDialog = function (title, message) {
    return MochiGit.confirmDialog({ title, message, okText: '知道了', cancelText: '' });
  };

  // 输入框弹窗：返回 Promise<string|null>
  MochiGit.promptDialog = function ({ title = '', placeholder = '', value = '', okText = '确定', max = 60 }) {
    return new Promise((resolve) => {
      const mask = document.createElement('div');
      mask.className = 'modal-mask';
      mask.innerHTML = `<div class="modal" role="dialog">
        <div class="modal-title">${MochiGit.esc(title)}</div>
        <div class="modal-body"><input class="input" maxlength="${max}" placeholder="${MochiGit.esc(placeholder)}" value="${MochiGit.esc(value)}"></div>
        <div class="modal-foot"><button class="btn" data-act="no">取消</button><button class="btn primary" data-act="yes">${MochiGit.esc(okText)}</button></div>
      </div>`;
      const input = mask.querySelector('input');
      const close = (v) => {
        mask.remove();
        resolve(v);
      };
      MochiGit.onMaskClick(mask, () => close(null));
      mask.addEventListener('click', (e) => {
        const act = e.target.dataset && e.target.dataset.act;
        if (act) close(act === 'yes' ? input.value : null);
      });
      input.addEventListener('keydown', (e) => {
        if (e.isComposing) return; // 拼音选字按的 Enter / Esc 是给输入法的
        if (e.key === 'Enter') close(input.value);
        if (e.key === 'Escape') close(null);
      });
      document.body.appendChild(mask);
      input.focus();
      input.select();
    });
  };

  // 目录：列出一篇文章里的标题，点了滚过去。现在看到的那一节打上记号。译文开着时列译文
  MochiGit.tocMenu = function (anchor, root, scroller) {
    const text = (h) => {
      const c = h.cloneNode(true);
      const out = c.querySelector('.t-out');
      if (out && out.textContent.trim() && (root.classList.contains('t-only') || root.classList.contains('t-both'))) return out.textContent.trim();
      c.querySelectorAll('.t-out').forEach((x) => x.remove());
      return c.textContent.replace(/\s+/g, ' ').trim();
    };
    const heads = [...root.querySelectorAll('h1, h2, h3, h4')].filter((h) => h.getClientRects().length && text(h));
    if (!heads.length) return MochiGit.toast('这一篇没有小标题');
    const base = Math.min(...heads.map((h) => Number(h.tagName[1])));
    const line = scroller.getBoundingClientRect().top + 80;
    const at = heads.reduce((n, h, i) => (h.getBoundingClientRect().top <= line ? i : n), 0);
    const r = anchor.getBoundingClientRect();
    MochiGit.contextMenu(
      r.left,
      r.bottom + 4,
      heads.map((h, i) => ({
        label: text(h),
        cls: `toc l${Number(h.tagName[1]) - base}${i === at ? ' on' : ''}`,
        action: () => {
          const y = h.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop - 52;
          scroller.scrollTo({ top: y, behavior: MochiGit.reducedMotion && MochiGit.reducedMotion() ? 'auto' : 'smooth' });
        },
      })),
      anchor
    );
  };

  // items: [{label, action, danger, cls}] 或 'sep'。anchor：点哪个按钮打开的；菜单开着时再点这个按钮就是收起来
  let menuAnchor = null;
  let pressedAnchor = null; // 这一下按在了刚收起的菜单的按钮上：随后的 click 不再打开
  MochiGit.contextMenu = function (x, y, items, anchor) {
    if (anchor && anchor === pressedAnchor) {
      pressedAnchor = null;
      return;
    }
    MochiGit.closeContextMenu();
    menuAnchor = anchor || null;
    const menu = document.createElement('div');
    menu.className = 'ctx-menu';
    items.forEach((it) => {
      const el = document.createElement('div');
      if (it === 'sep') {
        el.className = 'ctx-sep';
      } else {
        el.className = 'ctx-item' + (it.danger ? ' danger' : '') + (it.cls ? ' ' + it.cls : '');
        el.textContent = it.label;
        if (it.cls) el.title = it.label;
        el.addEventListener('click', () => {
          MochiGit.closeContextMenu();
          it.action();
        });
      }
      menu.appendChild(el);
    });
    document.body.appendChild(menu);
    const on = menu.querySelector('.ctx-item.on');
    if (on) on.scrollIntoView({ block: 'center' });
    // 用 offsetWidth / offsetHeight 量：弹出动画第一帧有 scale(.97)，getBoundingClientRect 会少量 3%，靠边时收不进窗口
    const w = menu.offsetWidth;
    const h = menu.offsetHeight;
    const clamp = (v, size, max) => Math.max(4, Math.min(v, max - size - 4));
    menu.style.left = clamp(x, w, window.innerWidth) + 'px';
    menu.style.top = clamp(y, h, window.innerHeight) + 'px';
  };
  MochiGit.closeContextMenu = function () {
    document.querySelectorAll('.ctx-menu').forEach((m) => m.remove());
  };
  document.addEventListener('mousedown', (e) => {
    if (e.target.closest && e.target.closest('.ctx-menu')) return;
    pressedAnchor = document.querySelector('.ctx-menu') && menuAnchor && menuAnchor.contains(e.target) ? menuAnchor : null;
    MochiGit.closeContextMenu();
  });
  // Esc 先收起菜单（手机的返回键也是发一个 Esc）；捕获阶段处理，免得顺带把子页面也关了
  document.addEventListener(
    'keydown',
    (e) => {
      if (e.key !== 'Escape' || !document.querySelector('.ctx-menu')) return;
      e.preventDefault();
      e.stopPropagation();
      MochiGit.closeContextMenu();
    },
    true
  );
  window.addEventListener('blur', () => MochiGit.closeContextMenu());

  // Ctrl + 加号 / 减号 / 0：界面大小（所有窗口一起变，记在设置里）
  if (!MochiGit.isMobile) {
    document.addEventListener('keydown', (e) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      const d = e.key === '=' || e.key === '+' ? 0.1 : e.key === '-' || e.key === '_' ? -0.1 : e.key === '0' ? 0 : null;
      if (d === null || !window.mochigit || !window.mochigit.getOptions) return;
      e.preventDefault();
      MochiGit.api('getOptions')
        .then((o) => MochiGit.api('setOptions', { zoom: d ? o.zoom + d : 1 }))
        .then((o) => MochiGit.toast(`界面大小 ${Math.round(o.zoom * 100)}%`), () => {});
    });
  }

  // GitHub 错误的统一展示：401 要提示重新登录
  MochiGit.errorText = function (err) {
    if (!err) return '未知错误';
    if (err.code === 'auth') return err.message + '（在主面板点顶部横幅登录）';
    return err.message || String(err);
  };

  // ---------- 图标（内联 SVG，lucide 风格 24 网格、1.75 描边） ----------
  const svg = (d, extra = '') =>
    `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" ${extra}>${d}</svg>`;
  const FILE = '<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/>';
  MochiGit.icons = {
    menu: svg('<path d="M4 6h16M4 12h16M4 18h16"/>'),
    // Mochi 账号（圆形头像轮廓；和 GitHub 的头像区分开）
    userRound: svg('<circle cx="12" cy="12" r="10"/><circle cx="12" cy="10" r="3.6"/><path d="M6.4 18.6a6.2 6.2 0 0 1 11.2 0"/>'),
    star: svg('<path d="M12 2.8l2.85 5.78 6.38.93-4.62 4.5 1.09 6.35L12 17.36l-5.7 3 1.09-6.35-4.62-4.5 6.38-.93z"/>'),
    starPlus: svg('<path d="M11 3.2l2.5 5.06 5.58.81-4.04 3.94.95 5.56L11 15.94l-4.99 2.63.95-5.56-4.04-3.94 5.58-.81z"/><path d="M19 15.5v6M16 18.5h6"/>'),
    compass: svg('<circle cx="12" cy="12" r="10"/><path d="m16.24 7.76-2.12 6.36-6.36 2.12 2.12-6.36z"/>'),
    trend: svg('<path d="M22 7l-8.5 8.5-5-5L2 17"/><path d="M16 7h6v6"/>'),
    flame: svg('<path d="M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.38-.5-2-1-3-1.07-2.14-.22-4.05 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.15.43-2.29 1-3a2.5 2.5 0 0 0 2.5 2.5z"/>'),
    gear: svg('<path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"/><circle cx="12" cy="12" r="3"/>'),
    bell: svg('<path d="M10.27 21a2 2 0 0 0 3.46 0"/><path d="M3.26 15.33A1 1 0 0 0 4 17h16a1 1 0 0 0 .74-1.67C19.41 13.96 18 12.5 18 8A6 6 0 0 0 6 8c0 4.5-1.41 5.96-2.74 7.33"/>'),
    bellOff: svg('<path d="M10.27 21a2 2 0 0 0 3.46 0"/><path d="M17 17H4a1 1 0 0 1-.74-1.67C4.59 13.96 6 12.5 6 8a6 6 0 0 1 .26-1.74"/><path d="m2 2 20 20"/><path d="M8.67 3.01A6 6 0 0 1 18 8c0 2.69.77 4.65 1.71 6.05"/>'),
    bot: svg('<path d="M12 8V4H8"/><rect width="16" height="12" x="4" y="8" rx="2"/><path d="M2 14h2M20 14h2M15 13v2M9 13v2"/>'),
    sparkles: svg('<path d="M9.94 15.5A2 2 0 0 0 8.5 14.06l-6.14-1.58a.5.5 0 0 1 0-.96L8.5 9.94A2 2 0 0 0 9.94 8.5l1.58-6.14a.5.5 0 0 1 .96 0l1.58 6.14a2 2 0 0 0 1.44 1.44l6.14 1.58a.5.5 0 0 1 0 .96l-6.14 1.58a2 2 0 0 0-1.44 1.44l-1.58 6.14a.5.5 0 0 1-.96 0z"/><path d="M20 3v4M22 5h-4"/>'),
    note: svg('<path d="M13.4 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8.6"/><path d="M8 13h4M8 17h7"/><path d="M18.4 2.6a2.17 2.17 0 0 1 3 3L15.9 11.1a2 2 0 0 1-.85.5l-2.87.84.84-2.87a2 2 0 0 1 .5-.85z"/>'),
    refresh: svg('<path d="M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/>'),
    back: svg('<path d="m15 18-6-6 6-6"/>'),
    chevronRight: svg('<path d="m9 18 6-6-6-6"/>'),
    check: svg('<path d="M20 6 9 17l-5-5"/>'),
    close: svg('<path d="M18 6 6 18M6 6l12 12"/>'),
    search: svg('<circle cx="11" cy="11" r="7.5"/><path d="m21 21-4.3-4.3"/>'),
    globe: svg('<circle cx="12" cy="12" r="10"/><path d="M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20M2 12h20"/>'),
    external: svg('<path d="M15 3h6v6M10 14 21 3"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>'),
    issue: svg('<circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="1.2"/>'),
    copy: svg('<rect width="14" height="14" x="8" y="8" rx="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/>'),
    smile: svg('<circle cx="12" cy="12" r="10"/><path d="M8 14s1.5 2 4 2 4-2 4-2M9 9h.01M15 9h.01"/>'),
    code: svg('<path d="m16 18 6-6-6-6M8 6l-6 6 6 6"/>'),
    link: svg('<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>'),
    image: svg('<rect width="18" height="18" x="3" y="3" rx="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.09-3.09a2 2 0 0 0-2.82 0L6 21"/>'),
    folder: svg('<path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z"/>'),
    folderOpen: svg('<path d="m6 14 1.5-2.9A2 2 0 0 1 9.24 10H20a2 2 0 0 1 1.94 2.5l-1.54 6a2 2 0 0 1-1.95 1.5H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h3.9a2 2 0 0 1 1.69.9l.81 1.2a2 2 0 0 0 1.67.9H18a2 2 0 0 1 2 2v2"/>'),
    file: svg(FILE),
    fileText: svg(FILE + '<path d="M16 13H8M16 17H8M10 9H8"/>'),
    fileCode: svg(FILE + '<path d="m10 13-2 2 2 2M14 17l2-2-2-2"/>'),
    fileJson: svg(FILE + '<path d="M10 12a1 1 0 0 0-1 1v1a1 1 0 0 1-1 1 1 1 0 0 1 1 1v1a1 1 0 0 0 1 1M14 18a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1 1 1 0 0 1-1-1v-1a1 1 0 0 0-1-1"/>'),
    fileImage: svg(FILE + '<circle cx="10" cy="12.5" r="1.6"/><path d="m20 17-1.3-1.3a2.41 2.41 0 0 0-3.4 0L9 22"/>'),
    fileCog: svg(FILE + '<circle cx="12" cy="15" r="2"/><path d="M12 11.5v1.5M12 17v1.5M8.97 13.25l1.3.75M13.73 16l1.3.75M8.97 16.75l1.3-.75M13.73 14l1.3-.75"/>'),
    fileTerminal: svg(FILE + '<path d="m8 16 2-2-2-2M12 18h4"/>'),
    quote: svg('<path d="M3 21c3 0 7-1 7-8V5c0-1.25-.76-2-2-2H4c-1.25 0-2 .75-2 2v6c0 1.25.75 2 2 2 1 0 1 0 1 1v1c0 1-1 2-2 2s-1 0-1 1v2c0 1 0 1 1 1z"/><path d="M15 21c3 0 7-1 7-8V5c0-1.25-.76-2-2-2h-4c-1.25 0-2 .75-2 2v6c0 1.25.75 2 2 2h.75c0 2.25.25 4-2.75 4v3c0 1 0 1 1 1z"/>'),
    languages: svg('<path d="m5 8 6 6M4 14l6-6 2-3M2 5h12M7 2h1M22 22l-5-10-5 10M14 18h6"/>'),
    sliders: svg('<path d="M4 6h10M18 6h2M4 12h2M10 12h10M4 18h7M15 18h5"/><circle cx="16" cy="6" r="2"/><circle cx="8" cy="12" r="2"/><circle cx="13" cy="18" r="2"/>'),
    more: svg('<circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/><circle cx="5" cy="12" r="1"/>'),
    sun: svg('<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/>'),
    moon: svg('<path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/>'),
    monitor: svg('<rect width="20" height="14" x="2" y="3" rx="2"/><path d="M8 21h8M12 17v4"/>'),
    trash: svg('<path d="M3 6h18M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2"/>'),
    send: svg('<path d="M14.54 21.69a.5.5 0 0 0 .94-.03l6.5-19a.5.5 0 0 0-.64-.63l-19 6.5a.5.5 0 0 0-.02.93l7.93 3.18a2 2 0 0 1 1.11 1.11z"/><path d="m21.85 2.15-10.94 10.94"/>'),
    stop: svg('<rect width="10" height="10" x="7" y="7" rx="1.5" fill="currentColor"/>'),
    pin: svg('<path d="M12 17v5"/><path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z"/>'),
    megaphone: svg('<path d="m3 11 18-5v12L3 14v-3z"/><path d="M11.6 16.8a3 3 0 1 1-5.8-1.6"/>'),
    message: svg('<path d="M7.9 20A9 9 0 1 0 4 16.1L2 22Z"/>'),
    inbox: svg('<path d="M22 12h-6l-2 3h-4l-2-3H2"/><path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"/>'),
    users: svg('<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/>'),
    lock: svg('<rect width="18" height="11" x="3" y="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>'),
    archive: svg('<rect width="20" height="5" x="2" y="3" rx="1"/><path d="M4 8v11a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8M10 12h4"/>'),
    download: svg('<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3"/>'),
    tag: svg('<path d="M12.59 2.59A2 2 0 0 0 11.17 2H4a2 2 0 0 0-2 2v7.17a2 2 0 0 0 .59 1.42l8.7 8.7a2.43 2.43 0 0 0 3.42 0l6.58-6.58a2.43 2.43 0 0 0 0-3.42z"/><circle cx="7.5" cy="7.5" r=".5" fill="currentColor"/>'),
    gitPr: svg('<circle cx="18" cy="18" r="3"/><circle cx="6" cy="6" r="3"/><path d="M13 6h3a2 2 0 0 1 2 2v7M6 9v12"/>'),
    gitCommit: svg('<circle cx="12" cy="12" r="3.2"/><path d="M3 12h5.8M15.2 12H21"/>'),
    book: svg('<path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H19a1 1 0 0 1 1 1v18a1 1 0 0 1-1 1H6.5a1 1 0 0 1 0-5H20"/>'),
    newspaper: svg('<path d="M15 18h-5M18 14h-8"/><path d="M4 22h16a2 2 0 0 0 2-2V4a2 2 0 0 0-2-2H8a2 2 0 0 0-2 2v16a2 2 0 0 1-4 0v-9a2 2 0 0 1 2-2h2"/><rect width="8" height="4" x="10" y="6" rx="1"/>'),
    repo: svg('<path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H20v20H6.5a2.5 2.5 0 0 1 0-5H20"/><path d="M9 2v8l2.5-1.5L14 10V2"/>'),
    heart: svg('<path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z"/>'),
    activity: svg('<path d="M22 12h-2.48a2 2 0 0 0-1.93 1.46l-2.35 8.36a.25.25 0 0 1-.48 0L9.24 2.18a.25.25 0 0 0-.48 0l-2.35 8.36A2 2 0 0 1 4.49 12H2"/>'),
    clock: svg('<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>'),
    share: svg('<circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="m8.6 13.5 6.8 4M15.4 6.5l-6.8 4"/>'),
    edit: svg('<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/>'),
    branch: svg('<path d="M6 3v12"/><circle cx="18" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="M18 9a9 9 0 0 1-9 9"/>'),
    compare: svg('<circle cx="5" cy="6" r="3"/><path d="M12 6h5a2 2 0 0 1 2 2v7"/><path d="m15 9-3-3 3-3"/><circle cx="19" cy="18" r="3"/><path d="M12 18H7a2 2 0 0 1-2-2V9"/><path d="m9 15 3 3-3 3"/>'),
    alertTriangle: svg('<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"/><path d="M12 9v4M12 17h.01"/>'),
    // 本地收藏
    folderPlus: svg('<path d="M12 10v6M9 13h6"/><path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z"/>'),
    filePlus: svg(FILE + '<path d="M9 15h6M12 18v-6"/>'),
    filePdf: svg(FILE + '<path d="M8 13h1.5a1.5 1.5 0 0 1 0 3H8v-3Zm0 3v2M13 13v5h1a2 2 0 0 0 2-2v-1a2 2 0 0 0-2-2h-1Z"/>'),
    bookmark: svg('<path d="m19 21-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16z"/>'),
    library: svg('<path d="m16 6 4 14M12 6v14M8 8v12M4 4v16"/>'),
  };

  // 文件树图标：按扩展名分几类，颜色由 CSS 的 .fi-* 决定
  const FILE_KINDS = [
    [/\.(m?js|cjs|jsx)$/i, 'fileCode', 'js'],
    [/\.(ts|tsx|mts|cts|d\.ts)$/i, 'fileCode', 'ts'],
    [/\.(py|rs|go|c|h|cc|cpp|hpp|java|kt|swift|rb|php|cs|lua|dart|scala|zig|vue|svelte)$/i, 'fileCode', 'code'],
    [/\.(json|jsonc|json5)$/i, 'fileJson', 'json'],
    [/\.(md|mdx|markdown|txt|rst|adoc)$/i, 'fileText', 'doc'],
    [/\.(png|jpe?g|gif|svg|webp|ico|bmp|avif)$/i, 'fileImage', 'img'],
    [/\.(css|scss|less|html?)$/i, 'fileCode', 'web'],
    [/\.(sh|bash|zsh|ps1|bat|cmd)$/i, 'fileTerminal', 'sh'],
    [/(\.(ya?ml|toml|ini|lock|cfg|conf|env)$)|^\.|^(Dockerfile|Makefile|LICENSE)$/i, 'fileCog', 'cfg'],
  ];
  MochiGit.fileIcon = function (name, isDir, open) {
    if (isDir) return (open ? MochiGit.icons.folderOpen : MochiGit.icons.folder).replace('<svg ', '<svg class="fi fi-dir" ');
    const hit = FILE_KINDS.find(([re]) => re.test(name));
    const [, icon, cls] = hit || [null, 'file', 'plain'];
    return MochiGit.icons[icon].replace('<svg ', `<svg class="fi fi-${cls}" `);
  };

  // ---------- 加载骨架 / 空状态 ----------
  // rows：几行；avatar：每行前面要不要圆头像；label：下方的说明文字
  MochiGit.skeleton = function (label, opts = {}) {
    const rows = opts.rows || 5;
    const widths = ['w60', 'w90', 'w40', 'w80'];
    let html = '';
    for (let i = 0; i < rows; i++) {
      html += `<div class="sk-row">${opts.avatar === false ? '' : '<span class="sk-circle"></span>'}<div class="sk-lines"><span class="sk-line ${widths[i % 4]}"></span><span class="sk-line ${widths[(i + 2) % 4]}"></span></div></div>`;
    }
    // 萌猫主题：说明文字上面焦糖丁踮着脚够星星（mascot.js）；看板娘主题按窗口换人（girls.js）；经典主题隐藏
    const cat = MochiGit.loadingCat ? MochiGit.loadingCat() : '';
    return `<div class="skeleton" role="status" aria-busy="true">${html}${cat}<div class="sk-caption">${MochiGit.esc(label || '加载中…')}</div></div>`;
  };
  // 空状态的焦糖丁姿势：按图标挑（没有星标 → 踮脚去够星星；搜索无结果 → 举着放大镜找；没有未读通知 / Issue / PR → 躺着玩星星；
  // 今天没动态 / 仓库没动静 → 趴着盯住星星；动态 / 仓库 / 发布为空 → 躲进纸箱；没有 README → 低头看一本空白的书；笔记为空 → 在电脑前打字；
  // 其他（没登录、贡献者……）→ 坐着打招呼）。收藏库为空时 library.js 自己指定「抱着星星不放」
  const EMPTY_POSE = {
    star: 'reach', search: 'search', bell: 'play', issue: 'play', gitPr: 'play', newspaper: 'stare', message: 'stare', inbox: 'box', folder: 'box', tag: 'box',
    book: 'book', note: 'write', lock: 'wave', users: 'wave', fileCode: 'wave',
  };
  // text 是 HTML（调用方负责转义外部内容）。经典主题显示圆形图标，萌猫主题换成焦糖丁插画，看板娘主题按窗口 + 图标挑一位看板娘（girls.js 的 MochiGit.girlFor）。
  // 插画走 mascotSlot：经典主题下只是空占位，换主题时 mascot.js 自己按新主题重画，不用重画页面；图标记在插槽参数里，看板娘主题靠它挑人
  MochiGit.emptyHtml = function (text, icon, extra, pose) {
    const ic = icon && MochiGit.icons[icon] ? `<span class="empty-icon">${MochiGit.icons[icon]}</span>` : '';
    const art = MochiGit.mascotSlot ? `<span class="empty-art">${MochiGit.mascotSlot(pose || EMPTY_POSE[icon] || 'wave', { idle: 'blink look wave tail', icon, flip: icon === 'fileCode' /* 「点左边的文件」：翻过来看左边 */ })}</span>` : '';
    return `<div class="empty">${ic}${art}<div>${text}</div>${extra || ''}</div>`;
  };

  // 加载出错的提示框（html 由调用方转义）。看板娘主题在文字上面放一张插画：大厅里焦糖丁打翻了拿铁、仓库窗口小魔女、飙升榜小邮差（girls.js）；
  // 萌猫主题是焦糖丁：连不上网时抱着星星溜走，别的错误抱着手臂生闷气；经典不放插画（插槽是空占位，.error-art 也是隐藏的），和原来的红色提示框一样。输入框下面那种一行的错误提示不用它
  const OFFLINE = /网络连接失败|连不上|断网|离线/;
  MochiGit.errorBox = function (html) {
    const art = MochiGit.mascotSlot ? `<span class="error-art">${MochiGit.mascotSlot('oops', { error: true, offline: OFFLINE.test(html), idle: 'blink look tail' })}</span>` : '';
    return `<div class="error-box">${art}${html}</div>`;
  };

  // AI 头像：经典是闪光图标，萌猫是焦糖丁的脸，看板娘是焦糖丁（猫耳咖啡师）的头像
  MochiGit.aiMarkHtml = function (title) {
    const face = MochiGit.aiFace ? `<span class="am-cat">${MochiGit.aiFace()}</span>` : '';
    return `<span class="ai-mark"${title ? ` title="${MochiGit.esc(title)}"` : ''}>${MochiGit.icons.sparkles}${face}</span>`;
  };

  // ---------- 滑动下划线标签 ----------
  // bar 里放一条 .tab-ink，active 变化后调用返回的函数，下划线平移过去；第一次定位不做动画
  MochiGit.inkTabs = function (bar, activeSelector, width = 24) {
    let ink = bar.querySelector(':scope > .tab-ink');
    if (!ink) {
      ink = document.createElement('span');
      ink.className = 'tab-ink';
      bar.appendChild(ink);
    }
    let first = true;
    const update = () => {
      const a = bar.querySelector(activeSelector);
      if (!a || !a.offsetWidth) return;
      if (first) ink.style.transition = 'none';
      const w = Math.min(width, a.offsetWidth - 8);
      ink.style.width = w + 'px';
      ink.style.transform = `translateX(${a.offsetLeft + (a.offsetWidth - w) / 2}px)`;
      if (first) {
        first = false;
        void ink.offsetWidth;
        requestAnimationFrame(() => (ink.style.transition = ''));
      }
    };
    window.addEventListener('resize', update);
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(update);
    update();
    return update;
  };

  // ---------- 外观（主题 × 深浅色 × 减少动画） ----------
  // { theme: 'system'|'light'|'dark', skin: 'classic'|'cat'|'girl', reduceMotion: boolean }
  MochiGit.getAppearance = async function () {
    try {
      return await MochiGit.api('getAppearance');
    } catch {
      return MochiGit.appearance ? MochiGit.appearance() : { theme: 'system', skin: 'cat', reduceMotion: false };
    }
  };
  // patch 只放要改的字段；存好后本窗口马上换上（别的窗口靠主进程广播）
  MochiGit.setAppearance = async function (patch) {
    const a = await MochiGit.api('setAppearance', patch);
    if (MochiGit.applyTheme) MochiGit.applyTheme(a);
    return a;
  };
  MochiGit.getThemePref = async function () {
    return (await MochiGit.getAppearance()).theme;
  };
  MochiGit.setThemePref = function (pref) {
    return MochiGit.setAppearance({ theme: pref });
  };

  // 模拟模式角标
  // host：放进页面里的某个容器（行内胶囊）；不传就浮在窗口顶部（主面板）
  MochiGit.markMockMode = function (host, short) {
    if (window.mochigit && window.mochigit.isMock) {
      const f = document.createElement(host ? 'span' : 'div');
      f.className = 'mock-flag' + (host ? ' inline' : '');
      f.textContent = short ? '模拟' : '浏览器模拟模式 · 示例数据';
      f.title = '没有 Electron 注入的接口，用的是 mock-bridge.js 里的示例数据';
      (host || document.body).appendChild(f);
    }
  };
})();
