// MochiGit · Author: LiuZeen
// 有新版本时提示一句：主面板最底下一行（去下载 / ✕ 这个版本不再提示），设置里能关。只提示，不下载、不安装、不弹窗。
// 用的是「更新 / 强制更新」本来就在读的 version.json，不多发请求。微软商店版由商店更新，iPhone 网页版打开就是最新的，都没有这个。
(function () {
  'use strict';
  const MochiGit = window.MochiGit;
  const { esc, api } = MochiGit;

  let info = null; // { can, on, show, current, newer }，主进程算好的
  let bar = null;
  let box = null; // 设置页里的那一节，开着设置时才有

  const oops = (err) => MochiGit.toast(MochiGit.errorText(err), true);
  // 存进去了才说 done；没存进去：说原因，开关退回原来的样子
  const save = (patch, done) =>
    api('setUpdateHint', patch).then(
      (next) => {
        render(next);
        MochiGit.toast(done);
      },
      (err) => {
        render(info);
        oops(err);
      },
    );
  const openPage = () => api('openUpdatePage').catch(oops);

  function render(next) {
    info = next;
    if (bar) {
      bar.classList.toggle('hidden', !info.show);
      if (info.show) {
        bar.innerHTML = `<span>有新版本 <b>${esc(info.newer)}</b>（现在 ${esc(info.current)}）</span>
          <button class="btn small ghost" data-up="open">去下载</button>
          <button class="icon-btn" data-up="skip" title="这个版本不再提示" aria-label="这个版本不再提示">${MochiGit.icons.close}</button>`;
      }
    }
    if (box && box.isConnected) {
      const focused = box.contains(document.activeElement);
      box.innerHTML = `<div class="help">${info.newer ? `有新版本 <b>${esc(info.newer)}</b>，现在用的是 ${esc(info.current)}。` : `现在用的是 ${esc(info.current)}，没有更新的版本。`}</div>
        ${info.newer ? '<div class="row"><button class="btn small" data-up="open">去下载</button></div>' : ''}
        <label class="inline"><input type="checkbox" data-up="on" ${info.on ? 'checked' : ''}> 有新版本时，在主面板底部提示一句</label>
        <div class="help">只提示，不会自己下载或安装。点「去下载」在浏览器里打开下载页，装在原来的位置，账号、笔记和设置都保留。</div>`;
      if (focused) box.querySelector('[data-up=on]').focus(); // 用键盘切换的，焦点还在开关上
    }
  }

  function onClick(e) {
    const b = e.target.closest('[data-up]');
    if (!b) return;
    if (b.dataset.up === 'open') openPage();
    else if (b.dataset.up === 'skip') save({ skip: info.newer }, '好，下个新版本再提示你');
  }

  // 主面板打开时调一次：el 是底部工具栏上面那一行
  MochiGit.mountUpdateHint = function (el) {
    bar = el;
    bar.addEventListener('click', onClick);
    api('getUpdateHint').then(render, () => {});
    window.mochigit.onUpdateHint(render);
  };

  // 设置页「新版本」一节；不适用的版本（商店版、iPhone 网页版）返回 null
  MochiGit.updateHintBox = function () {
    if (!info || !info.can) return null;
    box = document.createElement('div');
    box.className = 'up-box';
    box.addEventListener('click', onClick);
    box.addEventListener('change', (e) => e.target.dataset.up === 'on' && save({ on: e.target.checked }, '已保存'));
    queueMicrotask(() => render(info)); // 等调用的人把它放进页面
    return box;
  };
})();
