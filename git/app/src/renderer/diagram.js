// MochiGit · Author: LiuZeen
// 流程图：README、讨论、发布说明、笔记、AI 回答里用 Mermaid 写的图（```mermaid 代码块）直接画出来，点开能放大，也能看原文。
// 画图的是后台线程（diagram-worker.js）：看到了图才开，闲半分钟就关；画太久就停掉，窗口不会卡住。
// 画好的放在 <img> 里：图里就算写了脚本、外面的网址，也不起作用。画不出来的照旧显示原文，说一句哪里不对。
(function () {
  'use strict';
  const MochiGit = window.MochiGit;
  const { icons, esc } = MochiGit;
  const CODE = '.md pre > code.language-mermaid, .md pre[lang="mermaid"]'; // 自己排的 Markdown；GitHub 排好的
  const KEEP = 80; // 记住画过的多少张
  const NAMES = [[/^(flow|graph)/, '流程图'], [/^seq/, '时序图'], [/^class/, '类图'], [/^state/, '状态图'], [/^er/, '实体关系图'], [/^gantt/, '甘特图'], [/^pie/, '饼图'], [/^mind/, '思维导图'], [/^git/, '分支图'], [/^time/, '时间线'], [/^journey/, '用户旅程图'], [/^kanban/, '看板'], [/^quadrant/, '四象限图'], [/^xy/, '统计图'], [/^radar/, '雷达图'], [/^sankey/, '桑基图'], [/^arch/, '架构图'], [/^c4/i, '架构图']];
  const nameOf = (type) => (NAMES.find(([re]) => re.test(type)) || [0, '图'])[1];

  // ---------- 后台线程：一次画一张 ----------
  let worker = null;
  let now = null; // 正在画的 { id, done }
  let timer = 0;
  let seq = 0;
  let line = Promise.resolve();
  function stop() {
    clearTimeout(timer);
    if (worker) worker.terminate();
    worker = null;
  }
  function run(text, look) {
    return new Promise((done) => {
      clearTimeout(timer);
      const first = !worker;
      try {
        worker = worker || new Worker('diagram-worker.js');
      } catch {
        return done({ err: 'OFF' });
      }
      const end = (r) => {
        if (!now || now.id !== id) return;
        now = null;
        clearTimeout(timer);
        if (r.err === 'SLOW' || r.err === 'OFF') stop();
        else timer = setTimeout(stop, 30000);
        done(r);
      };
      const id = ++seq;
      now = { id };
      worker.onmessage = (e) => e.data.id === id && end(e.data);
      worker.onerror = (e) => (e.preventDefault(), end({ err: 'OFF' }));
      timer = setTimeout(() => end({ err: 'SLOW' }), first ? 20000 : 8000); // 第一张要先读进那个文件
      worker.postMessage({ id, text, look });
    });
  }

  // ---------- 配色：跟着现在的主题 ----------
  let look = null;
  function lookNow() {
    if (look) return look;
    const g = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true });
    const css = getComputedStyle(document.documentElement);
    const paint = (v) => ((g.fillStyle = v), g.fillRect(0, 0, 1, 1));
    const base = css.getPropertyValue('--surface').trim() || '#fff';
    const hex = (name) => {
      paint(base);
      paint(css.getPropertyValue(name).trim()); // 半透明的颜色：叠在底色上看是什么色
      return '#' + [...g.getImageData(0, 0, 1, 1).data].slice(0, 3).map((x) => x.toString(16).padStart(2, '0')).join('');
    };
    look = { dark: document.documentElement.dataset.theme === 'dark', surface: hex('--surface'), soft: hex('--brand-soft'), brand: hex('--brand'), text: hex('--text-1'), dim: hex('--text-3'), muted: hex('--bg-muted'), line: hex('--border-strong'), note: hex('--warn-soft') };
    return look;
  }

  const made = new Map(); // 配色 + 原文 → 结果
  const keyOf = (text) => JSON.stringify(lookNow()) + text;
  function draw(text) {
    const key = keyOf(text);
    if (made.has(key)) return Promise.resolve(made.get(key));
    const colors = lookNow();
    const p = line.then(() => made.get(key) || run(text, colors));
    line = p.catch(() => {});
    return p.then((r) => {
      if (r.err !== 'OFF') made.set(key, r);
      if (made.size > KEEP) made.delete(made.keys().next().value);
      return r;
    });
  }

  // ---------- 换进页面 ----------
  const textOf = (pre) => (pre.querySelector('code') || pre).textContent.trim();
  const WHY = { SLOW: '太复杂，画了很久没画完', LIMIT: '太大了', UNSUPPORTED_DIAGRAM: '不认识这种图' };
  function show(pre, r) {
    const list = pre.closest('.ai-list');
    const low = list && list.scrollHeight - list.scrollTop - list.clientHeight < 80;
    let box = pre.previousElementSibling;
    if (!box || !box.classList.contains('mmd')) box = null;
    const note = pre.nextElementSibling;
    if (note && note.classList.contains('mmd-err')) note.remove();
    if (r.err) {
      if (box) box.remove();
      if (r.err !== 'OFF') pre.insertAdjacentHTML('afterend', `<div class="mmd-err" title="${esc(r.msg || '')}">这张图没画出来：${WHY[r.err] || (r.line ? `第 ${r.line} 行的写法不对` : '写法不对')}。上面是原文。</div>`);
      return;
    }
    if (!box) {
      box = document.createElement('div');
      box.className = 'mmd';
      box.innerHTML = `<img alt=""><button class="mmd-b">${icons.code}</button>`;
      const b = box.querySelector('button');
      const say = (raw) => ((b.title = raw ? '看图' : '看原文'), b.setAttribute('aria-label', b.title), (b.innerHTML = raw ? icons.image : icons.code));
      say(false);
      b.addEventListener('click', () => say(box.classList.toggle('raw')));
      pre.before(box);
    }
    const img = box.querySelector('img');
    img.width = r.w;
    img.height = r.h;
    img.alt = nameOf(r.type);
    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(r.svg);
    if (low) list.scrollTop = list.scrollHeight;
  }

  const seen = new WeakSet();
  const near = new IntersectionObserver(
    (all) =>
      all.forEach(async (e) => {
        if (!e.isIntersecting) return;
        near.unobserve(e.target);
        const r = await draw(textOf(e.target));
        if (e.target.isConnected) show(e.target, r);
      }),
    { rootMargin: '500px 0px', scrollMargin: '500px 0px' } // 快看到的时候就画
  );
  function scan(root) {
    for (const c of root.querySelectorAll(CODE)) {
      const pre = c.closest('pre');
      if (seen.has(pre) || pre.closest('.md').querySelector('.ai-cursor') || !textOf(pre)) continue; // AI 还在写的先不画
      seen.add(pre);
      const r = made.get(keyOf(textOf(pre)));
      if (r) show(pre, r); // 画过的马上换上，不闪一下原文
      else near.observe(pre);
    }
  }
  new MutationObserver((all) => {
    if (all.some((m) => [...m.addedNodes].some((n) => n.nodeType === 1 && (n.tagName === 'PRE' || n.getElementsByTagName('pre').length)))) scan(document);
  }).observe(document.body, { childList: true, subtree: true });
  scan(document);

  // 换了主题：已经画出来的按新的颜色重画
  new MutationObserver(() => {
    const old = JSON.stringify(look);
    look = null;
    if (JSON.stringify(lookNow()) === old) return;
    document.querySelectorAll('.mmd').forEach(async (box) => {
      const pre = box.nextElementSibling;
      const r = await draw(textOf(pre));
      if (box.isConnected && !r.err) show(pre, r);
    });
  }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'data-skin'] });

  // .mmd、.mermaid 文件：整个文件就是一张图
  MochiGit.diagramHtml = (text) => `<div class="md mmd-file"><pre><code class="language-mermaid">${esc(text)}</code></pre></div>`;
})();
