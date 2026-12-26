// MochiGit · Author: LiuZeen
// 公式：README、讨论、笔记、AI 回答里的 $x^2$、$$…$$ 排成公式（KaTeX，在 vendor/katex，用到了才加载）。
// 先把公式换成记号再交给 Markdown，免得下划线、反斜杠被拆坏；净化以后再把记号换成排好的公式。KaTeX 关掉了 \href 这类能带网址的命令。
(function () {
  'use strict';
  const MochiGit = window.MochiGit;
  const [A, Z] = ['\ue000', '\ue001']; // 私用区的字，正常文字里不会有
  const TOKEN = new RegExp(`${A}(\\d+)${Z}`, 'g');
  const list = []; // 编号 → { tex, block }
  const ids = new Map();
  const html = new Map(); // 编号 → 排好的
  let loading = null;

  function token(tex, block) {
    const t = tex.trim();
    const k = (block ? 'b' : 'i') + t;
    if (!ids.has(k)) ids.set(k, list.push({ tex: t, block }) - 1);
    return `${A}${ids.get(k)}${Z}`;
  }

  function load() {
    if (!loading)
      loading = new Promise((ok, no) => {
        const css = document.createElement('link');
        css.rel = 'stylesheet';
        css.href = 'vendor/katex/katex.min.css';
        const js = document.createElement('script');
        js.src = 'vendor/katex/katex.min.js';
        js.onload = ok;
        js.onerror = no;
        document.head.append(css, js);
      }).then(
        () =>
          document.querySelectorAll('.math-wait').forEach((el) => {
            const i = Number((/^math-(\d+)$/.exec(el.id) || [])[1]); // 别人写的内容里也能有这个类名，编号对得上的才是我们放的
            if (list[i]) el.outerHTML = one(i);
          }),
        () => (loading = null)
      );
    return loading;
  }

  // 一个公式 → HTML。还没加载好：先放原文，好了再换；写错的公式也显示原文
  function one(i) {
    const { tex, block } = list[i];
    const cls = `math${block ? ' math-b' : ''}`;
    if (!window.katex) {
      load();
      return `<span class="${cls} math-wait" id="math-${i}">${MochiGit.esc(tex)}</span>`;
    }
    if (!html.has(i)) {
      let out;
      try {
        out = window.katex.renderToString(tex, { displayMode: block, throwOnError: true, strict: 'ignore', trust: false, maxExpand: 300, maxSize: 30, output: 'html' });
      } catch {
        out = `<code>${MochiGit.esc(tex)}</code>`;
      }
      html.set(i, `<span class="${cls}" role="math" aria-label="${MochiGit.esc(tex)}">${out}</span>`);
    }
    return html.get(i);
  }

  // Markdown 里的公式 → 记号。代码里的不动。brackets：\( \)、\[ \] 也算（AI 常这样写）
  const CODE = /(^|\n)[ \t]*(`{3,}|~{3,})([^\n]*)\n([\s\S]*?)(?:\n[ \t]*\2[ \t]*(?=\n|$)|$)|(`+)(?!`)[\s\S]*?[^`]\5(?!`)/g;
  const INLINE = /(^|[^\\$\w])\$(?=[^\s$])((?:\\[\s\S]|[^\\$\n])+?)\$(?![\d$\w])/g;
  function math(text, brackets) {
    let t = text.replace(/(^|[^\\])\$\$([\s\S]{1,6000}?)\$\$/g, (m, pre, x) => (x.trim() ? pre + token(x, true) : m));
    if (brackets) t = t.replace(/\\\[([\s\S]{1,6000}?)\\\]/g, (m, x) => (x.trim() ? token(x, true) : m)).replace(/\\\(([\s\S]{1,2000}?)\\\)/g, (m, x) => (x.trim() ? token(x, false) : m));
    return t.replace(INLINE, (m, pre, x) => (/\s$/.test(x) ? m : pre + token(x, false)));
  }
  MochiGit.mathOut = function (md, brackets) {
    const s = String(md || '').replace(/[\ue000\ue001]/g, '');
    if (!/\$|\\[([]|(```|~~~)\s*math/.test(s)) return s;
    let out = '';
    let at = 0;
    for (const m of s.matchAll(CODE)) {
      out += math(s.slice(at, m.index), brackets);
      out += m[2] && /^\s*(math|latex|tex)\s*$/i.test(m[3]) ? `${m[1]}\n${token(m[4], true)}\n` : m[0];
      at = m.index + m[0].length;
    }
    return out + math(s.slice(at), brackets);
  };
  MochiGit.mathBack = (h) => (h.includes(A) ? h.replace(TOKEN, (_m, i) => (list[i] ? one(Number(i)) : '')) : h);

  // GitHub 排好的 HTML 里，公式包在 <math-renderer> 里，写着原文
  MochiGit.mathTags = (h) =>
    String(h || '').replace(/[\ue000\ue001]/g, '').replace(/<math-renderer\b([^>]*)>([\s\S]*?)<\/math-renderer>/gi, (m, attr, x) => {
      const box = document.createElement('textarea'); // 只用来把 &lt; 这类换回来，不会当成标签
      box.innerHTML = x.replace(/<[^>]*>/g, '');
      const raw = box.value.trim();
      const block = /display-math/.test(attr) || raw.startsWith('$$');
      const tex = raw.replace(/^\$\$?`?|`?\$\$?$/g, '');
      return tex.trim() ? token(tex, block) : m;
    });
  MochiGit.mathInDom = function (root) {
    const walk = document.createTreeWalker(root, 4);
    const nodes = [];
    while (walk.nextNode()) if (walk.currentNode.data.includes(A)) nodes.push(walk.currentNode);
    for (const n of nodes) {
      const t = document.createElement('template');
      t.innerHTML = MochiGit.mathBack(MochiGit.esc(n.data));
      n.replaceWith(t.content);
    }
    return root;
  };
})();
