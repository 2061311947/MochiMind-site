// MochiGit · Author: LiuZeen
// 连接方式：跟随系统代理（默认）/ 直接连接。「网络」设置（登录窗口的 ⚙、主面板的设置页共用），
// 和连不上网时出错提示里的「再试一次」「改用系统代理再试」/「改用直接连接再试」。手机上的请求跟着手机自己的网络走，没有这个设置，只有「再试一次」。
(function () {
  'use strict';
  const MochiGit = window.MochiGit;
  const { esc, api } = MochiGit;

  const MODES = [
    ['system', '跟随系统代理'],
    ['direct', '直接连接'],
  ];

  function statusHtml(n) {
    if (n.mode === 'system') return n.proxy ? `现在走系统代理 <b>${esc(n.proxy)}</b>。` : '系统现在没有开代理，先直接连接；代理软件一开就自动走代理。';
    return n.proxy ? `系统开着代理 <b>${esc(n.proxy)}</b>，MochiGit 没有走它。连不上 GitHub 时换成「跟随系统代理」。` : '系统现在没有开代理。';
  }

  // compact：登录窗口的小弹层，说明短一点。onChange：改好以后做什么
  MochiGit.networkBox = function ({ compact, onChange } = {}) {
    const el = document.createElement('div');
    el.className = 'net-box';
    el.innerHTML = `<div class="tp-seg" role="group" aria-label="连接方式">${MODES.map(([id, label]) => `<button type="button" data-net-mode="${id}" aria-pressed="false">${label}</button>`).join('')}</div>
      <div class="net-help" data-net-status role="status"></div>
      ${compact ? '' : '<div class="net-help">跟随系统代理：代理软件开着就走代理，关了就直接连，马上生效，不用重启。官方 Claude 接口（api.anthropic.com）始终直接连接。</div>'}`;
    const show = (n) => {
      el.querySelectorAll('[data-net-mode]').forEach((b) => {
        const on = b.dataset.netMode === n.mode;
        b.classList.toggle('on', on);
        b.setAttribute('aria-pressed', String(on));
      });
      el.querySelector('[data-net-status]').innerHTML = statusHtml(n);
    };
    const refresh = () => api('getNetwork').then(show, () => {});
    el.addEventListener('click', async (e) => {
      const b = e.target.closest('[data-net-mode]');
      if (!b || b.classList.contains('on')) return;
      try {
        const n = await api('setNetwork', b.dataset.netMode);
        show(n);
        if (onChange) onChange(n);
      } catch (err) {
        MochiGit.toast(MochiGit.errorText(err), true);
      }
    });
    // 刚去开了 / 关了代理软件，回到这个窗口时重新看一眼
    const onFocus = () => (el.isConnected ? refresh() : window.removeEventListener('focus', onFocus));
    window.addEventListener('focus', onFocus);
    refresh();
    return el;
  };

  // 换另一种连接方式（出错提示里的按钮，主进程算好的 err.switchTo）
  MochiGit.switchLabel = (to) => (to.mode === 'system' ? '改用系统代理再试' : '改用直接连接再试');
  MochiGit.switchNetwork = async function (mode) {
    const n = await api('setNetwork', mode);
    MochiGit.toast(mode === 'direct' ? '已改成直接连接' : n.proxy ? `已改成跟随系统代理（${n.proxy}）` : '已改成跟随系统代理');
    return n;
  };

  // 先不联网打开的：用记住的账号再连一次 GitHub。连上了返回 true；本来就连着的马上返回 false；连不上抛原因。
  // 连上以后主进程会通知所有窗口「登录状态变了」
  let connecting = null;
  let onConnecting = () => {};
  MochiGit.isConnecting = () => !!connecting;
  MochiGit.onConnecting = (fn) => (onConnecting = fn);
  MochiGit.reconnect = function () {
    if (!connecting) {
      connecting = api('reconnect').finally(() => {
        connecting = null;
        onConnecting();
      });
      onConnecting();
    }
    return connecting;
  };

  // 这几种是「现在连不上」，不是账号有问题（和 offline.js 里的一样）
  MochiGit.TEMPORARY = new Set(['network', 'rate', 'http']);

  // 连不上网时的两个按钮；别的错误没有
  MochiGit.netActs = function (err) {
    const to = err && err.switchTo;
    return err && err.code === 'network'
      ? `<div class="net-acts"><button class="btn small" data-net="retry">再试一次</button>${to ? `<button class="btn small" data-net="${esc(to.mode)}" title="系统代理：${esc(to.proxy)}">${MochiGit.switchLabel(to)}</button>` : ''}</div>`
      : '';
  };
  // 出错提示框。extra：再接在后面的 HTML
  MochiGit.errorView = (err, extra = '') => MochiGit.errorBox(esc(MochiGit.errorText(err)) + MochiGit.netActs(err) + extra);
  // 每个页面登记自己的「再试一次」怎么做：fn(刚刚才连上 GitHub)。
  // 在别的窗口里连上了，这个页面上还挂着「没连上」的提示，就自己重来一次；auto: false 的页面自己处理登录状态变化
  let retry = () => location.reload();
  let auto = true;
  let busy = false;
  MochiGit.onNetRetry = (fn, opts = {}) => {
    retry = fn;
    auto = opts.auto !== false;
  };
  window.mochigit.onSessionChanged((s) => {
    if (auto && !busy && s && s.loggedIn && document.querySelector('[data-net="retry"]')) retry(true);
  });
  document.addEventListener('click', async (e) => {
    const b = e.target.closest && e.target.closest('[data-net]');
    if (!b || b.disabled) return;
    b.disabled = busy = true;
    const label = b.textContent;
    try {
      if (b.dataset.net !== 'retry') await MochiGit.switchNetwork(b.dataset.net);
      b.textContent = '正在连接…';
      retry(await MochiGit.reconnect());
    } catch (err) {
      MochiGit.toast(MochiGit.errorText(err), true);
    } finally {
      b.disabled = busy = false;
      b.textContent = label;
    }
  });
})();
