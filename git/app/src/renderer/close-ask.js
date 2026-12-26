// MochiGit · Author: LiuZeen
// 点主面板右上角 × 时问「最小化到托盘，还是退出」（设置 →「关闭主面板时」选了「每次询问」才问）。贴纸怎么挑、怎么按键在 sticker-ask.js，这里是两张贴纸的内容：
//   萌猫：最小化 = 焦糖丁待在纸箱里，选中它就缩进去、只露出眼睛，点了箱子盖上、朝托盘滑走；退出 = 它抱着星星，选中就关灯。
//   看板娘：小邮差坐在邮包上等信 / 猫耳娘打烊打盹。经典：线条图标。
(function () {
  'use strict';
  const MochiGit = window.MochiGit;

  // ---------- 萌猫的两张画（坐标都是原稿像素，图层在 assets/cat/，由 scripts/cat/build.py 生成） ----------
  const INK = '#0b0908';
  const poly = (pts, fill, w = 9) => `<path d="M${pts}Z" fill="${fill}" stroke="${INK}" stroke-width="${w}" stroke-linejoin="round"/>`;
  // 盖上的箱子：封了胶带，前面贴着星星
  const SHUT = poly('60 333 345 353 344 540 70 517', '#d2aa88') + poly('345 353 473 277 472 455 344 540', '#cda582') + poly('60 333 190 257 473 277 345 353', '#d9b693') +
    poly('108 305 142 285 426 305 392 325', '#f3e0b4', 6) + poly('392 325 426 305 426 352 392 373', '#f3e0b4', 6) +
    poly('199 386 217 418 253 425 228 452 233 488 200 472 167 486 173 450 149 423 185 418', '#ffe89a', 8);

  function boxScene() {
    const { ART, layer } = MochiGit.catArt;
    const a = ART.box;
    return `<svg class="mascot ca-box" viewBox="-12 -14 552 578" data-idle="blink" aria-hidden="true" focusable="false">
      <g class="ca-open"><path d="M60 333 190 257 473 277 345 353Z" fill="#a58676" stroke="${INK}" stroke-width="9" stroke-linejoin="round"/>
        <g class="ca-head">${layer('box', 'head', a.head)}${MochiGit.catEyes('box')}${layer('box', 'lids', a.lids, 'm-lids')}</g>
        ${layer('box', 'front', a.front)}${layer('box', 'pawl', a.pawl, 'ca-paw ca-l')}${layer('box', 'pawr', a.pawr, 'ca-paw ca-r')}</g>
      <g class="ca-shut">${SHUT}</g></svg>`;
  }
  function starScene() {
    const { ART, layer, tail } = MochiGit.catArt;
    const a = ART.hug;
    return `<svg class="mascot ca-star" viewBox="-44 -14 654 678" data-idle="blink" aria-hidden="true" focusable="false">
      ${tail('hug')}${layer('hug', 'base', a.base)}${MochiGit.catEyes('hug')}${layer('hug', 'lids', a.lids, 'm-lids')}
      <path class="ca-shine" d="M-8 312-34 292M44 256 26 226M112 226 106 192" fill="none" stroke="#ffd25e" stroke-width="13" stroke-linecap="round"/></svg>`;
  }
  const SCENE = {
    tray: {
      cat: boxScene,
      girl: () => MochiGit.girlClip('courier', 'sit'),
      line: '<path d="M8 27v9a4 4 0 0 0 4 4h24a4 4 0 0 0 4-4v-9l-5-9M8 27l5-9M8 27h9l3 5h8l3-5h9"/><path class="ca-drop" d="M24 6v15M18 15.5l6 6 6-6"/>',
    },
    quit: {
      cat: starScene,
      girl: () => MochiGit.girlClip('caramel', 'nap'),
      line: '<path d="M16 11.5a16 16 0 1 0 16 0"/><path class="ca-drop" d="M24 6v16"/>',
    },
  };

  // 说明：第一句说是什么（有角色的主题里带一句角色在干什么），后面是现在的真实情况，没有就不写
  const LEAD = {
    cat: ['焦糖丁躲进纸箱等着，点托盘图标就出来。', '关灯收工，下次打开要重新加载。'],
    girl: ['小邮差坐着等信，点托盘图标就回来。', '打烊收工，下次打开要重新加载。'],
    classic: ['在后台继续运行，点托盘图标就回来。', '全部关掉，下次打开要重新加载。'],
  };
  function facts({ answers = 0, downloads = 0, windows = 0, notify = false, clip = false } = {}) {
    const tray = [];
    const quit = [];
    if (answers) {
      tray.push(`${answers} 个 AI 回答会写完。`);
      quit.push(`${answers} 个 AI 回答会停下，写好的部分会存着。`);
    }
    if (downloads) {
      tray.push(`${downloads} 个文件会接着下。`);
      quit.push(`${downloads} 个文件没下完，会停掉。`);
    }
    if (windows) quit.push(`另外 ${windows} 个窗口一起关。`);
    if (notify || clip) {
      const what = [notify && '收系统通知', clip && '用浏览器插件存网页'].filter(Boolean).join('、');
      tray.push(`照样能${what}。`);
      quit.push(`不能${what}了。`);
    }
    return [tray, quit];
  }

  // now：现在的情况（主进程给的，见 facts）；toward：托盘在窗口的哪个方向 { x, y }（长度 1）。
  // 返回 { choice: 'tray' | 'quit' | 'cancel', remember }
  MochiGit.closeAsk = async function (now = {}, toward = { x: 0.6, y: 0.8 }) {
    const lead = MochiGit.bySkin(LEAD);
    const [trayFacts, quitFacts] = facts(now);
    const { answer } = MochiGit.stickerAsk({
      title: '先收起来，还是退出？',
      choices: [
        { id: 'tray', name: '最小化到托盘', lead: lead[0], facts: trayFacts, art: SCENE.tray },
        { id: 'quit', name: '退出', lead: lead[1], facts: quitFacts, art: SCENE.quit },
      ],
      keep: { name: '记住我的选择', note: '以后在「设置 → 关闭主面板时」里改' },
      cancel: 'cancel',
      leave: { id: 'tray', toward },
    });
    const { choice, kept } = await answer;
    return { choice, remember: kept };
  };
})();
