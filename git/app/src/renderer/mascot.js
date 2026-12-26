// MochiGit · Author: LiuZeen
// 萌猫主题的主角：原创暹罗猫「焦糖丁」（2026-12 重画，用户亲自选定的形象，造型、比例、配色、画法不要改）：
//   粗粗的手绘黑蜡笔线 + 平涂：燕麦奶色的身体，耳朵、爪子、尾巴和脸中间一团是可可色；大圆脑袋、小短豆身子；
//   眼睛是关键：黑眼珠很大，永远偏向它正在看的东西，另一侧露出一弯天蓝。**不要让它正着瞪前面**（用户说那样「空洞」）；
//   每个动作都在忙一件事，多半和那颗黄星星有关。
// 图在 assets/cat/：每个姿势拆成几层透明 webp（身体、尾巴、手臂、漂着的东西、闭眼），由 scripts/cat/build.py 从原稿生成，坐标表就是下面的 ART。
// 平时看到的就是原画；眨眼时盖上「闭眼」那层，瞟一眼时盖上两只矢量眼睛让黑眼珠挪过去再挪回来，尾巴和手臂绕着根部转。
// 只有 data-skin="cat" 时才生成和显示：页面里都走 MochiGit.mascotSlot，看板娘主题下换成 girls.js 的三位看板娘，经典主题下只留一个空占位，随机小动作的定时器也停掉（见下面的插槽和 syncLoops）。
// 另外放几个小动效工具：随机小动作、加星迸星星、未读数弹一下、分段按钮的滑块。
(function () {
  'use strict';
  const MochiGit = (window.MochiGit = window.MochiGit || {});
  const BASE = '../../assets/cat/'; // 相对 src/renderer/*.html

  const INK = '#0b0908'; // 黑蜡笔线
  const C = { cocoa: '#a48573', cream: '#f6ebe0', sky: '#b4d8ec' };

  // 同一页面里会有好几只猫，裁剪用的 id 每张图单独编号，不会互相串
  let seq = 0;

  // ---------- 每个姿势的坐标（原稿像素；scripts/cat/build.py 打印出来的，重新生成图片后整段换掉） ----------
  // w h：画布；base / tail / arm / float / lids：那一层图的 [x, y, 宽, 高]；tp / ap：尾巴 / 手臂绕哪个点转；td / ad：往哪边转；
  // sky：那张原稿上眼睛的蓝；eyes：每只眼 [圈中心 x, y, 横半径, 竖半径, 倾斜角, 线宽, 黑眼珠 x, y, 半径, 黑眼珠离圈中心多远]
  const ART = {
    wave: { w: 526, h: 579, sky: '#b5d9eb', tail: [0, 304, 145, 230], arm: [400, 242, 126, 157], base: [18, 0, 456, 579], lids: [90, 116, 314, 216], eyes: [[163.3, 258.1, 54.1, 55.4, 55.9, 9.8, 180.7, 228.5, 40, 34.3], [332.9, 186.4, 52.9, 53.1, 21.7, 9, 348.9, 157.8, 39, 32.8]], tp: [138, 505], td: 1, ap: [416, 350], ad: -1 },
    chat: { w: 631, h: 652, sky: '#b3d7e9', float: [360, 0, 271, 295], tail: [0, 414, 132, 212], arm: [363, 354, 111, 130], base: [32, 103, 403, 549], lids: [113, 226, 267, 184], eyes: [[178.7, 342.2, 48.6, 49.4, 19.9, 8.2, 192, 322.6, 35.3, 23.7], [319.5, 288.4, 42.3, 45.6, 155.7, 8, 327.7, 268.2, 32.6, 21.8]], tp: [124, 600], td: 1, ap: [384, 448], ad: -1 },
    reach: { w: 570, h: 697, sky: '#b4d8ec', float: [0, 0, 145, 146], tail: [415, 374, 155, 176], base: [61, 46, 450, 651], lids: [146, 138, 255, 182], eyes: [[200.8, 198.2, 32.6, 47.2, 33.9, 8.5, 197.5, 169.7, 32.4, 28.7], [332, 252, 49.4, 50.6, 100.4, 8.5, 319.5, 222.5, 37.6, 32]], tp: [421, 510], td: -1 },
    play: { w: 720, h: 500, sky: '#b6d9ec', tail: [540, 238, 180, 214], base: [0, 0, 586, 500], lids: [106, 95, 255, 225], eyes: [[175.8, 249.4, 51.6, 53.1, 47.2, 8.5, 188.3, 230.2, 40.2, 23], [297, 157.2, 42.5, 48.1, 130.6, 9.1, 306.7, 136.6, 37.9, 22.8]], tp: [556, 425], td: -1 },
    stare: { w: 684, h: 426, sky: '#b4daec', base: [0, 0, 684, 426], lids: [323, 132, 308, 158], eyes: [[398.6, 214.7, 55.9, 57.1, 82, 10.3, 414.5, 243.3, 42, 32.8], [562.4, 203.6, 50, 54, 3, 9.8, 556.1, 228.2, 35.5, 25.4]] },
    hug: { w: 595, h: 650, sky: '#b2d7eb', tail: [467, 358, 128, 214], base: [0, 0, 556, 650], lids: [192, 135, 315, 168], eyes: [[262.6, 200.6, 48.2, 53.5, 97.9, 9.1, 299.5, 214.1, 37.8, 39.3], [435.1, 235.7, 48.2, 53.4, 98.5, 9.4, 473.4, 246.4, 39.5, 39.8]], tp: [472, 545], td: -1 },
    box: { w: 528, h: 551, sky: '#b4daec', base: [0, 0, 528, 551], lids: [70, 151, 308, 151], eyes: [[136.3, 217.6, 47.8, 49.8, 38.5, 9.2, 171.6, 223.3, 36.5, 35.7], [305, 231.5, 51.8, 54, 78, 9.4, 341.3, 233, 38.3, 36.3]], head: [44, 0, 386, 351], front: [0, 270, 528, 281], pawl: [75, 305, 92, 75], pawr: [221, 315, 93, 76] },
    sulk: { w: 494, h: 504, sky: '#b5d9eb', tail: [342, 258, 151, 156], base: [0, 0, 448, 504], lids: [60, 76, 312, 132], eyes: [[126.4, 142.8, 45.1, 49, 80, 9.2, 158.3, 142.9, 35.7, 31.9], [302.2, 141.7, 48, 51.3, 89.6, 9.4, 331.5, 139.1, 35.2, 29.5]], tp: [346, 388], td: -1 },
    sneak: { w: 508, h: 597, sky: '#b5daed', tail: [0, 320, 181, 188], base: [93, 0, 415, 597], lids: [209, 121, 280, 172], eyes: [[279.3, 221.9, 52.2, 52.8, 103.6, 9.2, 247.4, 220.2, 42.6, 32], [431.3, 188.2, 38.9, 50.2, 167.2, 8.9, 400.9, 194.3, 39.4, 31]], tp: [174, 455], td: 1 },
    search: { w: 630, h: 610, tail: [0, 275, 135, 210], base: [116, 0, 514, 610], lids: [257, 188, 144, 143], tp: [130, 455], td: 1 },
    book: { w: 576, h: 605, sky: '#b3d7e9', tail: [0, 311, 122, 192], base: [79, 0, 497, 605], lids: [138, 164, 295, 153], eyes: [[206.4, 248.9, 50.5, 51.1, 84.1, 8.1, 221.1, 271.7, 35.1, 27.1], [366.6, 229.1, 47.8, 48.3, 4.2, 8.2, 359.5, 256.5, 34.4, 28.3]], tp: [118, 478], td: 1 },
    write: { w: 620, h: 547, sky: '#b7d8ea', tail: [0, 255, 106, 224], base: [15, 0, 605, 547], lids: [147, 169, 303, 149], eyes: [[219.7, 245.1, 54.9, 55.6, 102.6, 8.9, 237.3, 269.6, 40.4, 30.2], [383.8, 238.8, 48, 52.6, 3.3, 8.2, 385.9, 262.4, 36.3, 23.7]], tp: [90, 470], td: 1 },
    peek: { w: 647, h: 417, sky: '#b5d6e9', base: [0, 0, 647, 417], lids: [157, 165, 341, 167], eyes: [[232.1, 256.5, 56.7, 57.8, 72.3, 8.5, 269.1, 257.8, 39, 37.1], [422.2, 238.2, 56, 57.2, 90.2, 8.5, 456, 239.2, 37.9, 33.9]] },
    bust: { w: 507, h: 484, sky: '#b4d6e8', arm: [354, 198, 153, 227], base: [0, 0, 458, 484], lids: [62, 147, 320, 193], eyes: [[134.8, 267.2, 54.2, 55.4, 64.2, 8.5, 155.7, 251.2, 38.2, 26.3], [309.2, 217.4, 53.6, 54.2, 86, 8.2, 327.9, 200, 38, 25.5]], ap: [398, 384], ad: -1 },
    face: { w: 515, h: 500, base: [0, 0, 515, 500] },
  };

  const layer = (name, part, r, cls) => `<image${cls ? ` class="${cls}"` : ''} href="${BASE}${name}${part === 'base' ? '' : '-' + part}.webp" x="${r[0]}" y="${r[1]}" width="${r[2]}" height="${r[3]}"/>`;
  // 能动的部件：绕 (x,y) 转。外面先平移到转轴，CSS 的 transform 只作用在中间那层（transform-origin 默认是 0 0）；--d 是往哪边转
  const pivot = ([x, y], dir, cls, inner) => `<g transform="translate(${x} ${y})"><g class="${cls}" style="--d:${dir}"><g transform="translate(${-x} ${-y})">${inner}</g></g></g>`;

  // 瞟一眼：平时藏着的两只矢量眼睛，和原画上的眼睛严丝合缝；动的时候黑眼珠从正在看的地方挪到另一边，停一下再挪回来
  function lookEyes(id, eyes, sky) {
    const dx = eyes.reduce((n, e) => n + e[6] - e[0], 0);
    const dy = eyes.reduce((n, e) => n + e[7] - e[1], 0) / eyes.reduce((n, e) => n + e[9], 0);
    const side = dx >= 0 ? -1 : 1;
    // 往上看的改成往斜下瞟，往下看的改成抬眼瞟，往旁边看的改成看另一边
    const [tx, ty] = dy < -0.35 ? [side * 0.96, 0.28] : dy > 0.35 ? [side * 0.9, -0.44] : [side, 0.06];
    return `<g class="m-look" opacity="0">` + eyes.map(([cx, cy, rx, ry, ang, w, px, py, r, off], i) => {
      const at = `cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" transform="rotate(${ang} ${cx} ${cy})"`;
      const mx = (cx + tx * off - px).toFixed(1), my = (cy + ty * off - py).toFixed(1);
      return `<clipPath id="${id}e${i}"><ellipse ${at}/></clipPath><ellipse ${at} fill="${sky}"/><g clip-path="url(#${id}e${i})"><circle class="m-pupil" style="--x:${mx}px;--y:${my}px" cx="${px}" cy="${py}" r="${r}" fill="${INK}"/></g>` +
        `<ellipse ${at} fill="none" stroke="${INK}" stroke-width="${w}"/>`;
    }).join('') + `</g>`;
  }

  // 给要自己搭画面的地方用（贴纸问答：close-ask.js、pair.js）：图层、尾巴、手臂，还有盖在原画眼睛上、黑眼珠能一直转的矢量眼睛
  MochiGit.catArt = {
    ART,
    layer,
    tail: (name) => pivot(ART[name].tp, ART[name].td, 'm-tail', layer(name, 'tail', ART[name].tail)),
    arm: (name) => pivot(ART[name].ap, ART[name].ad, 'm-wave', layer(name, 'arm', ART[name].arm)),
  };
  MochiGit.catEyes = function (name) {
    const id = 'gm' + ++seq;
    return ART[name].eyes.map(([cx, cy, rx, ry, ang, w, px, py, r, off], i) => {
      const at = `cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" transform="rotate(${ang} ${cx} ${cy})"`;
      return `<clipPath id="${id}e${i}"><ellipse ${at}/></clipPath><ellipse ${at} fill="${ART[name].sky || C.sky}"/><g clip-path="url(#${id}e${i})"><circle class="ca-pupil" data-cx="${cx}" data-cy="${cy}" data-off="${off}" style="transform:translate(${px}px,${py}px)" r="${r}" fill="${INK}"/></g>` +
        `<ellipse ${at} fill="none" stroke="${INK}" stroke-width="${w}"/>`;
    }).join('');
  };

  // 同一张图裁成别的样子：avatar 是 AI 头像（方的，四周留边，圆角底板切不到耳尖）
  const VIEWS = { avatar: { art: 'face', vb: '-30 -42 575 575' } };

  // pose：ART 里的姿势名或 VIEWS 里的；opts.idle：偶尔做的小动作（'blink look wave tail' 里挑）；opts.flip：左右翻过来；opts.cls：额外的类
  MochiGit.mascot = function (pose, opts = {}) {
    const view = VIEWS[pose];
    const name = view ? pose : ART[pose] ? pose : 'wave';
    const art = view ? view.art : name;
    const a = ART[art];
    const id = 'gm' + ++seq;
    const word = (v) => String(v).replace(/[^\w -]/g, ''); // 参数会存进 data-mo 再读回来，只留字母数字
    const idle = opts.idle ? ` data-idle="${word(opts.idle)}"` : '';
    const body = (a.tail ? pivot(a.tp, a.td, 'm-tail', layer(art, 'tail', a.tail)) : '') + layer(art, 'base', a.base) +
      (a.lids ? layer(art, 'lids', a.lids, 'm-lids') : '') + (a.eyes && opts.idle ? lookEyes(id, a.eyes, a.sky || C.sky) : '') +
      (a.arm ? pivot(a.ap, a.ad, 'm-wave', layer(art, 'arm', a.arm)) : '') + (a.float ? layer(art, 'float', a.float, 'm-float') : '');
    return `<svg class="mascot m-${name}${opts.cls ? ' ' + word(opts.cls) : ''}" viewBox="${view ? view.vb : `0 0 ${a.w} ${a.h}`}" aria-hidden="true" focusable="false"${idle}>` +
      (opts.flip ? `<g transform="translate(${a.w} 0) scale(-1 1)">${body}</g>` : body) + `</svg>`;
  };

  // 主题卡片里的小预览：焦糖丁的头（不管当前是什么主题都要画，所以不走下面的插槽）
  MochiGit.catFace = function () {
    return MochiGit.mascot('face');
  };

  // ---------- 插槽：萌猫主题画焦糖丁，看板娘主题画看板娘，经典主题只留占位 ----------
  // 页面里放插画的地方都调 MochiGit.mascotSlot：萌猫主题下直接给 SVG，看板娘主题下给 girls.js 的 <span class="girl">，经典主题下只放一个空的 <i hidden> 占位。
  // 不管画没画，都带 data-m / data-mo 记住姿势和参数、data-ms 记住是给哪个主题画的。
  // 切换主题时 syncSlots 把不是给当前主题画的插槽全部按新主题重画一遍，页面不用重画，经典主题里也不留一整只猫的节点。
  const root = document.documentElement;
  const skin = () => root.dataset.skin;
  const isCat = () => skin() === 'cat';
  const escAttr = (v) => String(v).replace(/&/g, '&amp;').replace(/"/g, '&quot;');
  // 出错提示（'oops'）：连不上网时它抱着星星溜走，别的错误抱着手臂生闷气；经典主题还是只有红色提示框
  function art(pose, opts) {
    if (isCat()) return pose === 'typing' ? pawTypingSvg() : MochiGit.mascot(pose === 'oops' ? (opts && opts.offline ? 'sneak' : 'sulk') : pose, opts);
    if (skin() === 'girl' && MochiGit.girlArt) return MochiGit.girlArt(pose, opts || {});
    return '';
  }
  const slotAttrs = (pose, opts) => `data-m="${escAttr(pose)}" data-mo="${escAttr(JSON.stringify(opts || {}))}" data-ms="${escAttr(skin())}"`;
  MochiGit.mascotSlot = function (pose, opts) {
    const html = art(pose, opts);
    return html ? html.replace(/^<([a-z]+) /, `<$1 ${slotAttrs(pose, opts)} `) : `<i class="m-slot" hidden ${slotAttrs(pose, opts)}></i>`;
  };
  function syncSlots() {
    const s = skin();
    for (const el of document.querySelectorAll('[data-m][data-mo]')) {
      if (el.dataset.ms === s) continue;
      let opts = {};
      try { opts = JSON.parse(el.dataset.mo || '{}'); } catch {}
      el.insertAdjacentHTML('beforebegin', MochiGit.mascotSlot(el.dataset.m, opts));
      el.remove();
    }
  }

  // AI 头像：天蓝底板上焦糖丁的头，眼睛看着右边的回答（萌猫主题里代替经典的闪光图标）
  MochiGit.aiFace = function () {
    return MochiGit.mascotSlot('avatar');
  };

  // 加载中：焦糖丁踮着脚够星星，星星一直在它够不着的地方晃（经典主题隐藏，还是原来的骨架闪光）
  MochiGit.loadingCat = function () {
    return `<span class="load-cat" aria-hidden="true">${MochiGit.mascotSlot('reach', { cls: 'is-loading', loading: true })}</span>`;
  };

  // AI 回复中：两只可可色的爪子在键盘上轮流敲（经典主题还是三个跳动的点）
  MochiGit.pawTyping = function () {
    return MochiGit.mascotSlot('typing');
  };
  function pawTypingSvg() {
    const id = 'gm' + ++seq;
    const keys = [];
    for (let r = 0; r < 2; r++) for (let c = 0; c < 7; c++) keys.push(`<rect x="${30 + c * 23 + (r ? 10 : 0)}" y="${70 + r * 16}" width="16" height="10" rx="3"/>`);
    const line = `stroke="${INK}" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"`;
    // 手臂从上面伸下来，上端渐渐淡掉（不会在气泡里切出一条平边）
    const paw = (cls, x) => `<g class="pt-paw ${cls}"><g mask="url(#${id}m)"><rect x="${x - 22}" y="-80" width="44" height="140" rx="22" fill="${C.cream}" ${line}/></g>
        <ellipse cx="${x}" cy="55" rx="28" ry="23" fill="${C.cocoa}" ${line}/><path d="M${x - 9} 77q-1.5-9 0-14M${x + 9} 77q1.5-9 0-14" fill="none" ${line}/></g>`;
    return `<svg class="paw-typing" viewBox="0 0 220 110" aria-hidden="true" focusable="false">
      <defs><linearGradient id="${id}g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#000"/><stop offset=".55" stop-color="#fff"/></linearGradient><mask id="${id}m" maskUnits="userSpaceOnUse" x="0" y="-34" width="220" height="150"><rect y="-34" width="220" height="90" fill="url(#${id}g)"/></mask></defs>
      <rect x="14" y="56" width="192" height="46" rx="14" fill="#fffdf9" ${line}/>
      <g fill="${C.sky}">${keys.join('')}</g>
      ${paw('pt-l', 80)}${paw('pt-r', 140)}
    </svg>`;
  }

  // ---------- 动效工具 ----------
  // 迸星星、数字弹一下、分段滑块这些小动效萌猫和看板娘两个主题都有
  const calm = () => !(isCat() || skin() === 'girl') || (MochiGit.reducedMotion && MochiGit.reducedMotion());

  // 让元素上的一次性动画重新播一遍（加类 → 动画结束后去掉）
  function replay(el, cls, ms) {
    if (!el) return;
    el.classList.remove(cls);
    void el.getBoundingClientRect(); // 强制重算样式，动画才会从头播
    el.classList.add(cls);
    clearTimeout(el['_t_' + cls]);
    el['_t_' + cls] = setTimeout(() => el.classList.remove(cls), ms);
  }

  // 焦糖丁的一个小动作：blink 眨眼、look 往别处瞟一眼、wave 挥一下爪子、tail 尾巴甩一下。测试录关键帧也用它
  const ACT_MS = { blink: 280, look: 2400, wave: 1700, tail: 1500 };
  MochiGit.mascotAct = function (el, kind) {
    if (!el || !ACT_MS[kind]) return;
    replay(el, 'is-' + kind, ACT_MS[kind]);
  };

  // 随机小动作：间隔很长而且随机（眨眼 5–12 秒一次，偶尔连眨两下；瞟一眼 9–20 秒；挥爪子 20–45 秒；甩尾巴 14–32 秒），不会一直动。
  // 定时器只在萌猫主题、没开减少动画时才排着（切到经典或打开减少动画就清掉，切回来再排）；
  // 到点时窗口不在前台 / 没焦点就跳过这一次；看不见的（display:none / 不在页面上）不动；只挑真的有这个部件的猫（比如趴着的没有爪子可挥）
  const PART = { blink: '.m-lids', look: '.m-look', wave: '.m-wave', tail: '.m-tail' };
  const LOOPS = { blink: [5000, 12000], look: [9000, 20000], wave: [20000, 45000], tail: [14000, 32000] };
  const loopTimers = {};
  function schedule(kind) {
    const [min, max] = LOOPS[kind];
    loopTimers[kind] = setTimeout(() => tick(kind), min + Math.random() * (max - min));
  }
  function tick(kind) {
    schedule(kind);
    if (document.visibilityState !== 'visible' || !document.hasFocus()) return;
    const els = Array.from(document.querySelectorAll(`.mascot[data-idle~="${kind}"]`)).filter((e) => e.getClientRects().length && e.querySelector(PART[kind]) && !/\bis-(blink|look)\b/.test(e.getAttribute('class')));
    if (!els.length) return;
    const el = els[Math.floor(Math.random() * els.length)];
    MochiGit.mascotAct(el, kind);
    if (kind === 'blink' && Math.random() < 0.25) loopTimers.blink2 = setTimeout(() => MochiGit.mascotAct(el, 'blink'), 420); // 偶尔连眨两下
  }
  function syncLoops() {
    const on = isCat() && !calm();
    for (const kind of Object.keys(LOOPS)) {
      if (on && !loopTimers[kind]) schedule(kind);
      if (!on && loopTimers[kind]) {
        clearTimeout(loopTimers[kind]);
        loopTimers[kind] = 0;
      }
    }
    if (!on) clearTimeout(loopTimers.blink2);
  }
  syncLoops();
  window.addEventListener('mochigit:appearance', () => {
    syncSlots();
    syncLoops();
  });

  // 加星：星星迸开几颗小闪光（金色 / 天蓝 + 黑色描边；只在萌猫 / 看板娘主题、没开减少动画时）
  MochiGit.starBurst = function (el) {
    if (calm() || !el || !el.getBoundingClientRect) return;
    const r = el.getBoundingClientRect();
    const box = document.createElement('span');
    box.className = 'star-burst';
    box.setAttribute('aria-hidden', 'true');
    box.style.left = r.left + Math.min(r.width / 2, 18) + 'px';
    box.style.top = r.top + r.height / 2 + 'px';
    const n = 7;
    for (let i = 0; i < n; i++) {
      const a = (Math.PI * 2 * i) / n + (Math.random() - 0.5) * 0.5;
      const d = 18 + Math.random() * 12;
      const s = document.createElement('i');
      s.style.setProperty('--dx', (Math.cos(a) * d).toFixed(1) + 'px');
      s.style.setProperty('--dy', (Math.sin(a) * d).toFixed(1) + 'px');
      s.style.setProperty('--s', (0.6 + Math.random() * 0.5).toFixed(2));
      if (i % 3 === 2) s.className = 'sky';
      s.innerHTML = '<svg viewBox="-6 -6 12 12"><path d="M0-5Q.9-.9 5 0 .9.9 0 5-.9.9-5 0-.9-.9 0-5Z"/></svg>';
      box.appendChild(s);
    }
    document.body.appendChild(box);
    replay(el, 'is-starred-pop', 500);
    setTimeout(() => box.remove(), 900);
  };

  // 数字（未读「+12」、通知角标）出现或变大时轻轻弹一下
  MochiGit.bump = function (el) {
    if (calm()) return;
    replay(el, 'is-bump', 450);
  };

  // 分段按钮的滑块：bar 里放一个 .seg-thumb，跟着选中项移动（萌猫主题显示，带回弹；经典主题隐藏，还是原来的选中底色）
  MochiGit.segThumb = function (bar, activeSelector) {
    let thumb = bar.querySelector(':scope > .seg-thumb');
    if (!thumb) {
      thumb = document.createElement('span');
      thumb.className = 'seg-thumb';
      thumb.setAttribute('aria-hidden', 'true');
      bar.prepend(thumb);
    }
    let first = true;
    const update = () => {
      const a = bar.querySelector(activeSelector);
      if (!a || !a.offsetWidth) return;
      if (first) thumb.style.transition = 'none';
      thumb.style.width = a.offsetWidth + 'px';
      thumb.style.height = a.offsetHeight + 'px';
      thumb.style.transform = `translate(${a.offsetLeft}px, ${a.offsetTop}px)`;
      if (first) {
        first = false;
        void thumb.offsetWidth;
        requestAnimationFrame(() => (thumb.style.transition = ''));
      }
    };
    window.addEventListener('resize', update);
    window.addEventListener('mochigit:appearance', update);
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(update);
    update();
    return update;
  };
})();
