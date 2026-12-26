// MochiGit · Author: LiuZeen
// 贴纸问答：要用户挑一个的时候不弹系统弹窗，每个选择是一张贴纸，点哪张就是哪个。两个地方用：
//   点主面板右上角 ×（close-ask.js）：最小化到托盘 / 退出
//   浏览器插件想连进来（pair.js，单独的小窗口）：不允许 / 允许
// 画按主题挑：萌猫是焦糖丁，它的眼睛一直看着鼠标（用键盘选的时候看着选中的那张），不正着瞪前面；看板娘主题是看板娘；经典只有线条图标。
// 键盘：一开始选中第一张，方向键换一张，Enter 确定，Esc 取消，Tab 只在这里面转。样式在 sticker-ask.css。
(function () {
  'use strict';
  const MochiGit = window.MochiGit;
  const { esc } = MochiGit;
  const LEAVE_MS = 280; // 收走的动画，不能更长

  const skin = () => document.documentElement.dataset.skin;
  // 同一个意思每个主题说法不一样：{ cat, girl, classic }
  MochiGit.bySkin = (by) => by[skin()] || by.classic;

  // 贴纸上的画：cat、girl 是返回 HTML 的函数，line 是 48×48 线条图标里面的内容
  function artHtml({ cat, girl, line }) {
    if (skin() === 'cat') return cat();
    if (skin() === 'girl' && MochiGit.girlClip) return girl();
    return `<svg class="ca-line" viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${line}</svg>`;
  }

  // 眼睛看向 (x, y)（窗口坐标）：黑眼珠总是贴着它正在看的那一侧
  function look(root, x, y) {
    for (const p of root.querySelectorAll('.ca-pupil')) {
      const m = p.parentNode.getScreenCTM();
      if (!m) continue;
      const t = new DOMPoint(x, y).matrixTransform(m.inverse());
      const { cx, cy, off } = p.dataset;
      const dx = t.x - cx;
      const dy = t.y - cy;
      const d = Math.hypot(dx, dy) || 1;
      p.style.transform = `translate(${(+cx + (dx / d) * off).toFixed(1)}px, ${(+cy + (dy / d) * off).toFixed(1)}px)`;
    }
  }
  const lookAt = (root, el) => {
    const r = el.getBoundingClientRect();
    look(root, r.left + r.width / 2, r.top + r.height / 2);
  };

  // title：最上面的问话。card：问话和贴纸中间的一块说明（HTML，可以没有）
  // choices：[{ id, name, lead, facts, art }]，一开始选中第一张；lead 是第一句说明，facts 是后面几句（没有就不写）
  // keep：最下面的勾选框 { name, note }（可以没有）
  // cancel：按 Esc、关掉算选了哪个。outside：点贴纸外面也算
  // ready()：现在接不接点击和 Enter（刚弹出来时先不接，免得用户正好在点别的）
  // leave：选了这张要朝一个方向收走 { id, toward: { x, y } }（长度 1）
  // 返回 { box, answer }：box 是已经弹出来的 <dialog>；answer 等用户选好，是 { choice, kept }（kept：勾选框勾了没有）
  MochiGit.stickerAsk = function ({ title, card = '', choices, keep = null, cancel, outside = true, ready = () => true, leave = null }) {
    const sticker = ({ id, name, lead, facts = [], art }) => `<button type="button" class="ca-sticker" data-choice="${id}" aria-labelledby="ca-n-${id}" aria-describedby="ca-${id}">
        <span class="ca-art">${artHtml(art)}</span>
        <span class="ca-text"><b id="ca-n-${id}">${esc(name)}</b><span class="ca-note" id="ca-${id}">${esc(lead)}${facts.length ? `<em>${facts.map(esc).join('<br>')}</em>` : ''}</span></span></button>`;
    const box = document.createElement('dialog');
    box.className = 'ca';
    box.setAttribute('aria-labelledby', 'ca-title');
    if (card) box.setAttribute('aria-describedby', 'ca-card');
    box.innerHTML = `<div class="ca-sheet">
        <h2 class="ca-title" id="ca-title">${esc(title)}</h2>
        ${card ? `<div class="ca-card" id="ca-card">${card}</div>` : ''}
        <div class="ca-pair">${choices.map(sticker).join('')}</div>
        ${keep ? `<label class="ca-keep"><input type="checkbox" data-remember><span>${esc(keep.name)}<small>${esc(keep.note)}</small></span></label>` : ''}
      </div>`;
    const stickers = [...box.querySelectorAll('.ca-sticker')];
    let on = null;
    const pick = (b) => {
      if (on === b) return;
      on = b;
      for (const x of stickers) x.classList.toggle('on', x === b);
      lookAt(box, b);
    };
    // 选中 = 焦点在上面。窗口不在最前面时 focus() 不发 focusin，所以自己再说一声
    const go = (b) => {
      b.focus({ preventScroll: true });
      pick(b);
    };

    let resolve;
    const answer = new Promise((r) => (resolve = r));
    let ended = false;
    function done(choice) {
      if (ended) return;
      ended = true;
      document.removeEventListener('keydown', onKey, true);
      const kept = choice !== cancel && !!keep && box.querySelector('[data-remember]').checked;
      const end = () => {
        resolve({ choice, kept });
        box.close();
        box.remove();
      };
      if (!leave || choice !== leave.id || MochiGit.reducedMotion()) return end();
      // 收走：选的那张朝那个方向滑出去，别的淡掉
      pick(stickers.find((b) => b.dataset.choice === choice));
      box.style.setProperty('--ca-x', leave.toward.x);
      box.style.setProperty('--ca-y', leave.toward.y);
      box.classList.add('is-leaving');
      setTimeout(end, LEAVE_MS);
    }
    const onKey = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopImmediatePropagation(); // 只关这一个，底下开着的「关于」等弹窗不跟着关
        return done(cancel);
      }
      const step = { ArrowUp: -1, ArrowLeft: -1, ArrowDown: 1, ArrowRight: 1 }[e.key];
      if (!step) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      go(stickers[Math.min(Math.max(stickers.indexOf(on) + step, 0), stickers.length - 1)]);
    };
    if (outside) MochiGit.onMaskClick(box, () => done(cancel));
    box.addEventListener('cancel', (e) => {
      e.preventDefault();
      done(cancel);
    });
    box.addEventListener('close', () => done(cancel)); // 不管怎么关掉的都要有个答复
    box.addEventListener('focusin', (e) => {
      const b = e.target.closest('.ca-sticker');
      if (b) pick(b);
    });
    box.addEventListener('pointermove', (e) => {
      const b = e.target.closest('.ca-sticker');
      if (b && on !== b) go(b); // 指到哪张就选中哪张，Enter 按的也是它
      look(box, e.clientX, e.clientY);
    });
    box.addEventListener('click', (e) => {
      const b = e.target.closest('.ca-sticker');
      if (b && ready()) done(b.dataset.choice);
    });
    document.body.appendChild(box);
    box.showModal();
    document.addEventListener('keydown', onKey, true);
    go(stickers[0]);
    return { box, answer };
  };
})();
