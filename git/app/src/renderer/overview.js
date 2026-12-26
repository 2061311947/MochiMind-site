// MochiGit · Author: LiuZeen
// 仓库窗口的「概况」：star 走势、语言、下载量，自己的仓库还有访问量和自动构建。
(function () {
  'use strict';
  const MochiGit = window.MochiGit;
  const { esc, icons } = MochiGit;
  const int = (n) => Number(n || 0).toLocaleString('zh-CN');
  const md = (d) => `${Number(d.slice(5, 7))}月${Number(d.slice(8, 10))}日`;

  // 柱状图：一组数、一种颜色。points: [{ label, n }]；鼠标移到哪一列就说那一列是多少，键盘 ← → 也行
  function bars(points, { unit = '', name = '' }) {
    const max = Math.max(1, ...points.map((p) => p.n));
    const box = document.createElement('div');
    box.className = 'chart';
    box.tabIndex = 0;
    box.setAttribute('role', 'img');
    box.setAttribute('aria-label', `${name}：从${points[0].label}到${points[points.length - 1].label}，最多 ${int(max)}${unit}，最近 ${int(points[points.length - 1].n)}${unit}`);
    box.innerHTML = `<div class="ch-max">${int(max)}</div><div class="ch-plot">${points.map((p) => `<div class="ch-col"><i style="height:${p.n > 0 ? Math.max(2, (p.n / max) * 100) : 0}%"></i></div>`).join('')}</div><div class="ch-x"><span>${esc(points[0].label)}</span><span>${esc(points[points.length - 1].label)}</span></div><div class="ch-tip" hidden></div>`;
    const plot = box.querySelector('.ch-plot');
    const tip = box.querySelector('.ch-tip');
    let at = -1;
    const show = (i) => {
      if (plot.children[at]) plot.children[at].classList.remove('on');
      at = i;
      tip.hidden = i < 0;
      if (i < 0) return;
      const col = plot.children[i];
      col.classList.add('on');
      tip.textContent = `${points[i].label}　${points[i].sign && points[i].n > 0 ? '+' : ''}${int(points[i].n)}${unit}`;
      const x = col.offsetLeft + col.offsetWidth / 2 + plot.offsetLeft;
      tip.style.left = Math.max(tip.offsetWidth / 2, Math.min(box.clientWidth - tip.offsetWidth / 2, x)) + 'px';
    };
    plot.addEventListener('pointermove', (e) => {
      const r = plot.getBoundingClientRect();
      show(Math.max(0, Math.min(points.length - 1, Math.floor(((e.clientX - r.left) / r.width) * points.length))));
    });
    plot.addEventListener('pointerleave', () => show(-1));
    box.addEventListener('blur', () => show(-1));
    box.addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      e.preventDefault();
      show(at < 0 ? points.length - 1 : Math.max(0, Math.min(points.length - 1, at + (e.key === 'ArrowRight' ? 1 : -1))));
    });
    return box;
  }

  MochiGit.barChart = bars; // 收藏页的阅读记录也用

  // [['2026-05-01', 12], …] → 最近 n 天；多于 31 天的按周加起来，柱子才看得清。最后一天（今天，还没满）不算
  function recent(list, n) {
    const days = list.slice(-n);
    if (n <= 31) return days.map(([d, v]) => ({ label: md(d), n: v, sign: true }));
    const out = [];
    for (let i = days.length; i > 0; i -= 7) {
      const w = days.slice(Math.max(0, i - 7), i);
      if (w.length < 7 && out.length) break;
      out.unshift({ label: `${md(w[0][0])}起的一周`, n: w.reduce((a, x) => a + x[1], 0), sign: true });
    }
    return out;
  }

  function section(title, sub) {
    const s = document.createElement('section');
    s.className = 'ov-sec';
    s.innerHTML = `<h3>${esc(title)}${sub ? ` <span>${esc(sub)}</span>` : ''}</h3>`;
    return s;
  }

  function starSection(o) {
    const s = section('star 走势');
    if (!o.history || o.history.length < 3) {
      s.insertAdjacentHTML('beforeend', '<div class="muted">GitHub 没有给这个仓库的 star 历史。</div>');
      return s;
    }
    const today = new Date().toISOString().slice(0, 10);
    const full = o.history.filter(([d]) => d < today);
    const born = String(o.created || '').slice(0, 10);
    const list = full.filter(([d]) => d >= born);
    const sum = (n) => list.slice(-n).reduce((a, x) => a + x[1], 0);
    const ranges = [[30, '30 天'], [90, '3 个月'], [210, '7 个月']].filter(([n], i) => !i || list.length > (i === 1 ? 31 : 91));
    s.insertAdjacentHTML('beforeend', `<div class="ov-line"><span>最近 7 天 <b>+${int(sum(7))}</b></span><span>30 天 <b>+${int(sum(30))}</b></span>${ranges.length > 1 ? `<div class="seg-tabs small">${ranges.map(([n, t], i) => `<button data-days="${n}" class="${i ? '' : 'on'}">${t}</button>`).join('')}</div>` : ''}</div><div class="ov-chart"></div>`);
    const draw = (n) => s.querySelector('.ov-chart').replaceChildren(bars(recent(list, n), { unit: ' 个', name: '新增 star' }));
    draw(30);
    s.addEventListener('click', (e) => {
      const b = e.target.closest('[data-days]');
      if (!b) return;
      s.querySelectorAll('[data-days]').forEach((x) => x.classList.toggle('on', x === b));
      draw(Number(b.dataset.days));
    });
    return s;
  }

  function langSection(o) {
    if (!o.languages.length) return null;
    const s = section('语言');
    const main = o.languages.filter((l) => l.pct >= 1).slice(0, 7);
    const rest = 100 - main.reduce((n, l) => n + l.pct, 0);
    if (rest > 0.4) main.push({ name: '其他', pct: rest });
    const color = (l) => (l.name === '其他' ? 'var(--gray-400)' : MochiGit.LANG_COLORS[l.name] || 'var(--gray-400)');
    s.insertAdjacentHTML('beforeend', `<div class="lang-bar" aria-hidden="true">${main.map((l) => `<i style="flex:${l.pct};background:${color(l)}"></i>`).join('')}</div><div class="lang-list">${main.map((l) => `<span><i style="background:${color(l)}"></i>${esc(l.name)} <b>${l.pct.toFixed(l.pct >= 10 ? 0 : 1)}%</b></span>`).join('')}</div>`);
    return s;
  }

  function trafficSection(o) {
    const t = o.traffic;
    if (!t) return null;
    const days = Object.entries(t.days || {}).sort((a, b) => (a[0] < b[0] ? -1 : 1));
    const s = section('访问量', '只有能管理这个仓库的人看得到');
    if (!days.length) {
      s.insertAdjacentHTML('beforeend', '<div class="muted">最近 14 天还没有人来看过。</div>');
      return s;
    }
    // 没有人来的日子 GitHub 不给，补成 0
    const map = new Map(days);
    const all = [];
    for (let d = days[0][0], last = days[days.length - 1][0]; d <= last && all.length < 900; d = new Date(Date.parse(d + 'T00:00:00Z') + 86400000).toISOString().slice(0, 10)) all.push([d, map.get(d) || [0, 0, 0, 0]]);
    const pick = (i) => recent(all.map(([d, v]) => [d, v[i]]), all.length > 31 ? Math.min(210, all.length) : 31).map((p) => ({ ...p, sign: false }));
    const sum = (i, n) => all.slice(-n).reduce((a, x) => a + x[1][i], 0);
    s.insertAdjacentHTML('beforeend', `<div class="ov-line"><span>最近 14 天：<b>${int(sum(0, 14))}</b> 次浏览</span><span><b>${int(sum(2, 14))}</b> 次克隆</span></div><div class="ov-two"><div><div class="ov-cap">浏览次数</div></div><div><div class="ov-cap">每天来了多少人</div></div></div>`);
    const two = s.querySelectorAll('.ov-two > div');
    two[0].append(bars(pick(0), { unit: ' 次', name: '浏览次数' }));
    two[1].append(bars(pick(1), { unit: ' 人', name: '访客' }));
    const list = (title, rows) => (rows.length ? `<div><div class="ov-cap">${title}</div>${rows.slice(0, 6).map((r) => `<div class="ov-row"><span title="${esc(r.title || r.name)}">${esc(r.name)}</span><b>${int(r.count)}</b></div>`).join('')}</div>` : '');
    const from = list('从哪里来', t.referrers);
    const what = list('看了什么', t.paths.map((p) => ({ name: p.path.split('/').slice(3).join('/') || '首页', title: p.title, count: p.count })));
    if (from || what) s.insertAdjacentHTML('beforeend', `<div class="ov-two">${from}${what}</div>`);
    s.insertAdjacentHTML('beforeend', `<div class="help">GitHub 只留 14 天。每次打开这里，MochiGit 会把看到的接着记在本机${all.length > 14 ? `，现在有 ${all.length} 天` : ''}。</div>`);
    return s;
  }

  function runSection(o, url) {
    if (!o.runs.length) return null;
    const s = section('自动构建', 'GitHub Actions');
    // 点一条：在软件里看每一步和日志（actions.js）；按着 Ctrl 点还是去浏览器
    s.insertAdjacentHTML('beforeend', `<div class="runs">${o.runs.map((r) => `<a href="${esc(r.url)}" class="run">${MochiGit.runChip(r.state)}<span class="rt" title="${esc(r.title)}">${esc(r.title || r.name)}</span><span class="rm">${esc(r.name)} · ${esc(r.branch)} · ${esc(MochiGit.relTime(r.time))}</span></a>`).join('')}</div><a class="ov-more" href="${esc(url)}/actions">看全部构建记录</a>`);
    return s;
  }

  // o：getOverview 的结果；releases：发布列表（算下载量），可能没有
  MochiGit.overviewView = function (o, repo, releases, more = []) {
    const box = document.createElement('div');
    box.className = 'ov';
    const downloads = (releases || []).reduce((n, r) => n + r.assets.reduce((a, x) => a + (x.downloads || 0), 0), 0);
    const tile = (n, word, title) => `<div class="tile" title="${esc(title || '')}"><b>${n}</b><span>${word}</span></div>`;
    const size = o.sizeKb >= 1048576 ? `${(o.sizeKb / 1048576).toFixed(1)} GB` : o.sizeKb >= 1024 ? `${Math.round(o.sizeKb / 1024)} MB` : `${o.sizeKb} KB`;
    box.innerHTML = `<div class="tiles">${tile(MochiGit.fmtNum(o.stars), 'star', int(o.stars))}${tile(MochiGit.fmtNum(o.forks), 'fork', int(o.forks))}${tile(MochiGit.fmtNum(o.watchers), '订阅', '订阅了通知的人')}${tile(MochiGit.fmtNum(o.issues), '没关的 Issue 和 PR')}${downloads ? tile(MochiGit.fmtNum(downloads), `最近 ${releases.length} 次发布的下载`, int(downloads)) : ''}</div>
      <div class="ov-facts">${[
        o.parent && `<span>从 <a href="https://github.com/${esc(o.parent)}">${esc(o.parent)}</a> fork 来的</span>`,
        o.homepage && `<span>${icons.link}<a href="${esc(o.homepage)}" data-out="1">${esc(o.homepage.replace(/^https?:\/\//, '').replace(/\/$/, ''))}</a></span>`,
        `<span>${icons.book}${o.license ? esc(o.license) : '没写许可证'}</span>`,
        o.created && `<span>${icons.clock}${esc(new Date(o.created).getFullYear() + ' 年 ' + (new Date(o.created).getMonth() + 1) + ' 月')}建的，${esc(MochiGit.relTime(o.pushed))}有更新</span>`,
        o.sizeKb > 0 && `<span>${icons.folder}${size}</span>`,
      ].filter(Boolean).join('')}</div>${o.topics.length ? `<div class="ov-topics">${o.topics.map((t) => `<a class="label" data-out="1" href="https://github.com/topics/${encodeURIComponent(t)}">${esc(t)}</a>`).join('')}</div>` : ''}`;
    const [first, ...rest] = more; // 体检排在数字下面；比较、类似的排在最后
    box.append(...[first, trafficSection(o), starSection(o), langSection(o), runSection(o, repo.html_url), ...rest].filter(Boolean));
    return box;
  };
})();
