// MochiGit · Author: LiuZeen
// 快捷键一览：没在打字时按 ?，或者从菜单、快速跳转里打开。只列真有的（改了快捷键记得来改这里）。
(function () {
  'use strict';
  const MochiGit = window.MochiGit;
  const { esc } = MochiGit;
  const C = MochiGit.isMac ? '⌘' : 'Ctrl';
  const LIST = [
    ['哪里都能用', [[[C, 'K'], '快速跳转：仓库、收藏、笔记、命令、GitHub 网址'], [[C, 'F'], '在这一页里查找，Enter 下一个'], [[C, '+'], '界面放大'], [[C, '−'], '界面缩小'], [[C, '0'], '界面回到标准大小'], [['F5'], '重新载入窗口'], [['Esc'], '收起、返回'], [['?'], '看这张表']]],
    ['主面板', [[['↑', '↓'], '在列表里移动'], [['Enter'], '打开选中的'], [['右键'], '置顶、备注、移到分组、多选']]],
    ['仓库窗口', [[[C, 'P'], '按名字找文件；没有对得上的，再按 Enter 在代码里搜'], [[C, 'Enter'], '发送回复、发言'], [[C, '点链接'], '去浏览器打开'], [[C, 'S'], '保存笔记']]],
    ['阅读窗口', [[[C, 'Tab'], '下一份'], [[C, 'W'], '关掉这一份'], [['F3'], '查找下一处']]],
    ['看图', [[['←', '→'], '上一张、下一张'], [['+', '−'], '放大、缩小（滚轮也行）'], [['0'], '适合窗口']]],
  ];
  let mask = null;
  MochiGit.showShortcuts = function () {
    if (mask) return;
    const back = document.activeElement;
    mask = document.createElement('div');
    mask.className = 'modal-mask';
    mask.innerHTML = `<div class="modal keys" role="dialog" aria-modal="true" aria-label="快捷键"><div class="modal-title">快捷键</div><div class="modal-body keys-body">${LIST.map(([t, rows]) => `<section><h4>${t}</h4>${rows.map(([k, w]) => `<div class="key-row"><span>${k.map((x) => `<kbd>${esc(x)}</kbd>`).join(k[0] === C || k.length < 2 ? '' : ' ')}</span><em>${esc(w)}</em></div>`).join('')}</section>`).join('')}</div><div class="modal-foot"><button class="btn primary" data-k>知道了</button></div></div>`;
    const close = () => {
      if (!mask) return;
      mask.remove();
      mask = null;
      document.removeEventListener('keydown', onKey, true);
      if (back && back.isConnected) back.focus({ preventScroll: true });
    };
    const onKey = (e) => {
      if (e.key !== 'Escape' && e.key !== '?') return;
      e.preventDefault();
      e.stopPropagation();
      close();
    };
    MochiGit.onMaskClick(mask, close);
    mask.addEventListener('click', (e) => e.target.closest('[data-k]') && close());
    document.addEventListener('keydown', onKey, true);
    document.body.append(mask);
    mask.querySelector('[data-k]').focus();
  };
  document.addEventListener('keydown', (e) => {
    if (e.key !== '?' || e.ctrlKey || e.metaKey || e.altKey || e.isComposing || MochiGit.isMobile) return;
    if (e.target.matches && e.target.matches('input, textarea, select, [contenteditable]')) return;
    if (document.querySelector('.modal-mask, .qk-mask, .iv')) return;
    e.preventDefault();
    MochiGit.showShortcuts();
  });
})();
