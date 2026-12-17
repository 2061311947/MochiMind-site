// MochiGit · Author: LiuZeen
// 「需要更新 MochiGit」窗口：这个版本低于网站上的最低版本（version.json 的 minVersion）时，主进程关掉其他所有窗口，只开这一个。
// 只能做几件事：去更新（商店版打开 Microsoft Store，安装包版在浏览器里打开下载页——都不在软件里下载、安装）、最小化、退出。
// 没有「先不更新」：关掉这个窗口就是退出 MochiGit。网站上写的更新说明（minVersionNote）用 textContent 放，不当 HTML。
(function () {
  'use strict';
  const MochiGit = window.MochiGit;
  const { api } = MochiGit;
  const $ = (sel) => document.querySelector(sel);

  // 自己用的几个图标（和 common.js 同一套 24 网格、1.75 描边）
  const svg = (d) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
  const ic = {
    minus: svg('<path d="M5 12h14"/>'),
    close: MochiGit.icons.close,
    arrow: svg('<path d="M5 12h14M13 6l6 6-6 6"/>'),
    info: svg('<circle cx="12" cy="12" r="10"/><path d="M12 16v-4.5M12 8h.01"/>'),
    download: MochiGit.icons.download,
    store: svg('<path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4Z"/><path d="M3 6h18"/><path d="M16 10a4 4 0 0 1-8 0"/>'),
  };

  // current：这个版本；required：网站上要求的最低版本；note：网站上写的更新说明；store：微软商店版
  // （商店版的地址带 ?store=1，第一帧就画对按钮；以 gate:info 回来的为准）
  let info = { current: '', required: '', note: '', store: /[?&]store=1(&|$)/.test(location.search) };
  let opened = false; // 已经点过「去更新」
  let busy = false;

  function setHelp(text, kind) {
    const el = $('#gate-help');
    el.textContent = text;
    el.className = 'gate-help' + (kind ? ' ' + kind : '');
  }

  function helpText() {
    if (info.store) return opened ? '已打开 Microsoft Store。更新完成后重新打开 MochiGit 就行。' : '在 Microsoft Store 里更新到新版本，再重新打开 MochiGit。';
    return opened ? '已在浏览器里打开下载页。装好新版本后重新打开 MochiGit 就行。' : '在浏览器里打开下载页，装好新版本后重新打开 MochiGit。';
  }

  function render() {
    $('#v-current').textContent = info.current || '—';
    $('#v-required').textContent = info.required || '—';
    $('#v-required').title = info.required ? `${info.required} 或更新的版本` : '';
    $('#gn-text').textContent = info.note || '';
    $('#gate-note').classList.toggle('hidden', !info.note);
    $('#update-ic').innerHTML = info.store ? ic.store : ic.download;
    $('#update-label').textContent = info.store ? '去 Microsoft Store 更新' : '下载新版本';
    setHelp(helpText(), opened ? 'done' : '');
  }

  // 去更新：打开哪个地址由主进程决定（商店版：MochiGit 的商店页面；安装包版：网站的下载页）
  async function update() {
    if (busy) return;
    busy = true;
    $('#btn-update').disabled = true;
    try {
      await api('gateUpdate');
      opened = true;
      setHelp(helpText(), 'done');
    } catch (err) {
      setHelp((info.store ? '打不开 Microsoft Store：' : '打不开浏览器：') + (err.message || String(err)), 'error');
    } finally {
      busy = false;
      $('#btn-update').disabled = false;
    }
  }

  function quit() {
    api('gateQuit').catch(() => window.close());
  }

  async function init() {
    $('#btn-min').innerHTML = ic.minus;
    $('#btn-close').innerHTML = ic.close;
    $('#gv-arrow').innerHTML = ic.arrow;
    $('#gn-ic').innerHTML = ic.info;

    $('#btn-min').addEventListener('click', () => api('gateMinimize').catch(() => {}));
    $('#btn-close').addEventListener('click', quit);
    $('#btn-quit').addEventListener('click', quit);
    $('#btn-update').addEventListener('click', update);

    // 萌猫 / 看板娘主题：焦糖丁从品牌区下边探出头打招呼（和登录窗口同一个姿势；减少动画时不动，经典主题不画）
    $('#side-cat').innerHTML = MochiGit.mascotSlot('peek', { idle: 'blink look' });

    // 主进程又读了一次网站、要求的版本变了：跟着换
    if (typeof window.mochigit.onGateChanged === 'function') {
      window.mochigit.onGateChanged((i) => {
        if (!i || typeof i !== 'object') return;
        info = { ...info, ...i };
        render();
      });
    }

    MochiGit.markMockMode();
    render();
    // 默认按钮是「去更新」：按 Enter 就行
    $('#btn-update').focus();
    try {
      info = { ...info, ...(await api('getGateInfo')) };
    } catch {
      /* 拿不到就只显示「—」，按钮照样能用（去哪里更新由主进程决定） */
    }
    render();
  }

  init();
})();
