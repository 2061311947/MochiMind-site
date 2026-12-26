// MochiGit · Author: LiuZeen
// 看板娘主题（data-skin="girl"）的主角：三位 Q 版看板娘，各管一块（用户选定的形象，素材在 assets/girls/<谁>/）：
//   焦糖丁（caramel，猫耳咖啡师）——「大厅」：登录窗口、主面板个人卡片、星标页、AI 助手、全局加载中、大厅里的出错提示；
//   分支小魔女（branch）——「仓库工坊」：整个仓库窗口、我的仓库页、星标笔记。点她一下施个小魔法换发型（三种），所有窗口一起换；
//   星标小邮差（courier）——「消息站」：动态页、通知、飙升榜窗口、今日日报；未读通知变多时还会跑进主面板送信。
// 素材都是 480×480 透明底：每段 .webm 循环的第一帧和同名 .png 静帧像素对齐，所以先垫一张 png，视频盖在上面，出了第一帧就把 png 藏起来（视频是透明的，垫着会从动起来的地方透出来），看不出切换。
// 素材可能还没全部生成好：视频加载失败就只留 png；png 也加载失败就换成这个角色的待机静帧（小魔女换成同一发型的待机）；再失败就把图藏起来，不留破图标。
// 这里只管「画谁、画什么」和视频的播放 / 暂停；放在哪由 mascot.js 的插槽决定（看板娘主题下 MochiGit.mascotSlot 调这里的 MochiGit.girlArt）。
(function () {
  'use strict';
  const MochiGit = (window.MochiGit = window.MochiGit || {});
  const BASE = '../../assets/girls/'; // 相对 src/renderer/*.html

  // 每位看板娘的待机静帧：别的素材缺了就用它兜底（小魔女按发型：见 fallbackClip）
  const STILL = { caramel: 'idle', branch: 'idle-1', courier: 'wave' };

  // 「减少动画」（设置里的开关或系统设置）：只放静帧，不放视频
  const calm = () => !!(MochiGit.reducedMotion && MochiGit.reducedMotion());

  // ---------- 分支小魔女的发型：1 奶白侧马尾（默认）、2 薄荷绿短卷发、3 深绿麻花辫 ----------
  // 存在 localStorage：同一个应用的所有窗口共用一份，别的窗口靠 storage 事件跟上
  const HAIR_KEY = 'mochigit.branchHair';
  function hair() {
    try {
      const n = Number(localStorage.getItem(HAIR_KEY));
      return n === 2 || n === 3 ? n : 1;
    } catch {
      return 1;
    }
  }
  MochiGit.branchHair = hair;
  const HAIR_NAME = { 1: '奶白侧马尾', 2: '薄荷绿短卷发', 3: '深绿麻花辫' };
  // 小魔女的每个动作三种发型各一份：素材名是「动作-发型」（idle-2、book-3、cast-1）。idle 待机、book 读发光的魔法书、cast 施闪光魔法
  const BRANCH_POSES = ['idle', 'book', 'cast'];
  const branchClip = (pose, h) => (BRANCH_POSES.includes(pose) ? pose : 'idle') + '-' + (h || hair());
  // 某段素材缺了用哪段的静帧兜底：小魔女换成同一发型的待机（book-2 → idle-2），别的换成自己的待机
  function fallbackClip(who, clip) {
    if (who === 'branch') return 'idle-' + ((String(clip).match(/-([123])$/) || [])[1] || '1');
    return STILL[who];
  }

  // ---------- 谁出场 ----------
  // 窗口：仓库窗口全归分支小魔女，飙升榜窗口归星标小邮差，主面板 / 登录窗口按空状态的图标挑
  const PAGE = (location.pathname.match(/([\w-]+)\.html$/) || [])[1] || 'main';
  // 空状态的图标 → '谁:动作'（动作不写就是待机：焦糖丁喝拿铁、小魔女待机、小邮差挥手）
  // 没有星标 → 焦糖丁举起拿铁欢呼；笔记为空 → 小魔女读魔法书；通知 / 动态 / 日报 / 消息为空 → 小邮差坐在邮包上等信
  const BY_ICON = {
    star: 'caramel:cheer', search: 'caramel', users: 'caramel', fileCode: 'caramel', lock: 'caramel:greet',
    folder: 'branch', note: 'branch:book', book: 'branch:book',
    inbox: 'courier:sit', bell: 'courier:sit', newspaper: 'courier:sit', message: 'courier:sit',
  };
  MochiGit.girlFor = function (icon) {
    // 仓库窗口：没有 README / 笔记 → 读魔法书，其他 → 待机
    if (PAGE === 'repo') return icon === 'book' || icon === 'note' ? 'branch:book' : 'branch';
    // 飙升榜窗口：空状态是小邮差举着放大镜找
    if (PAGE === 'trending') return 'courier:search';
    return BY_ICON[icon] || 'caramel';
  };
  // 加载中：大厅里焦糖丁打盹，仓库窗口小魔女施闪光魔法，飙升榜小邮差抱着星标信小跑
  const loadingGirl = () => (PAGE === 'repo' ? 'branch:cast' : PAGE === 'trending' ? 'courier:run' : 'caramel:nap');
  // 出错：大厅里焦糖丁打翻了拿铁手忙脚乱，仓库窗口小魔女（当前发型的待机），飙升榜小邮差坐在邮包上等
  const errorGirl = () => (PAGE === 'repo' ? 'branch' : PAGE === 'trending' ? 'courier:sit' : 'caramel:oops');
  // 固定位置的姿势：主面板个人卡片角落、登录窗口品牌区、AI 面板空的时候、AI 回复中（托腮想）
  const BY_POSE = { bust: 'caramel', peek: 'caramel:greet', chat: 'caramel:greet', typing: 'caramel:think' };

  // ---------- 生成 ----------
  const missing = new Set(); // 这个页面里已经确认加载不到的文件：下次直接跳过，不再请求
  const still = (who, clip) => `${BASE}${who}/${clip}.png`;
  function videoHtml(who, clip) {
    const src = `${BASE}${who}/${clip}.webm`;
    if (missing.has(src)) return '';
    const poster = missing.has(still(who, clip)) ? still(who, fallbackClip(who, clip)) : still(who, clip);
    return `<video class="g-vid" src="${src}" poster="${poster}" muted loop playsinline autoplay preload="auto" disablepictureinpicture disableremoteplayback aria-hidden="true"></video>`;
  }
  // 一层 = 静帧 + 视频（换发型时新的一层叠在旧的上面淡入）
  function layerHtml(who, clip) {
    const fb = still(who, fallbackClip(who, clip));
    const src = missing.has(still(who, clip)) ? fb : still(who, clip);
    return `<span class="g-layer" data-clip="${clip}"><img class="g-still" src="${src}" data-fb="${fb}" alt="" draggable="false">${calm() ? '' : videoHtml(who, clip)}</span>`;
  }
  // .g-bob 包住所有层：悬停蹦一下、施法弹一下都动它，接鼠标的 .girl 自己不动（不然鼠标在下边缘会一进一出反复触发）
  // 小魔女记下动作（data-pose）：换发型时换成同一个动作的新发型
  function girlHtml(who, clip, interactive) {
    if (!STILL[who]) who = 'caramel';
    let pose = '';
    if (who === 'branch') {
      pose = BRANCH_POSES.includes(clip) ? clip : 'idle';
      clip = branchClip(pose);
      if (interactive) preloadHair(pose);
    }
    const act = interactive ? ' role="button" tabindex="0" aria-label="分支小魔女：点一下换发型" title="点我换发型"' : ' aria-hidden="true"';
    return `<span class="girl g-${who}" data-girl="${who}"${pose ? ` data-pose="${pose}"` : ''}${act}><span class="g-bob">${layerHtml(who, clip || STILL[who])}</span></span>`;
  }
  // 能点的小魔女：这个动作三种发型的静帧先下载好，第一次换到某个发型时不用等图；下载不到的记进 missing，换过去时直接用待机静帧
  const preloaded = new Set();
  function preloadHair(pose) {
    if (preloaded.has(pose)) return;
    preloaded.add(pose);
    for (const n of [1, 2, 3]) {
      const src = still('branch', branchClip(pose, n));
      if (missing.has(src)) continue;
      const img = new Image();
      img.onerror = () => missing.add(src);
      img.src = src;
    }
  }

  // 插槽调它：pose 是 mascot.js 的姿势名，opts 是插槽记下的参数（icon：空状态的图标；loading：加载中；error：出错提示）。返回 '' 表示这里不放插画
  MochiGit.girlArt = function (pose, opts = {}) {
    if (pose === 'avatar' || pose === 'face') return MochiGit.girlFace();
    const pick = opts.loading ? loadingGirl() : opts.error || pose === 'oops' ? errorGirl() : BY_POSE[pose] || MochiGit.girlFor(opts.icon);
    const [who, clip] = pick.split(':');
    // 只有空状态里的小魔女能点（加载中的骨架是 aria-hidden，里面不放可以聚焦的东西；出错提示里的也不能点）
    return girlHtml(who, clip, who === 'branch' && !opts.loading && !opts.error && pose !== 'oops');
  };

  // 指定谁、哪个动作（贴纸问答用：close-ask.js、pair.js）
  MochiGit.girlClip = (who, clip) => girlHtml(who, clip, false);

  // 焦糖丁的头（静态小图）：AI 头像、主题卡片里的小预览
  MochiGit.girlFace = function () {
    return `<span class="girl g-caramel g-head" data-girl="caramel" aria-hidden="true"><img class="g-still" src="${BASE}caramel/head.png" data-fb="${still('caramel', 'idle')}" alt="" draggable="false"></span>`;
  };

  // ---------- 加载失败：视频 → 只留静帧；静帧 → 待机静帧 → 藏起来 ----------
  // error 不冒泡，在捕获阶段统一接
  document.addEventListener(
    'error',
    (e) => {
      const t = e.target;
      if (!t || !t.classList) return;
      if (t.classList.contains('g-vid')) {
        missing.add(t.getAttribute('src'));
        tracked.delete(t);
        if (t.parentElement) t.parentElement.classList.remove('has-vid');
        t.remove();
      } else if (t.classList.contains('g-still')) {
        const src = t.getAttribute('src');
        const fb = t.dataset.fb;
        missing.add(src);
        if (fb && src !== fb && !missing.has(fb)) t.setAttribute('src', fb);
        else t.classList.add('is-broken');
      }
    },
    true
  );

  // 视频出了第一帧就藏起垫着的静帧（第一帧和静帧像素对齐，看不出跳）；视频被拿掉时静帧再露出来
  document.addEventListener(
    'loadeddata',
    (e) => {
      const t = e.target;
      if (t && t.classList && t.classList.contains('g-vid') && t.parentElement) t.parentElement.classList.add('has-vid');
    },
    true
  );

  // ---------- 播放 / 暂停 ----------
  // 只播看得见的（IntersectionObserver：不在视口里、display:none 的都算看不见；被子页面盖住、设成 inert 的也算看不见），同时最多播 MAX_PLAYING 段；
  // 窗口在后台、失去焦点超过 AWAY_MS 也全部暂停，回来再接着播
  const MAX_PLAYING = 4;
  const AWAY_MS = 20000;
  const tracked = new Set();
  const inView = new Set();
  let hidden = document.visibilityState !== 'visible';
  let blurredLong = false;
  let blurTimer = 0;
  const io =
    'IntersectionObserver' in window
      ? new IntersectionObserver((entries) => {
          for (const en of entries) {
            if (en.isIntersecting) inView.add(en.target);
            else inView.delete(en.target);
          }
          syncPlay();
        })
      : null;
  function track(v) {
    if (tracked.has(v)) return;
    tracked.add(v);
    if (io) io.observe(v);
    else inView.add(v);
  }
  // 送信的小邮差优先播（她只出现几秒，不能被列表里别的看板娘挤掉）
  const first = (v) => (v.closest && v.closest('.g-deliver') ? 0 : 1);
  function syncPlay() {
    let n = 0;
    for (const v of [...tracked].sort((a, b) => first(a) - first(b))) {
      if (!v.isConnected) {
        tracked.delete(v);
        inView.delete(v);
        if (io) io.unobserve(v);
        continue;
      }
      if (!hidden && !blurredLong && !calm() && inView.has(v) && !v.closest('[inert]') && n < MAX_PLAYING) {
        n++;
        if (v.paused) v.play().catch(() => {});
      } else if (!v.paused || v.autoplay) {
        // 还没开始的 autoplay 也要拦下来：pause() 之后浏览器就不会再自动播，之后由这里决定什么时候播
        v.autoplay = false;
        v.pause();
      }
    }
  }
  // 新插进页面的视频：开始加载（loadstart）时登记，看得见再播
  document.addEventListener(
    'loadstart',
    (e) => {
      if (e.target && e.target.classList && e.target.classList.contains('g-vid')) track(e.target);
    },
    true
  );
  document.addEventListener('visibilitychange', () => {
    hidden = document.visibilityState !== 'visible';
    syncPlay();
  });
  window.addEventListener('blur', () => {
    clearTimeout(blurTimer);
    blurTimer = setTimeout(() => {
      blurredLong = true;
      syncPlay();
    }, AWAY_MS);
  });
  window.addEventListener('focus', () => {
    clearTimeout(blurTimer);
    blurredLong = false;
    syncPlay();
  });
  // 主面板的子页面盖满整个面板时，下面的内容设成 inert（IntersectionObserver 看不出被挡住）：inert 一变就重新排一下谁播
  // 送信的小邮差被盖住（打开了子页面）就直接收走
  new MutationObserver(() => {
    if (deliver && deliver.el.inert) dismissDeliver(true);
    syncPlay();
  }).observe(document.documentElement, { subtree: true, attributes: true, attributeFilter: ['inert'] });

  // 「减少动画」切换时当场换：打开就拿掉所有视频只留静帧，关掉再把视频放回去（插槽本身不用重画）
  let wasCalm = calm();
  window.addEventListener('mochigit:appearance', () => {
    // 换到别的主题或打开减少动画：送信的小邮差当场收走
    if (deliver && (document.documentElement.dataset.skin !== 'girl' || calm())) dismissDeliver(true);
    if (pending && (document.documentElement.dataset.skin !== 'girl' || calm())) pending = null;
    const c = calm();
    if (c === wasCalm) return;
    wasCalm = c;
    for (const layer of document.querySelectorAll('.girl .g-layer')) {
      const v = layer.querySelector('video.g-vid');
      if (c && v) {
        v.remove();
        layer.classList.remove('has-vid');
      } else if (!c && !v) layer.insertAdjacentHTML('beforeend', videoHtml(layer.closest('.girl').dataset.girl, layer.dataset.clip));
    }
    syncPlay();
  });

  // ---------- 分支小魔女：点一下换发型 ----------
  // 页面里所有小魔女（不管在待机、读书还是施法）一起换。新发型的一层叠在旧的上面淡入，旧的一直不透明垫着（不然交叉淡化的中间整个人会半透明），
  // 新的完全显示后旧的再把露在外面的头发淡掉、拿掉（减少动画时直接换）
  function swapHair(el) {
    const box = el.querySelector('.g-bob');
    if (!box) return;
    const clip = branchClip(el.dataset.pose); // 同一个动作（待机 / 读书 / 施法）换成新发型
    if (el.getAttribute('role') === 'button') preloadHair(el.dataset.pose || 'idle');
    const layers = [...box.children].filter((l) => l.classList.contains('g-layer'));
    const top = layers[layers.length - 1];
    if (top && top.dataset.clip === clip) return;
    // 上一次还没换完（连点）：直接换完——只留最上面那层、让它完全显示，再从它开始换，不会好几层叠着闪
    clearTimeout(el._swapT);
    layers.forEach((l) => l !== top && l.remove());
    if (top) top.classList.remove('is-wait', 'is-in', 'is-out');
    box.insertAdjacentHTML('beforeend', layerHtml('branch', clip));
    const next = box.lastElementChild;
    if (!top) return;
    if (calm()) return top.remove();
    // 新发型的静帧解码好了再开始淡入，不然淡入的头一小段是空的
    next.classList.add('is-wait');
    const go = () => {
      if (!next.isConnected || !next.classList.contains('is-wait')) return;
      next.classList.remove('is-wait');
      next.classList.add('is-in');
      top.classList.add('is-out');
      el._swapT = setTimeout(() => top.remove(), 620);
    };
    const img = next.querySelector('img');
    if (img && img.decode) img.decode().then(go, go);
    setTimeout(go, 300); // 图一直不来也别一直等
  }
  function syncHair() {
    document.querySelectorAll('.girl.g-branch').forEach(swapHair);
  }
  // 小魔法：她身边迸开一圈闪光（和加星迸星星同一个样子，多几颗、多一种薄荷绿）
  function spell(el) {
    if (calm()) return;
    const r = el.getBoundingClientRect();
    const box = document.createElement('span');
    box.className = 'star-burst g-spell';
    box.setAttribute('aria-hidden', 'true');
    box.style.left = r.left + r.width / 2 + 'px';
    box.style.top = r.top + r.height * 0.42 + 'px';
    const n = 10;
    const reach = Math.max(28, Math.min(r.width, r.height) * 0.5);
    for (let i = 0; i < n; i++) {
      const a = (Math.PI * 2 * i) / n + (Math.random() - 0.5) * 0.4;
      const d = reach * (0.7 + Math.random() * 0.35);
      const s = document.createElement('i');
      s.style.setProperty('--dx', (Math.cos(a) * d).toFixed(1) + 'px');
      s.style.setProperty('--dy', (Math.sin(a) * d).toFixed(1) + 'px');
      s.style.setProperty('--s', (0.7 + Math.random() * 0.6).toFixed(2));
      s.className = ['', 'mint', 'sky'][i % 3];
      s.innerHTML = '<svg viewBox="-6 -6 12 12"><path d="M0-5Q.9-.9 5 0 .9.9 0 5-.9.9-5 0-.9-.9 0-5Z"/></svg>';
      box.appendChild(s);
    }
    document.body.appendChild(box);
    el.classList.remove('is-cast');
    void el.offsetWidth; // 连点时动画从头播
    el.classList.add('is-cast');
    clearTimeout(el._castT);
    el._castT = setTimeout(() => el.classList.remove('is-cast'), 600);
    // 鼠标点的时候人就在她身上：施法弹完别再接着蹦一下悬停的，等鼠标移开再说
    if (el.matches(':hover')) {
      el.classList.add('no-hop');
      el.addEventListener('pointerleave', () => el.classList.remove('no-hop'), { once: true });
    }
    setTimeout(() => box.remove(), 1000);
  }
  // 读屏：按钮名字一直是「点一下换发型」，换成了哪种用一个看不见的播报区说一声
  let live = null;
  function announce(text) {
    if (!live) {
      live = document.createElement('span');
      live.className = 'g-live';
      live.setAttribute('role', 'status');
      live.setAttribute('aria-live', 'polite');
      document.body.appendChild(live);
    }
    live.textContent = '';
    setTimeout(() => (live.textContent = text), 50); // 先清空再写，同一句话连说两次也会播
  }
  function cast(el) {
    try {
      localStorage.setItem(HAIR_KEY, String((hair() % 3) + 1));
    } catch {
      /* 存不了也照样换，只是不记住 */
    }
    spell(el);
    syncHair();
    announce('分支小魔女换成了' + HAIR_NAME[hair()]);
  }
  const castTarget = (e) => e.target && e.target.closest && e.target.closest('.girl.g-branch[role="button"]');
  document.addEventListener('click', (e) => {
    const g = castTarget(e);
    if (g) cast(g);
  });
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const g = castTarget(e);
    if (!g) return;
    e.preventDefault(); // 空格别滚动页面
    if (!e.repeat) cast(g);
  });
  // 别的窗口换了发型
  window.addEventListener('storage', (e) => {
    if (e.key === HAIR_KEY) syncHair();
  });
  // ---------- 星标小邮差送信（只在主面板） ----------
  // 未读通知变多时，小邮差举着发光的星标信从主面板右下角（底部工具栏上面，不挡「通知」按钮）跑进来，说一句「有 N 条新通知」，约 4 秒后滑出去。
  // panel.js 判断「变多」：启动 / 登录后拿到的第一个值不算，变少不算，子页面开着不算；这里管只在看板娘主题、没开减少动画时出现，60 秒内最多一次，不叠两个。
  // 点她（或 Tab 到她按 Enter / 空格）= 打开通知页并收走她；Esc 收走她；鼠标停在她身上 / 键盘焦点在她身上时先不走。
  // 窗口在后台时先记着，回到前台再跑进来（不然没人看见）。
  const DELIVER_GAP = 60000; // 两次送信至少隔 60 秒
  const DELIVER_MS = 4200; // 停留多久
  const LINGER_MS = 1500; // 鼠标移开 / 焦点离开后再停留多久
  let deliver = null; // 正在场上的：{ el, timer, onKey, onOpen }
  let deliverAt = -Infinity; // 上一次出场的时间
  let pending = null; // 窗口在后台时攒着的：{ n, onOpen }
  const canDeliver = () => PAGE === 'main' && document.documentElement.dataset.skin === 'girl' && !calm();
  // n：新增几条；onOpen：打开通知页。返回 true = 跑进来了（或者等窗口回到前台再跑进来）
  MochiGit.girlDeliver = function (n, onOpen) {
    if (!canDeliver() || deliver || Date.now() - deliverAt < DELIVER_GAP) return false;
    if (document.visibilityState !== 'visible') {
      pending = { n: (pending ? pending.n : 0) + n, onOpen };
      return true;
    }
    return showDeliver(n, onOpen);
  };
  function showDeliver(n, onOpen) {
    const panel = document.getElementById('panel');
    const bar = panel && panel.querySelector('.toolbar');
    // 子页面盖满了面板（通知 / AI / 设置……）或对话框开着：不出来（看不见，也不能挡住子页面 / 躲在遮罩后面）
    if (!panel || !bar || document.querySelector('#subpage:not(.hidden), .modal-mask')) return false;
    deliverAt = Date.now();
    const num = n > 99 ? '99+' : String(Math.max(1, Math.floor(n) || 1));
    const el = document.createElement('div');
    el.className = 'g-deliver';
    el.setAttribute('role', 'button');
    el.tabIndex = 0;
    el.setAttribute('aria-label', '星标小邮差：打开通知');
    el.title = '打开通知';
    // 气泡里的字读屏不念（按钮名字已经说了做什么），新通知数用播报区说一声
    el.innerHTML = `<span class="g-deliver-say" aria-hidden="true">有 ${num} 条新通知</span><span class="g-deliver-art">${girlHtml('courier', 'deliver', false)}</span>`;
    // 站在底部工具栏上面
    el.style.bottom = Math.round(panel.getBoundingClientRect().bottom - bar.getBoundingClientRect().top + 4) + 'px';
    const d = { el, timer: 0, onOpen };
    // 对话框开着时 Esc 是关对话框的，不顺手把她也送走
    d.onKey = (e) => {
      if (e.key !== 'Escape' || e.defaultPrevented || document.querySelector('.modal-mask')) return;
      dismissDeliver(false);
    };
    const open = () => {
      dismissDeliver(true);
      if (typeof d.onOpen === 'function') d.onOpen();
    };
    el.addEventListener('click', open);
    el.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      e.preventDefault();
      if (!e.repeat) open();
    });
    // 鼠标停在她身上、焦点在她身上：先不走；离开后再停一会儿
    const hold = () => clearTimeout(d.timer);
    const later = (ms) => {
      clearTimeout(d.timer);
      d.timer = setTimeout(() => dismissDeliver(false), ms);
    };
    el.addEventListener('pointerenter', hold);
    el.addEventListener('focusin', hold);
    el.addEventListener('pointerleave', () => el.contains(document.activeElement) || later(LINGER_MS));
    el.addEventListener('focusout', () => el.matches(':hover') || later(LINGER_MS));
    document.addEventListener('keydown', d.onKey);
    deliver = d;
    panel.appendChild(el);
    later(DELIVER_MS);
    announce(`有 ${num} 条新通知`);
    return true;
  }
  // instant：直接拿掉（点了她、被子页面盖住、换主题）；否则先滑出去再拿掉
  function dismissDeliver(instant) {
    const d = deliver;
    if (!d) return;
    deliver = null;
    clearTimeout(d.timer);
    document.removeEventListener('keydown', d.onKey);
    const el = d.el;
    // 焦点在她身上（键盘用户按了 Esc）：还给「通知」按钮，不掉到 body 上
    if (el.contains(document.activeElement)) {
      const btn = document.querySelector('[data-tool="notifications"]');
      if (btn && !btn.closest('[inert]')) btn.focus({ preventScroll: true });
    }
    const drop = () => {
      el.remove();
      syncPlay(); // 她的视频马上从播放名单里拿掉
    };
    if (instant || calm()) return drop();
    el.classList.add('is-out');
    el.inert = true; // 滑出去的路上不能再点
    setTimeout(drop, 420);
  }
  // 窗口回到前台：攒着的那次跑进来
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible' || !pending) return;
    const p = pending;
    pending = null;
    if (canDeliver() && !deliver && Date.now() - deliverAt >= DELIVER_GAP) showDeliver(p.n, p.onOpen);
  });
  // 测试 / 别的模块用：现在场上有没有送信的小邮差、收走她
  MochiGit.girlDeliverActive = () => !!deliver;
  MochiGit.girlDeliverDismiss = () => dismissDeliver(true);
})();
