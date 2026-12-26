// MochiGit · Author: LiuZeen
// 「数据总览」：自己的仓库最近怎么样。star、最近 30 天涨的、14 天里多少人看和克隆、一共下载多少次。主面板「我的仓库」里打开。
(function () {
  'use strict';
  const MochiGit = window.MochiGit;
  const { esc, icons, api } = MochiGit;
  const int = (n) => Number(n || 0).toLocaleString('en-US');
  const SORT = [['stars', 'star'], ['views', '访问'], ['downloads', '下载']];
  let last = null; // { r, at }

  // ctx：{ open(full, tab) }
  MochiGit.myStatsPage = async function (body, ctx) {
    let by = localStorage.getItem('mochigit.stats.by') || 'stars';
    const draw = (r) => {
      const t = r.total;
      const rows = r.rows.slice().sort((a, b) => (b[by] || 0) - (a[by] || 0) || (a.full_name < b.full_name ? -1 : 1));
      const top = Math.max(1, ...rows.map((x) => x[by] || 0));
      body.innerHTML = `<div class="ms"><div class="ms-tiles">${[[t.stars, 'star', t.star30 ? `30 天 +${int(t.star30)}` : ''], [t.views, '14 天访问', ''], [t.clones, '14 天克隆', ''], [t.downloads, '一共下载', '']].map(([n, w, more]) => `<div class="tile"><b title="${int(n)}">${MochiGit.fmtNum(n)}</b><span>${w}</span>${more ? `<em>${more}</em>` : ''}</div>`).join('')}</div>
        <div class="ms-bar"><span>按</span>${SORT.map(([k, w]) => `<button class="chip ${k === by ? 'on' : ''}" data-by="${k}" aria-pressed="${k === by}">${w}</button>`).join('')}<span class="grow"></span><button class="icon-btn" data-again title="重新数一遍" aria-label="重新数一遍">${icons.refresh}</button></div>
        ${rows.map((x) => `<button class="ms-row" data-full="${esc(x.full_name)}"><span class="ms-n">${esc(x.full_name)}${x.isPrivate ? `<i title="私有">${icons.lock}</i>` : ''}</span><span class="ms-bg"><i style="width:${Math.max(1, ((x[by] || 0) / top) * 100)}%"></i></span><span class="ms-m">★ ${int(x.stars)}${x.star30 ? ` <em>+${int(x.star30)}</em>` : ''} · ${x.views === null ? '看不到访问量' : `访问 ${int(x.views)}（${int(x.visitors)} 人） · 克隆 ${int(x.clones)}`}${x.downloads ? ` · 下载 ${int(x.downloads)}` : ''}</span></button>`).join('')}
        <div class="help">访问和克隆是最近 14 天的，GitHub 只留这么多；每次打开，MochiGit 会接着记在本机，点进仓库的「概况」能看到更久的。${r.more ? `还有 ${r.more} 个没列出来（只看最近更新的 40 个）。` : ''}</div></div>`;
    };
    const load = async () => {
      body.innerHTML = MochiGit.skeleton('正在一个个数…', { rows: 6, avatar: false });
      const off = window.mochigit.onMyStats ? window.mochigit.onMyStats((p) => {
        const t = body.querySelector('.sk-caption');
        if (t) t.textContent = `正在数第 ${p.done} / ${p.total} 个…`;
      }) : () => {};
      try {
        const r = await api('getMyStats');
        last = { r, at: Date.now() };
        if (body.isConnected) r.rows.length ? draw(r) : (body.innerHTML = MochiGit.emptyHtml('你还没有自己的仓库', 'repo'));
      } catch (err) {
        if (body.isConnected) body.innerHTML = MochiGit.errorView(err);
      } finally {
        off();
      }
    };
    body.addEventListener('click', (e) => {
      const b = e.target.closest('[data-by]');
      if (b) {
        by = b.dataset.by;
        localStorage.setItem('mochigit.stats.by', by);
        return draw(last.r);
      }
      if (e.target.closest('[data-again]')) return load();
      const row = e.target.closest('[data-full]');
      if (row) ctx.open(row.dataset.full, 'overview');
    });
    last && Date.now() - last.at < 600000 ? draw(last.r) : load();
  };
})();
