// MochiGit · Author: LiuZeen
// 手机版：页面脚本都跑完以后再运行，做电脑版页面在手机上要补的几件事：
// - 返回键：先收起弹窗 / 右键菜单 / 名片 / 主面板的子页面 / 仓库页的 AI 栏 / 点开的提交和讨论，都没有再交给外壳退回上一页（window.mochigitBack）
// - 仓库页：右边的 AI 助手和贡献者在手机上放不下，顶栏加一个「AI」按钮，点了铺满屏幕
// - 长按 = 右键：安卓 WebView 会自己发 contextmenu，iPhone 不会，这里补上
(function () {
  'use strict';
  const page = (location.pathname.split('/').pop() || '').replace('.html', '');
  const $ = (s) => document.querySelector(s);
  const root = document.documentElement;

  function pressEscape() {
    const target = document.activeElement && document.activeElement !== document.body ? document.activeElement : document.body;
    target.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', keyCode: 27, bubbles: true, cancelable: true }));
  }

  window.mochigitBack = function () {
    if ($('.modal-mask') || $('.ctx-menu') || $('.menu-pop:not(.hidden)') || $('.settings-pop') || $('.lg-pop:not(.hidden)') || $('.person') || $('.star-pop') || $('.qk-mask') || $('.iv') || $('.ref-pop') || $('.rx-pop')) {
      pressEscape();
      return true;
    }
    if (page === 'main') {
      const sub = $('#subpage');
      if (sub && !sub.classList.contains('hidden')) {
        $('#subpage-back').click();
        return true;
      }
    }
    if (page === 'repo' && root.classList.contains('side-open')) {
      root.classList.remove('side-open');
      return true;
    }
    // 查找条、点开的提交 / Issue / PR：看得见的才算（别的标签页里可能也有一个）
    const shown = (s) => [...document.querySelectorAll(s)].find((el) => el.offsetParent);
    const layer = page === 'repo' && (shown('.find-bar:not(.hidden) [data-find="x"]') || shown('.detail:not(.hidden) [data-dt="back"]'));
    if (layer) {
      layer.click();
      return true;
    }
    // Mochi 账号：在注册 / 重设密码里，先退回登录
    if (page === 'mochi' && typeof window.mochiPageBack === 'function' && window.mochiPageBack()) return true;
    if (page === 'login') {
      const menu = $('#acct-menu');
      if (menu && !menu.classList.contains('hidden')) {
        pressEscape();
        return true;
      }
    }
    return false;
  };

  // ---------- 仓库页：AI 助手 ----------
  if (page === 'repo') {
    const quick = $('#quick-btns');
    if (quick) {
      const btn = document.createElement('button');
      btn.className = 'qmain m-ai-btn';
      btn.type = 'button';
      btn.innerHTML = '<span>AI 助手</span>';
      btn.addEventListener('click', () => root.classList.add('side-open'));
      quick.insertBefore(btn, quick.firstChild);
    }
    const side = $('#side');
    if (side) {
      const close = document.createElement('button');
      close.className = 'm-side-close';
      close.type = 'button';
      close.setAttribute('aria-label', '收起 AI 助手');
      close.textContent = '收起';
      close.addEventListener('click', () => root.classList.remove('side-open'));
      side.insertBefore(close, side.firstChild);
    }
  }

  // ---------- 长按 = 右键（iPhone 不会自己发 contextmenu） ----------
  if (/mobile-ios/.test(root.className)) {
    let timer = null;
    let start = null;
    let opened = false; // 这次长按已经弹出菜单了
    document.addEventListener(
      'touchstart',
      (e) => {
        opened = false;
        if (e.touches.length !== 1) {
          clearTimeout(timer); // 又按下一根手指：是双指缩放，不是长按
          start = null;
          return;
        }
        const t = e.touches[0];
        start = { x: t.clientX, y: t.clientY, target: e.target };
        clearTimeout(timer);
        timer = setTimeout(() => {
          if (!start) return;
          // 有人处理了右键（弹出菜单的地方都会 preventDefault）时返回 false
          opened = !start.target.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: start.x, clientY: start.y, button: 2 }));
          start = null;
        }, 550);
      },
      { passive: true }
    );
    const cancel = (e) => {
      if (!start) return;
      if (e.type === 'touchmove') {
        const t = e.touches[0];
        if (Math.abs(t.clientX - start.x) < 10 && Math.abs(t.clientY - start.y) < 10) return;
      }
      clearTimeout(timer);
      start = null;
    };
    document.addEventListener('touchmove', cancel, { passive: true });
    document.addEventListener(
      'touchend',
      (e) => {
        if (opened && e.cancelable) e.preventDefault(); // 菜单已经弹出：松手不能再算一次点击，不然会点中手指下面的菜单项或仓库
        cancel(e);
      },
      { passive: false }
    );
    document.addEventListener('touchcancel', cancel, { passive: true });
  }
})();
