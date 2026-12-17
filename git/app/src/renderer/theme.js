// MochiGit · Author: LiuZeen
// 外观：在 <head> 里同步执行，页面画出来之前就定好 主题 × 深浅色 × 减少动画，避免先闪一下别的配色。
// 两个独立的维度，都挂在 <html> 上：
//   data-theme = light | dark   （深浅色）
//   data-skin  = cat | girl | classic  （主题：萌猫（默认）/ 看板娘 / 经典简约）
//   data-motion = reduce        （设置里开了「减少动画」，或者系统开了「减少动态效果」）
//   class is-hidden             （窗口在后台 / 最小化：循环动画暂停）
// - Electron 里：深浅色由主进程设 nativeTheme.themeSource，prefers-color-scheme 跟着变，这里只管跟随它；
//   主题和减少动画由 preload 同步取一次（window.mochigit.bootAppearance），之后听主进程的广播。
// - 浏览器模拟模式：没有主进程，存在 localStorage（mochigit.theme / mochigit.skin / mochigit.reduceMotion）。
(function () {
  'use strict';
  const MochiGit = (window.MochiGit = window.MochiGit || {});
  const root = document.documentElement;

  // 改名（GHB → MochiGit）前，localStorage 的 key 都以 ghb. 开头（分组折叠、分隔条位置、飙升榜筛选和自定义组织、
  // 模拟模式的主题和数据……；打开的仓库在 sessionStorage 里，重启就清空，不用搬）。theme.js 是每个页面第一个运行的脚本，所以在这里一次性搬到 mochigit.*：
  // 新 key 已经有值就不覆盖（以新的为准），搬完删掉旧 key。之后各处只读写 mochigit.*。
  const LEGACY_PREFIX = 'ghb.';
  const KEY_PREFIX = 'mochigit.';
  function migrateLegacyStorage(ls) {
    const old = [];
    for (let i = 0; i < ls.length; i++) {
      const k = ls.key(i);
      if (k && k.startsWith(LEGACY_PREFIX)) old.push(k);
    }
    for (const k of old) {
      const nk = KEY_PREFIX + k.slice(LEGACY_PREFIX.length);
      if (ls.getItem(nk) === null) ls.setItem(nk, ls.getItem(k));
      ls.removeItem(k);
    }
    return old.length;
  }
  MochiGit.migrateLegacyStorage = migrateLegacyStorage;
  try {
    migrateLegacyStorage(window.localStorage);
  } catch {
    /* localStorage 用不了（浏览器禁用了存储等）：没东西可搬 */
  }
  const mq = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
  const mqMotion = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
  // preload 在页面脚本之前运行，所以这里已经能看到 window.mochigit；模拟模式的 mock-bridge 还没加载
  const native = !!window.mochigit;
  const THEMES = ['system', 'light', 'dark'];
  const SKINS = ['classic', 'cat', 'girl'];

  function normalize(a) {
    a = a || {};
    return {
      theme: THEMES.includes(a.theme) ? a.theme : 'system',
      skin: SKINS.includes(a.skin) ? a.skin : 'cat',
      reduceMotion: a.reduceMotion === true,
    };
  }

  function readLocal() {
    try {
      return normalize({
        theme: localStorage.getItem('mochigit.theme'),
        skin: localStorage.getItem('mochigit.skin'),
        reduceMotion: localStorage.getItem('mochigit.reduceMotion') === '1',
      });
    } catch {
      return normalize();
    }
  }

  let state = native ? normalize(window.mochigit.bootAppearance) : readLocal();

  // 当前外观（副本）
  MochiGit.appearance = () => Object.assign({}, state);
  // 动画要不要减少：设置里的开关或者系统的「减少动态效果」
  MochiGit.reducedMotion = () => state.reduceMotion || !!(mqMotion && mqMotion.matches);

  // next：主进程广播来的新外观（或者模拟模式里刚存的）；不传就重新读一遍
  MochiGit.applyTheme = function (next) {
    if (next) state = normalize(Object.assign({}, state, next));
    else if (!native) state = readLocal();
    // Electron 里深浅色已经体现在 prefers-color-scheme 上了（主进程设的 nativeTheme.themeSource）；
    // 手机版（themeByPage）没有主进程替它切，和模拟模式一样由页面自己按设置切
    const p = native && !window.mochigit.themeByPage ? 'system' : state.theme;
    const dark = p === 'dark' || (p === 'system' && !!(mq && mq.matches));
    root.dataset.theme = dark ? 'dark' : 'light';
    root.dataset.skin = state.skin;
    if (MochiGit.reducedMotion()) root.dataset.motion = 'reduce';
    else delete root.dataset.motion;
    // 有变化才通知页面里的组件（主题选择卡片要更新选中状态，分段滑块要重新量位置）
    const key = JSON.stringify(state) + root.dataset.theme + (root.dataset.motion || '');
    if (key !== lastKey) {
      lastKey = key;
      window.dispatchEvent(new CustomEvent('mochigit:appearance', { detail: MochiGit.appearance() }));
    }
  };
  let lastKey = '';

  MochiGit.applyTheme();
  if (mq) mq.addEventListener('change', () => MochiGit.applyTheme());
  if (mqMotion) mqMotion.addEventListener('change', () => MochiGit.applyTheme());
  if (native && typeof window.mochigit.onAppearanceChanged === 'function') {
    window.mochigit.onAppearanceChanged((a) => MochiGit.applyTheme(a));
  }
  window.addEventListener('storage', (e) => {
    if (!native && /^mochigit\.(theme|skin|reduceMotion)$/.test(e.key || '')) MochiGit.applyTheme();
  });

  // 窗口在后台（最小化、被完全挡住）时暂停循环动画
  const syncVisible = () => root.classList.toggle('is-hidden', document.visibilityState !== 'visible');
  document.addEventListener('visibilitychange', syncVisible);
  syncVisible();

  // macOS 红绿灯在左上角，页面顶部要让开
  const plat = (navigator.userAgentData && navigator.userAgentData.platform) || navigator.platform || '';
  if (/mac/i.test(plat)) root.classList.add('is-mac');
})();
