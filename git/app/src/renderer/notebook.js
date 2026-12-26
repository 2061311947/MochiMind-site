// MochiGit · Author: LiuZeen
// Jupyter 笔记本（.ipynb）排好版看：文字、代码、运行结果里的字和图。只看，不运行。
(function () {
  'use strict';
  const MochiGit = window.MochiGit;
  const { esc } = MochiGit;
  const join = (v) => (Array.isArray(v) ? v.join('') : String(v == null ? '' : v));
  const ANSI = /\u001b\[[0-9;]*m/g; // 报错信息里的终端颜色

  function outputHtml(o) {
    const d = o.data || {};
    for (const t of ['image/png', 'image/jpeg', 'image/gif']) {
      const b = join(d[t]).replace(/\s/g, '');
      if (b && /^[A-Za-z0-9+/=]+$/.test(b)) return `<img src="data:${t};base64,${b}" alt="运行结果">`;
    }
    if (d['image/svg+xml']) return `<img src="data:image/svg+xml;charset=utf-8,${esc(encodeURIComponent(join(d['image/svg+xml'])))}" alt="运行结果">`;
    if (d['text/html']) return `<div class="md">${MochiGit.sanitize(join(d['text/html']))}</div>`;
    if (d['text/markdown']) return `<div class="md">${MochiGit.renderMarkdown(join(d['text/markdown']))}</div>`;
    const text = o.output_type === 'error' ? join(o.traceback && o.traceback.join('\n')) || `${o.ename}: ${o.evalue}` : join(o.text || d['text/plain']);
    if (!text.trim()) return '';
    const lines = text.replace(ANSI, '').split('\n');
    return `<pre>${esc(lines.slice(0, 200).join('\n'))}${lines.length > 200 ? `\n…（后面还有 ${lines.length - 200} 行）` : ''}</pre>`;
  }

  // 返回一个片段；不是笔记本就抛错，由调用的地方改成看源码
  MochiGit.notebookView = function (text) {
    const box = document.createElement('div');
    let nb;
    try {
      nb = JSON.parse(text);
      if (!Array.isArray(nb.cells)) throw new Error('旧格式');
    } catch {
      box.innerHTML = '<div class="empty">这个笔记本读不出来（可能是很旧的格式），点「源码」看原文。</div>';
      return box;
    }
    const lang = ((nb.metadata && (nb.metadata.language_info || nb.metadata.kernelspec)) || {}).name || 'python';
    const file = { r: 'a.r', julia: 'a.jl', javascript: 'a.js', typescript: 'a.ts' }[String(lang).toLowerCase()] || 'a.py';
    for (const c of nb.cells) {
      const src = join(c.source);
      const el = document.createElement('div');
      el.className = 'nb-cell';
      if (c.cell_type === 'code') {
        const html = MochiGit.highlightLines(src, file);
        const outs = (c.outputs || []).map(outputHtml).filter(Boolean);
        if (!src.trim() && !outs.length) continue;
        el.classList.add('nb-code');
        el.innerHTML = `<div class="nb-in"><i>${c.execution_count ? `[${Number(c.execution_count) || ''}]` : ''}</i><pre>${html ? html.join('\n') : esc(src)}</pre></div>${outs.map((h) => `<div class="nb-out">${h}</div>`).join('')}`;
      } else if (c.cell_type === 'markdown') {
        // 附在单元格里的图片：![](attachment:a.png)
        const md = src.replace(/attachment:([^)\s"]+)/g, (m, name) => {
          const a = c.attachments && c.attachments[decodeURIComponent(name)];
          const type = a && Object.keys(a).find((t) => /^image\/(png|jpeg|gif)$/.test(t));
          return type ? `data:${type};base64,${join(a[type]).replace(/\s/g, '')}` : m;
        });
        el.innerHTML = MochiGit.renderMarkdown(md);
      } else el.innerHTML = `<pre>${esc(src)}</pre>`;
      box.append(el);
    }
    return box;
  };
})();
