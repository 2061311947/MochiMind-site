// MochiGit · Author: LiuZeen
// 在页面里查找（Ctrl+F）：给找到的字涂底色、上一个 / 下一个，不改动页面内容（用浏览器的 Custom Highlight）。
(function () {
  'use strict';
  const MochiGit = window.MochiGit;
  const { icons } = MochiGit;
  const MAX = 2000; // 最多标这么多处
  const BLOCK = 'p,li,td,th,h1,h2,h3,h4,h5,h6,pre,.ln,.dl,.msg,.release-head,.asset,div,section,blockquote,summary,dt,dd';

  // root 里看得见的字拼成一整串，记住每一段来自哪个节点。不同的块之间隔一个换行，免得跨着块匹配上
  function collect(root) {
    const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
      acceptNode: (n) => (n.data && n.parentElement && !n.parentElement.closest('.hidden,[hidden],script,style,svg,textarea,select,.find-bar') && n.parentElement.getClientRects().length ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT),
    });
    const parts = [];
    let text = '';
    let last = null;
    for (let n = walk.nextNode(); n; n = walk.nextNode()) {
      const block = n.parentElement.closest(BLOCK);
      if (last && block !== last) text += '\n';
      last = block;
      parts.push({ node: n, at: text.length });
      text += n.data;
    }
    return { text, parts };
  }

  function rangesOf(root, query) {
    const { text, parts } = collect(root);
    const lower = text.toLowerCase();
    const same = lower.length === text.length; // 个别字母变小写后长度会变，那样位置就对不上了，退回区分大小写
    const hay = same ? lower : text;
    const q = same ? query.toLowerCase() : query;
    const out = [];
    let p = 0;
    for (let i = hay.indexOf(q); i >= 0 && out.length < MAX; i = hay.indexOf(q, i + q.length)) {
      const find = (pos, end) => {
        while (p + 1 < parts.length && parts[p + 1].at <= (end ? pos - 1 : pos)) p++;
        return [parts[p].node, Math.min(pos - parts[p].at, parts[p].node.data.length)];
      };
      const r = document.createRange();
      r.setStart(...find(i));
      r.setEnd(...find(i + q.length, true));
      out.push(r);
    }
    return out;
  }

  // host：查找条放在哪（要有 position）；root()：现在在哪里面找，返回 null 表示这里不能找；scroller()：滚哪一块
  // engine()：不在页面里找的（PDF、网页快照）返回 { find(文字, { next, back }), stop() }，数目用 self.found(第几个, 一共) 告诉这里
  MochiGit.createFind = function ({ host, root, scroller, engine = () => null, keys = true }) {
    const bar = document.createElement('div');
    bar.className = 'find-bar hidden';
    bar.setAttribute('role', 'search');
    bar.innerHTML = `<input type="text" placeholder="查找" aria-label="在这一页里查找" spellcheck="false" autocomplete="off"><span class="find-n" role="status"></span>
      <button class="icon-btn" data-find="-1" title="上一个（Shift+Enter）">${icons.chevronRight}</button><button class="icon-btn" data-find="1" title="下一个（Enter）">${icons.chevronRight}</button><button class="icon-btn" data-find="x" title="关闭（Esc）">${icons.close}</button>`;
    host.append(bar);
    const input = bar.querySelector('input');
    const count = bar.querySelector('.find-n');
    const can = !!(window.CSS && CSS.highlights && window.Highlight);
    let ranges = [];
    let cur = -1;
    let timer = null;
    let back = null;

    function paint() {
      if (!can) return;
      CSS.highlights.delete('mochi-find');
      CSS.highlights.delete('mochi-find-on');
      if (!ranges.length) return;
      CSS.highlights.set('mochi-find', new Highlight(...ranges));
      const on = new Highlight(ranges[cur]);
      on.priority = 1;
      CSS.highlights.set('mochi-find-on', on);
    }
    function reveal() {
      const r = ranges[cur];
      if (!r) return;
      for (let d = r.startContainer.parentElement.closest('details:not([open])'); d; d = d.parentElement.closest('details:not([open])')) d.open = true;
      const box = scroller();
      const a = r.getBoundingClientRect();
      const b = box.getBoundingClientRect();
      if (a.top < b.top + 48 || a.bottom > b.bottom - 24) box.scrollTop += a.top - b.top - b.height / 3;
      const wide = r.startContainer.parentElement.closest('pre, .df-body, .diff'); // 横着滚的代码
      if (wide) {
        const w = wide.getBoundingClientRect();
        if (a.left < w.left || a.right > w.right) wide.scrollLeft += a.left - w.left - w.width / 3;
      }
    }
    const say = () => {
      const q = input.value;
      count.textContent = !q ? '' : ranges.length ? `${cur + 1}/${ranges.length}${ranges.length >= MAX ? '+' : ''}` : '没有找到';
      bar.classList.toggle('none', !!q && !ranges.length);
    };
    // keep：内容变了重新找，停在原来的第几个附近
    function search(keep) {
      const en = engine();
      if (en) {
        ranges = [];
        if (!input.value) {
          en.stop();
          return self.found(0, 0);
        }
        count.textContent = '…';
        return en.find(input.value, { next: false, back: false });
      }
      const box = root();
      const q = input.value;
      ranges = box && q ? rangesOf(box, q) : [];
      if (keep) cur = Math.min(Math.max(cur, 0), ranges.length - 1);
      else {
        // 从现在看得见的地方往下找第一个
        const top = scroller().getBoundingClientRect().top;
        const i = ranges.findIndex((r) => r.getBoundingClientRect().bottom > top);
        cur = ranges.length ? Math.max(0, i) : -1;
      }
      paint();
      if (!keep) reveal();
      say();
    }
    function step(d) {
      const en = engine();
      if (en) return void (input.value && en.find(input.value, { next: true, back: d < 0 }));
      if (!ranges.length) return search();
      if (ranges.some((r) => !r.startContainer.isConnected)) search(true); // 页面重画过
      if (!ranges.length) return;
      cur = (cur + d + ranges.length) % ranges.length;
      paint();
      reveal();
      say();
    }
    const self = {
      // text：直接找这个词（从「搜正文」点进来的）
      open(text) {
        if (!root() && !engine()) return false;
        if (bar.classList.contains('hidden')) back = document.activeElement;
        const sel = String(window.getSelection() || '').trim();
        bar.classList.remove('hidden');
        if (typeof text === 'string' && text) input.value = text;
        else if (sel && sel.length <= 80 && !sel.includes('\n')) input.value = sel;
        input.focus();
        input.select();
        search();
        return true;
      },
      close() {
        if (bar.classList.contains('hidden')) return;
        bar.classList.add('hidden');
        if (engine()) engine().stop();
        ranges = [];
        cur = -1;
        paint();
        if (back && back.isConnected) back.focus({ preventScroll: true });
      },
      // 换了标签、换了内容
      refresh() {
        if (bar.classList.contains('hidden')) return;
        if (engine()) return search();
        if (!root()) return self.close();
        search(true);
      },
      isOpen: () => !bar.classList.contains('hidden'),
      step,
      found(at, total) {
        const q = input.value;
        count.textContent = !q ? '' : total ? `${at}/${total}` : '没有找到';
        bar.classList.toggle('none', !!q && !total);
      },
    };
    input.addEventListener('input', () => {
      clearTimeout(timer);
      timer = setTimeout(search, input.value.length < 2 ? 250 : 120);
    });
    bar.addEventListener('keydown', (e) => {
      if (e.isComposing) return;
      if (e.key === 'Enter') step(e.shiftKey ? -1 : 1);
      else if (e.key === 'Escape') self.close();
      else return;
      e.preventDefault();
      e.stopPropagation();
    });
    bar.addEventListener('click', (e) => {
      const b = e.target.closest('[data-find]');
      if (!b) return;
      if (b.dataset.find === 'x') self.close();
      else step(Number(b.dataset.find));
    });
    if (keys) document.addEventListener('keydown', (e) => {
      if (document.querySelector('.modal-mask')) return;
      const mod = e.ctrlKey || e.metaKey;
      if (mod && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'f' && self.open()) e.preventDefault();
      else if (e.key === 'F3' && self.isOpen()) {
        e.preventDefault();
        step(e.shiftKey ? -1 : 1);
      }
    });
    return self;
  };
})();
