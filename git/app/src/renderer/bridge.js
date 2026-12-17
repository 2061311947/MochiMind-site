// MochiGit · Author: LiuZeen
// 手机版：每个页面 <head> 里最先运行的脚本，代替电脑版的 preload。
// 页面放在外壳 index.html 的 iframe 里，外壳的 MochiGitHost（mobile/backend）就是「主进程」：
// 这里按同样的名字搭出 window.mochigit，参数和结果都过一遍 JSON（和 Electron 的 IPC 一样是拷贝）。
(function () {
  'use strict';
  let host = null;
  try {
    host = window.parent !== window ? window.parent.MochiGitHost : null;
  } catch {
    host = null;
  }
  if (!host) {
    // 不是从外壳里打开的（比如直接打开了这个页面的地址）：回到外壳
    location.replace(new URL('../../index.html', location.href).href);
    return;
  }
  const conn = host.connect(window);
  const parse = (s) => (s == null ? null : JSON.parse(s));
  const api = { isMock: false, isMobile: true, themeByPage: true, platform: conn.platform, bootAppearance: parse(conn.bootAppearanceJson) };
  conn.methods.forEach((name) => {
    api[name] = (...args) => conn.call(name, JSON.stringify(args)).then(parse);
  });
  conn.events.forEach(([name, channel]) => {
    api[name] = (cb) => (typeof cb === 'function' ? conn.on(channel, (s) => cb(parse(s))) : () => {});
  });
  api.pathForFile = () => '';
  window.mochigit = api;
  // 手机版只有 GitHub 这一边（没有本地收藏）
  try {
    localStorage.setItem('mochigit.mode', 'github');
  } catch {
    /* 存不了就算了 */
  }
  document.documentElement.classList.add('is-mobile', 'mobile-' + conn.platform);
})();
