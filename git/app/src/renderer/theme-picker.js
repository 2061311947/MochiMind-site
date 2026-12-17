// MochiGit · Author: LiuZeen
// 外观设置面板：主题选择卡片（每个主题一张，里面是浅色 / 深色两张小预览）+ 深浅色分段按钮 + 「减少动画」开关。
// 主面板「设置」和登录窗口的 ⚙ 弹层都用它。主题和深浅色是两个独立的维度：卡片只换主题，分段按钮只换深浅色。
// 小预览用 common.css 里的 .tok-* 类在局部套上那个主题的令牌，所以不管当前是什么主题，预览都是那个主题真实的颜色。
(function () {
  'use strict';
  const MochiGit = (window.MochiGit = window.MochiGit || {});

  const SKINS = [
    // 萌猫是默认主题，排第一个
    { id: 'cat', name: '萌猫', sub: '焦糖丁陪你逛', modes: [['tok-classic tok-cat tok-cat-light', '奶茶'], ['tok-classic tok-dark tok-cat tok-cat-dark', '夜巡']] },
    // 看板娘：配色和萌猫一样，插画换成三位看板娘（girls.js）
    { id: 'girl', name: '看板娘', sub: '三位看板娘各管一块', modes: [['tok-classic tok-cat tok-cat-light', '奶茶'], ['tok-classic tok-dark tok-cat tok-cat-dark', '夜巡']] },
    { id: 'classic', name: '经典简约', sub: '靛蓝 · 克制', modes: [['tok-classic', '浅色'], ['tok-classic tok-dark', '深色']] },
  ];
  const MODES = [
    ['system', '跟随系统', 'monitor'],
    ['light', '浅色', 'sun'],
    ['dark', '深色', 'moon'],
  ];

  // 一张缩小的主面板：横幅 + 两行列表（头像、两条字、未读胶囊）+ 一个主按钮；横幅角落放那个主题的主角（萌猫是焦糖丁的头，看板娘是焦糖丁看板娘的头像）
  function mini(tok, skin) {
    const art = skin === 'cat' && MochiGit.catFace ? MochiGit.catFace() : skin === 'girl' && MochiGit.girlFace ? MochiGit.girlFace() : '';
    const face = art ? `<span class="tpm-cat">${art}</span>` : '';
    return `<span class="tp-mini ${tok}" aria-hidden="true">
      <span class="tpm-banner"><span class="tpm-me"></span><span class="tpm-name"></span>${face}</span>
      <span class="tpm-row"><span class="tpm-av"></span><span class="tpm-lines"><i></i><i></i></span><span class="tpm-new">+3</span></span>
      <span class="tpm-row"><span class="tpm-av b"></span><span class="tpm-lines"><i></i><i></i></span></span>
      <span class="tpm-btn"></span>
    </span>`;
  }

  // opts.compact：登录窗口的小弹层（不带图标、说明短一点）
  MochiGit.themePicker = function (opts = {}) {
    const el = document.createElement('div');
    el.className = 'tp' + (opts.compact ? ' compact' : '');
    const icons = MochiGit.icons || {};
    el.innerHTML = `
      <div class="tp-cards" role="radiogroup" aria-label="主题">
        ${SKINS.map(
          (s) => `<button type="button" class="tp-card" data-skin="${s.id}" role="radio" aria-checked="false" title="${s.name}主题">
            <span class="tp-shots">${s.modes.map(([tok, cap]) => `<span class="tp-shot">${mini(tok, s.id)}<span class="tp-cap">${cap}</span></span>`).join('')}</span>
            <span class="tp-name">${s.name}</span><span class="tp-sub">${s.sub}</span>
          </button>`
        ).join('')}
      </div>
      <div class="tp-seg" role="radiogroup" aria-label="深浅色">
        ${MODES.map(([id, label, ic]) => `<button type="button" data-mode="${id}" role="radio" aria-checked="false">${!opts.compact && icons[ic] ? icons[ic] : ''}${label}</button>`).join('')}
      </div>
      <label class="tp-motion"><input type="checkbox" data-motion> 减少动画<span class="tp-help">${opts.compact ? '' : '关掉过渡、萌猫的小动作和看板娘的动画（系统开了「减少动态效果」时也会自动关）'}</span></label>`;

    function mark(a) {
      el.querySelectorAll('.tp-card').forEach((b) => {
        const on = b.dataset.skin === a.skin;
        b.classList.toggle('on', on);
        b.setAttribute('aria-checked', String(on));
      });
      el.querySelectorAll('.tp-seg [data-mode]').forEach((b) => {
        const on = b.dataset.mode === a.theme;
        b.classList.toggle('on', on);
        b.setAttribute('aria-checked', String(on));
      });
      el.querySelector('[data-motion]').checked = !!a.reduceMotion;
      // 单选组的 roving tabindex：每组只有选中项是 Tab 停靠点，组内用方向键切换
      el.querySelectorAll('[role="radiogroup"]').forEach((g) => {
        const items = [...g.querySelectorAll('[role="radio"]')];
        const sel = items.find((b) => b.getAttribute('aria-checked') === 'true') || items[0];
        items.forEach((b) => (b.tabIndex = b === sel ? 0 : -1));
      });
    }
    async function save(patch) {
      mark(Object.assign(MochiGit.appearance ? MochiGit.appearance() : {}, patch)); // 先把选中状态换过去，手感不卡
      try {
        mark(await MochiGit.setAppearance(patch));
      } catch (err) {
        MochiGit.toast(MochiGit.errorText(err), true);
        mark(await MochiGit.getAppearance());
      }
    }
    el.addEventListener('click', (e) => {
      // 只认卡片自己的 data-skin（<html> 上也挂着 data-skin，closest 不能只按属性找）
      const card = e.target.closest('.tp-card');
      if (card && el.contains(card)) return save({ skin: card.dataset.skin });
      const mode = e.target.closest('.tp-seg [data-mode]');
      if (mode && el.contains(mode)) save({ theme: mode.dataset.mode });
    });
    // 方向键在组内移动焦点并选中（和系统单选按钮一样），Home / End 跳到头尾
    el.addEventListener('keydown', (e) => {
      const cur = e.target.closest('[role="radio"]');
      const group = cur && cur.closest('[role="radiogroup"]');
      if (!group || !el.contains(group)) return;
      const items = [...group.querySelectorAll('[role="radio"]')];
      const i = items.indexOf(cur);
      let next = -1;
      if (e.key === 'ArrowRight' || e.key === 'ArrowDown') next = (i + 1) % items.length;
      else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') next = (i - 1 + items.length) % items.length;
      else if (e.key === 'Home') next = 0;
      else if (e.key === 'End') next = items.length - 1;
      if (next < 0) return;
      e.preventDefault();
      items[next].focus();
      items[next].click();
    });
    el.querySelector('[data-motion]').addEventListener('change', (e) => save({ reduceMotion: e.target.checked }));
    // 别的窗口改了外观（主进程广播过来）也跟着更新选中状态
    const onChange = (e) => {
      if (!el.isConnected) return window.removeEventListener('mochigit:appearance', onChange);
      mark(e.detail);
    };
    window.addEventListener('mochigit:appearance', onChange);
    if (MochiGit.appearance) mark(MochiGit.appearance());
    MochiGit.getAppearance().then(mark);
    return el;
  };
})();
