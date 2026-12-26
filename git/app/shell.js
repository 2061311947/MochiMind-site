// MochiGit · Author: LiuZeen
// 手机版外壳：电脑版是几个窗口（登录、主面板、仓库、飙升榜、需要更新），手机上是一叠 iframe，
// 打开仓库 / 飙升榜就往上叠一层，返回（安卓返回键、左上角的返回按钮）就拿掉最上面那层。
// 页面按电脑版的小窗设计（主面板 320 宽），手机上整体放大一点（不改页面里的排版）。
(function () {
  'use strict';
  const host = window.MochiGitHost;
  const stackEl = document.getElementById('stack');
  const backBtn = document.getElementById('back');
  const BASE = 'src/renderer/';
  const PAGES = { login: 'login.html', main: 'main.html', repo: 'repo.html', trending: 'trending.html', gate: 'gate.html', mochi: 'mochi.html' };
  const stack = []; // [{ page, frame }]，最后一个在最上面

  // ---------- 放大：页面按 350 宽左右设计，手机越宽放得越大，最多 1.2 倍 ----------
  let scale = 1;
  function fit() {
    const vv = window.visualViewport;
    const w = window.innerWidth;
    const h = vv ? vv.height : window.innerHeight; // 键盘弹出来时只算露出来的部分
    scale = Math.max(1, Math.min(1.2, w / 350));
    document.documentElement.style.setProperty('--page-w', w / scale + 'px');
    document.documentElement.style.setProperty('--page-h', h / scale + 'px');
    document.documentElement.style.setProperty('--page-scale', String(scale));
    document.documentElement.style.setProperty('--back-size', Math.round(34 * scale) + 'px');
  }
  fit();
  window.addEventListener('resize', fit);
  if (window.visualViewport) window.visualViewport.addEventListener('resize', fit);

  function create(page, query) {
    const f = document.createElement('iframe');
    f.className = 'page';
    f.dataset.page = page;
    f.title = 'MochiGit';
    const q = query ? new URLSearchParams(Object.entries(query).filter(([, v]) => v !== '' && v != null)).toString() : '';
    f.src = BASE + PAGES[page] + (q ? '?' + q : '');
    stackEl.appendChild(f);
    return { page, frame: f };
  }
  function drop(item) {
    try {
      host.disconnect(item.frame.contentWindow);
    } catch {
      /* 已经没了 */
    }
    item.frame.remove();
  }
  function layout(entering) {
    stack.forEach((it, i) => {
      const top = i === stack.length - 1;
      it.frame.classList.toggle('top', top);
      it.frame.setAttribute('aria-hidden', top ? 'false' : 'true');
      it.frame.tabIndex = top ? 0 : -1;
    });
    if (entering && stack.length > 1) {
      entering.frame.classList.add('enter');
      setTimeout(() => entering.frame.classList.remove('enter'), 320);
    }
    const top = stack[stack.length - 1];
    backBtn.hidden = stack.length < 2;
    document.body.dataset.page = top ? top.page : '';
  }

  const nav = {
    replaceAll(page, query) {
      while (stack.length) drop(stack.pop());
      stack.push(create(page, query));
      layout(null);
    },
    push(page, query) {
      const it = create(page, query);
      stack.push(it);
      layout(it);
    },
    find(page) {
      return stack.find((s) => s.page === page) || null;
    },
    bringToTop(item) {
      const i = stack.indexOf(item);
      if (i < 0) return;
      stack.splice(i, 1);
      stack.push(item);
      layout(item);
    },
    remove(item) {
      const i = stack.indexOf(item);
      if (i < 0) return;
      stack.splice(i, 1);
      drop(item);
      layout(null);
    },
    // 返回：先让最上面的页面自己收起弹窗、子页面（页面里的 mobile.js 提供 mochigitBack），再拿掉这一层；
    // 都没有可退的返回 false（安卓上就把 App 收到后台）
    back() {
      const top = stack[stack.length - 1];
      try {
        const w = top && top.frame.contentWindow;
        if (w && typeof w.mochigitBack === 'function' && w.mochigitBack()) return true;
      } catch {
        /* 页面还没加载完 */
      }
      if (stack.length < 2) return false;
      drop(stack.pop());
      layout(null);
      return true;
    },
  };
  host.setNav(nav);
  backBtn.addEventListener('click', () => nav.back());

  // 外壳自己的深浅色（返回按钮、换页时露出来的底色）跟着设置里的深浅色走
  const mq = window.matchMedia('(prefers-color-scheme: dark)');
  function applyTheme(a) {
    const t = (a && a.theme) || 'system';
    document.documentElement.dataset.theme = t === 'dark' || (t === 'system' && mq.matches) ? 'dark' : 'light';
  }
  host.onAppearance = applyTheme;
  applyTheme(host.appearance());
  mq.addEventListener('change', () => applyTheme(host.appearance()));
  host.start();
})();
