// MochiGit · Author: LiuZeen
// 排好版的内容（README、讨论、发布说明、AI 回答、笔记）里的两样小东西：代码块右上角的「复制」，图片点开放大看。
(function () {
  'use strict';
  const MochiGit = window.MochiGit;
  const { icons, esc } = MochiGit;

  // ---------- 代码块：复制 ----------
  // 整页只有一个按钮，鼠标移到哪个代码块就放到哪个的右上角：不往正文里加东西，查找、翻译、选中复制都不受影响
  const PRE = '.md pre, .nb-code pre';
  let btn = null;
  let pre = null;
  let leave = 0;

  // 「$ npm i」这种带提示符的：只复制命令，去掉提示符，下面打印出来的结果不要
  MochiGit.codeToCopy = function (text) {
    const lines = String(text).replace(/\r/g, '').replace(/\n+$/, '').split('\n');
    if (!/^\s*\$ /.test(lines.find((l) => l.trim()) || '')) return lines.join('\n');
    const out = [];
    let more = false; // 上一行以 \ 结尾，这一行接着它
    for (const l of lines) {
      const cmd = /^\s*\$ (.*)$/.exec(l);
      if (cmd) out.push(cmd[1]);
      else if (more) out.push(l);
      else continue;
      more = /\\\s*$/.test(l);
    }
    return out.join('\n');
  };

  function hide() {
    clearTimeout(leave);
    if (btn) btn.classList.remove('on');
    pre = null;
  }
  function place() {
    if (!pre || !pre.isConnected) return hide();
    const r = pre.getBoundingClientRect();
    const box = pre.closest('.scroll, .ai-list, .dt-body, .chat-list, #file-view, #subpage') || document.documentElement;
    const area = box.getBoundingClientRect();
    if (r.bottom < area.top + 30 || r.top > area.bottom - 20) return hide();
    btn.style.top = Math.max(r.top, area.top) + 6 + 'px';
    btn.style.left = Math.min(r.right, innerWidth) - 34 + 'px';
  }
  function show(el) {
    clearTimeout(leave);
    if (!btn) {
      btn = document.createElement('button');
      btn.className = 'pre-copy';
      btn.title = '复制';
      btn.setAttribute('aria-label', '复制代码');
      btn.innerHTML = icons.copy;
      btn.addEventListener('mouseenter', () => clearTimeout(leave));
      btn.addEventListener('mouseleave', hide);
      btn.addEventListener('mousedown', (e) => e.preventDefault()); // 不抢焦点，不清掉选中的字
      btn.addEventListener('click', async () => {
        const text = pre && MochiGit.codeToCopy((pre.querySelector('code') || pre).textContent);
        if (!text) return;
        try {
          await MochiGit.api('copyText', text);
          btn.innerHTML = icons.check;
          btn.classList.add('ok');
          setTimeout(() => {
            btn.innerHTML = icons.copy;
            btn.classList.remove('ok');
          }, 1200);
        } catch (err) {
          MochiGit.toast(MochiGit.errorText(err), true);
        }
      });
      document.body.append(btn);
    }
    pre = el;
    btn.classList.add('on');
    place();
  }
  document.addEventListener('mouseover', (e) => {
    const el = e.target.closest && e.target.closest(PRE);
    if (el) return el !== pre || !btn.classList.contains('on') ? show(el) : clearTimeout(leave);
    if (pre && e.target !== btn && !btn.contains(e.target)) {
      clearTimeout(leave);
      leave = setTimeout(hide, 180);
    }
    const img = e.target.closest && e.target.closest(IMG);
    if (img && !img.classList.contains('zoomable') && canZoom(img)) img.classList.add('zoomable');
  });
  document.addEventListener('scroll', () => pre && place(), true);
  window.addEventListener('resize', hide);
  // 手机上没有「移上去」：点一下代码块就出现，过一会儿收起来
  if (MochiGit.isMobile) {
    document.addEventListener('click', (e) => {
      const el = e.target.closest(PRE);
      if (!el) return;
      show(el);
      leave = setTimeout(hide, 4000);
    });
  }

  // ---------- 图片：点开放大 ----------
  const IMG = '.md img, .file-img img';
  const IMG_URL = /\.(png|jpe?g|gif|webp|svg|avif|bmp)$/i;
  const IMG_HOST = /^(camo|raw|user-images|private-user-images|avatars|repository-images)\.githubusercontent\.com$/i;

  // 徽章、表情那种小图不放大；外面包着链接的，链接就是图片自己才放大，指向别处的照旧跳过去
  function canZoom(img) {
    const r = img.getBoundingClientRect();
    if (r.width < 64 || r.height < 48 || !img.complete || !img.src) return false;
    const a = img.closest('a[href]');
    if (!a) return true;
    if (a.href === img.src || a.href === img.dataset.canonicalSrc) return true;
    try {
      const u = new URL(a.href);
      return /^https?:$/.test(u.protocol) && (IMG_URL.test(u.pathname) || IMG_HOST.test(u.hostname) || /^\/user-attachments\/assets\//.test(u.pathname));
    } catch {
      return false;
    }
  }

  let box = null;
  function open(img) {
    const list = [...(img.closest('.md, .file-img') || document).querySelectorAll('img')].filter((x) => x === img || canZoom(x));
    let at = list.indexOf(img);
    const back = document.activeElement;
    box = document.createElement('div');
    box.className = 'iv';
    box.tabIndex = -1;
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-modal', 'true');
    box.setAttribute('aria-label', '看图');
    const key = (k, t, icon) => `<button data-iv="${k}" title="${t}" aria-label="${t}">${icon}</button>`;
    box.innerHTML = `<div class="iv-stage"><img alt="" draggable="false"></div><div class="iv-cap"></div>
      <div class="iv-bar">${list.length > 1 ? key('prev', '上一张（←）', icons.back) + '<span class="iv-n"></span>' + key('next', '下一张（→）', icons.chevronRight) + '<i></i>' : ''}${key('out', '缩小（−）', '−')}<button class="iv-pct" data-iv="fit" title="适合窗口（0）"></button>${key('in', '放大（+）', '+')}<i></i>${key('web', '在浏览器打开', icons.external)}${key('close', '关掉（Esc）', icons.close)}</div>`;
    const pic = box.querySelector('img');
    const stage = box.querySelector('.iv-stage');
    let [w, h, s, x, y] = [0, 0, 1, 0, 0];
    const fit = () => Math.min(1, (stage.clientWidth - 48) / w, (stage.clientHeight - 96) / h);
    const draw = () => {
      pic.style.transform = `translate(${x}px, ${y}px) scale(${s})`;
      box.querySelector('.iv-pct').textContent = Math.round(s * 100) + '%';
      stage.classList.toggle('grab', w * s > stage.clientWidth || h * s > stage.clientHeight);
    };
    const center = (k) => {
      s = k;
      x = (stage.clientWidth - w * s) / 2;
      y = (stage.clientHeight - h * s) / 2 - (h * s < stage.clientHeight - 80 ? 14 : 0);
      draw();
    };
    // 以某一点为中心缩放：那一点下面的内容不动
    const zoom = (k, px = stage.clientWidth / 2, py = stage.clientHeight / 2) => {
      const next = Math.min(12, Math.max(Math.min(0.1, fit()), k));
      x = px - ((px - x) * next) / s;
      y = py - ((py - y) * next) / s;
      s = next;
      draw();
    };
    const size = () => {
      const src = list[at];
      // 没写大小的 SVG：按页面上的大小放大三倍来画，不会糊
      const r = src.getBoundingClientRect();
      const vector = /\.svg($|[?#])|^data:image\/svg/i.test(src.src) || !src.naturalWidth;
      [w, h] = vector && r.width ? [Math.max(src.naturalWidth || 0, r.width * 3), Math.max(src.naturalHeight || 0, r.height * 3)] : [src.naturalWidth, src.naturalHeight];
      pic.style.width = w + 'px';
      pic.style.height = h + 'px';
      center(fit());
    };
    const go = (i) => {
      at = (i + list.length) % list.length;
      pic.src = list[at].currentSrc || list[at].src;
      pic.alt = list[at].alt;
      pic.classList.toggle('solid', !!list[at].closest('.mmd')); // 流程图是透明底，字的颜色跟着主题：垫上主题的底色才看得清
      const n = box.querySelector('.iv-n');
      if (n) n.textContent = `${at + 1} / ${list.length}`;
      const cap = list[at].title || list[at].alt || '';
      box.querySelector('.iv-cap').textContent = cap.length > 160 ? cap.slice(0, 160) + '…' : cap;
      size();
    };
    const webUrl = () => {
      const a = list[at].closest('a[href]');
      const u = (a && a.href) || list[at].dataset.canonicalSrc || list[at].src;
      return /^https?:/.test(u) ? u : '';
    };
    const close = () => {
      if (!box) return;
      box.remove();
      box = null;
      document.removeEventListener('keydown', onKey, true);
      window.removeEventListener('resize', onSize);
      if (back && back.isConnected) back.focus({ preventScroll: true });
    };
    const act = (k) => {
      if (k === 'close') close();
      else if (k === 'prev') go(at - 1);
      else if (k === 'next') go(at + 1);
      else if (k === 'in') zoom(s * 1.4);
      else if (k === 'out') zoom(s / 1.4);
      else if (k === 'fit') center(Math.abs(s - fit()) < 0.005 ? 1 : fit());
      else if (k === 'web') webUrl() ? MochiGit.openExternal(webUrl()) : MochiGit.toast('这张图没有网址');
    };
    const KEYS = { Escape: 'close', ArrowLeft: 'prev', ArrowRight: 'next', '+': 'in', '=': 'in', '-': 'out', 0: 'fit' };
    const onKey = (e) => {
      const k = KEYS[e.key];
      if (e.key === 'Tab') return;
      e.stopPropagation();
      if (!k || e.ctrlKey || e.metaKey || e.altKey) return;
      e.preventDefault();
      if ((k !== 'prev' && k !== 'next') || list.length > 1) act(k);
    };
    const onSize = () => center(fit());
    box.addEventListener('click', (e) => {
      const b = e.target.closest('[data-iv]');
      if (b) act(b.dataset.iv);
    });
    stage.addEventListener('wheel', (e) => {
      e.preventDefault();
      const r = stage.getBoundingClientRect();
      zoom(s * Math.exp(-e.deltaY * (e.deltaMode ? 0.05 : 0.0016)), e.clientX - r.left, e.clientY - r.top);
    }, { passive: false });
    // 按住拖；两根手指捏合；没拖动的点一下：点在图外面就关掉
    const fingers = new Map();
    let moved = 0;
    let gap = 0;
    stage.addEventListener('pointerdown', (e) => {
      if (e.button) return;
      stage.setPointerCapture(e.pointerId);
      if (!fingers.size) moved = 0;
      fingers.set(e.pointerId, [e.clientX, e.clientY]);
      gap = 0;
    });
    stage.addEventListener('pointermove', (e) => {
      const p = fingers.get(e.pointerId);
      if (!p) return;
      const [dx, dy] = [e.clientX - p[0], e.clientY - p[1]];
      fingers.set(e.pointerId, [e.clientX, e.clientY]);
      moved += Math.abs(dx) + Math.abs(dy);
      if (fingers.size === 1) {
        x += dx;
        y += dy;
        return draw();
      }
      const [a, b] = [...fingers.values()];
      const now = Math.hypot(a[0] - b[0], a[1] - b[1]);
      const r = stage.getBoundingClientRect();
      if (gap) zoom((s * now) / gap, (a[0] + b[0]) / 2 - r.left, (a[1] + b[1]) / 2 - r.top);
      gap = now;
    });
    const up = (e) => {
      fingers.delete(e.pointerId);
      gap = 0;
      if (e.type !== 'pointerup' || fingers.size || moved > 6) return;
      const r = pic.getBoundingClientRect();
      if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) close();
    };
    stage.addEventListener('pointerup', up);
    stage.addEventListener('pointercancel', up);
    stage.addEventListener('dblclick', (e) => {
      const r = stage.getBoundingClientRect();
      if (Math.abs(s - fit()) < 0.005) zoom(fit() < 1 ? 1 : 2, e.clientX - r.left, e.clientY - r.top);
      else center(fit());
    });
    document.addEventListener('keydown', onKey, true);
    window.addEventListener('resize', onSize);
    hide();
    document.body.append(box);
    go(at);
    box.focus({ preventScroll: true });
  }
  document.addEventListener(
    'click',
    (e) => {
      const img = !box && !e.button && !e.ctrlKey && !e.metaKey && e.target.closest && e.target.closest(IMG);
      if (!img || !canZoom(img)) return;
      e.preventDefault();
      e.stopPropagation();
      open(img);
    },
    true
  );
})();
