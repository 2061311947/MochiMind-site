// MochiGit · Author: LiuZeen
// 看文件时的几样：表格文件（CSV、TSV）排成表格；每一行是谁、哪条提交写的。
(function () {
  'use strict';
  const MochiGit = window.MochiGit;
  const { esc, api } = MochiGit;
  const ROWS = 1000;
  const COLS = 60;

  // ---------- 表格 ----------
  // 引号里可以有逗号、换行，两个引号是一个引号。分隔符看第一行里哪个最多
  function parse(text, sep) {
    const rows = [];
    let row = [];
    let cell = '';
    let quoted = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (quoted) {
        if (c !== '"') cell += c;
        else if (text[i + 1] === '"') (cell += '"'), i++;
        else quoted = false;
      } else if (c === '"' && !cell) quoted = true;
      else if (c === sep) row.push(cell), (cell = '');
      else if (c === '\n') {
        row.push(cell);
        rows.push(row);
        [row, cell] = [[], ''];
      } else if (c !== '\r') cell += c;
    }
    if (cell || row.length) rows.push([...row, cell]);
    return rows.filter((r) => r.length > 1 || r[0]);
  }
  const sepOf = (name, text) => {
    if (/\.tsv$/i.test(name)) return '\t';
    const head = text.slice(0, text.indexOf('\n') < 0 ? undefined : text.indexOf('\n')).replace(/"[^"]*"/g, '');
    return [',', ';', '\t', '|'].map((c) => [head.split(c).length, c]).sort((a, b) => b[0] - a[0])[0][1];
  };
  MochiGit.parseTable = (name, text) => parse(String(text).replace(/^\ufeff/, ''), sepOf(name, text.replace(/^\ufeff/, '')));
  MochiGit.isTable = (name) => /\.(csv|tsv)$/i.test(name);

  MochiGit.tableView = function (name, text) {
    const rows = MochiGit.parseTable(name, text);
    const box = document.createElement('div');
    box.className = 'tb';
    if (!rows.length) return (box.innerHTML = '<div class="empty">表格是空的。</div>'), box;
    const [head, ...data] = rows;
    const cols = Math.min(COLS, Math.max(...rows.slice(0, 200).map((r) => r.length)));
    const num = (v) => /^\s*[-+]?[\d,]*\.?\d+(e[-+]?\d+)?%?\s*$/i.test(v || '');
    const right = Array.from({ length: cols }, (_x, i) => data.slice(0, 50).filter((r) => r[i]).every((r) => num(r[i])) && data.slice(0, 50).some((r) => r[i]));
    let sort = null; // [列, 1 | -1]
    const draw = () => {
      let list = data;
      if (sort) {
        const [c, dir] = sort;
        const val = (r) => (right[c] ? Number(String(r[c] || '').replace(/[,%]/g, '')) : r[c] || '');
        list = data.slice().sort((a, b) => (val(a) < val(b) ? -1 : val(a) > val(b) ? 1 : 0) * dir);
      }
      const cells = (r, tag) => Array.from({ length: cols }, (_x, i) => (tag === 'th' ? `<th class="${right[i] ? 'n' : ''}" aria-sort="${sort && sort[0] === i ? (sort[1] > 0 ? 'ascending' : 'descending') : 'none'}"><button data-col="${i}" title="按这一列排">${esc(r[i] || '')}${sort && sort[0] === i ? (sort[1] > 0 ? ' ↑' : ' ↓') : ''}</button></th>` : `<td class="${right[i] ? 'n' : ''}">${esc(r[i] === undefined ? '' : r[i])}</td>`)).join('');
      box.innerHTML = `<div class="tb-info">${data.length.toLocaleString('en-US')} 行，${Math.max(cols, head.length)} 列${data.length > ROWS ? `，先显示前 ${ROWS} 行` : ''}</div><div class="tb-wrap"><table><thead><tr><th class="i"></th>${cells(head, 'th')}</tr></thead><tbody>${list.slice(0, ROWS).map((r, i) => `<tr><td class="i">${i + 1}</td>${cells(r, 'td')}</tr>`).join('')}</tbody></table></div>`;
    };
    draw();
    box.addEventListener('click', (e) => {
      const b = e.target.closest('[data-col]');
      if (!b) return;
      const c = Number(b.dataset.col);
      sort = !sort || sort[0] !== c ? [c, 1] : sort[1] > 0 ? [c, -1] : null;
      const at = box.querySelector('.tb-wrap').scrollLeft;
      draw();
      box.querySelector('.tb-wrap').scrollLeft = at;
    });
    return box;
  };

  // ---------- 每一行是谁写的 ----------
  // pre：画好的代码；列在左边加一条，同一条提交的几行合在一起。openCommit(sha)
  MochiGit.blameView = async function (pre, full, path, ref, alive, openCommit) {
    const r = await api('getBlame', full, path, ref);
    if (!alive() || !pre.isConnected) return;
    const lines = pre.querySelectorAll('.ln');
    const now = Date.now();
    pre.classList.add('blame');
    for (const x of r.ranges) {
      for (let n = x.from; n <= Math.min(x.to, lines.length); n++) {
        const el = document.createElement('span');
        el.className = `bl${n === x.from ? ' first' : ''}`;
        const years = (now - Date.parse(x.time)) / 31536e6;
        el.style.setProperty('--age', String(Math.max(0.12, 1 - Math.min(1, years / 3)).toFixed(2))); // 越新颜色越深
        if (n === x.from) {
          el.innerHTML = `<button data-bl="${esc(x.sha)}" title="${esc(`${x.title}\n${x.user} · ${MochiGit.chatTime(x.time)}`)}"><b>${esc(x.user)}</b><i>${esc(MochiGit.relTime(x.time))}</i></button>`;
        }
        lines[n - 1].prepend(el);
      }
    }
    pre.addEventListener('click', (e) => {
      const b = e.target.closest('[data-bl]');
      if (b) openCommit(b.dataset.bl);
    });
  };
})();
