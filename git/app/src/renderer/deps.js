// MochiGit · Author: LiuZeen
// 概况里的「依赖」：点一下才查。用了多少包、哪些有已知漏洞、升到哪个版本就好了、有没有许可证要留意的。
(function () {
  'use strict';
  const MochiGit = window.MochiGit;
  const { esc, icons, api } = MochiGit;
  const LV = { 4: ['bad', '严重'], 3: ['bad', '高'], 2: ['go', '中'], 1: ['off', '低'] };
  const got = new Map(); // 仓库 → 查过的结果，换个标签再回来还在

  MochiGit.depsSection = function (full) {
    const s = document.createElement('section');
    s.className = 'ov-sec';
    s.innerHTML = '<h3>依赖<span>用了哪些包，有没有已知的漏洞</span></h3><div class="dp"></div>';
    const box = s.querySelector('.dp');
    const row = (v) => `<div class="dp-row"><span class="rs ${LV[v.level][0]}"><i></i>${LV[v.level][1]}</span><div class="mid"><b>${esc(v.name)}${v.versions.length ? ` <em>${esc(v.versions.slice(0, 3).join('、'))}</em>` : ''}</b>${v.direct ? '<span class="dp-d">直接用的</span>' : ''}<div class="dp-t"${MochiGit.zhAttr(v.title)}>${esc(MochiGit.zhText(v.title))}</div><div class="dp-m">${v.fixed ? `升到 ${esc(v.fixed)} 就修好了` : '还没有修好的版本'} · <a href="${esc(v.url)}" data-out="1">看详情</a></div></div></div>`;
    function draw(r, all) {
      const n = (lv) => r.vulns.filter((v) => v.level === lv).length;
      const list = all ? r.vulns : r.vulns.slice(0, 6);
      box.innerHTML = `<div class="ov-line"><span>一共 <b>${r.total}</b> 个包${r.direct ? `，直接用的 <b>${r.direct}</b> 个` : ''}</span><span>${r.groups.map((g) => `${esc(g.name)} ${g.count}`).join(' · ')}</span></div>
        ${r.vulns.length ? `<div class="dp-sum">${icons.alertTriangle}有 ${r.vulns.length} 个已知漏洞：${[4, 3, 2, 1].filter(n).map((l) => `${LV[l][1]} ${n(l)}`).join('，')}</div>${list.map(row).join('')}${r.vulns.length > list.length ? `<button class="btn small" data-dp="all">看全部 ${r.vulns.length} 个</button>` : ''}` : `<div class="dp-ok">${icons.check}没有查到已知的漏洞</div>`}
        ${r.strict.length ? `<div class="help">许可证要留意：${r.strict.slice(0, 8).map((x) => `${esc(x.name)}（${esc(x.license)}）`).join('、')}${r.strict.length > 8 ? ` 等 ${r.strict.length} 个` : ''}。用了它们的代码再发布，自己的代码也得按同样的条件公开。</div>` : ''}
        <div class="help">来自 GitHub 的依赖图和安全公告。查的是仓库里写的版本，不一定影响你怎么用它。</div>`;
    }
    const start = () => (box.innerHTML = '<button class="btn small" data-dp="go">查一查</button>');
    box.addEventListener('click', async (e) => {
      const b = e.target.closest('[data-dp]');
      if (!b) return;
      if (b.dataset.dp === 'all') return draw(got.get(full), true);
      box.innerHTML = MochiGit.skeleton('正在查依赖和漏洞…', { rows: 3, avatar: false });
      try {
        const r = await api('getDeps', full);
        got.set(full, r);
        if (box.isConnected) draw(r);
      } catch (err) {
        if (!box.isConnected) return;
        start();
        box.insertAdjacentHTML('beforeend', `<div class="help">${esc(MochiGit.errorText(err))}</div>`);
      }
    });
    got.has(full) ? draw(got.get(full)) : start();
    return s;
  };
})();
