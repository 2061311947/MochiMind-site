// MochiGit · Author: LiuZeen
// 年度回顾：「我的 2026」。数据在 src/main/year-review.js 算好；这里画成一张张卡片，能存成一张图发给别人。
(function () {
  'use strict';
  const MochiGit = window.MochiGit;
  const { esc, icons, api } = MochiGit;
  const int = (n) => Number(n || 0).toLocaleString('en-US');
  const WEEK = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
  const md = (d) => `${Number(d.slice(5, 7))} 月 ${Number(d.slice(8, 10))} 日`;
  const hours = (s) => (s < 3600 ? `${Math.round(s / 60)} 分钟` : `${(s / 3600).toFixed(s < 36000 ? 1 : 0).replace(/\.0$/, '')} 小时`);
  const monthPoints = (m) => m.map((n, i) => ({ label: `${i + 1} 月`, n }));

  function card(cls, html) {
    const el = document.createElement('section');
    el.className = 'yr-card ' + cls;
    el.innerHTML = html;
    return el;
  }
  // 一行一条：名字、长条、数
  const barsHtml = (list, unit) => {
    const max = Math.max(...list.map((x) => x.n), 1);
    return `<div class="yr-bars">${list.map((x) => `<div class="yr-bar" title="${esc(x.name)}"><span>${esc(x.name)}</span><b>${int(x.n)}${unit}</b><i style="width:${Math.max(3, (x.n / max) * 100)}%"></i></div>`).join('')}</div>`;
  };

  function draw(page, r) {
    const c = r.contributions;
    const box = document.createElement('div');
    box.className = 'yr';
    const cover = card('yr-cover', `<div class="yr-y">${r.year}</div><div class="yr-who">${esc(r.name)} 的这一年</div>${r.upTo ? `<div class="yr-up">到 ${md(r.upTo)}为止</div>` : ''}<div class="yr-titles">${r.titles.map((t) => `<div><b>${esc(t.name)}</b><span>${esc(t.why)}</span></div>`).join('')}</div>${MochiGit.mascotSlot ? `<span class="yr-art" aria-hidden="true">${MochiGit.mascotSlot('wave', { idle: 'blink look wave' })}</span>` : ''}`);
    const work = card('', `<div class="yr-k">在 GitHub 上</div><div class="yr-n">${int(c.total)}<em>次贡献</em></div><div class="yr-chart"></div><div class="yr-lines">${[
      c.active && `有 <b>${c.active}</b> 天在写${c.elapsed ? `，占了 ${Math.round((c.active / c.elapsed) * 100)}%` : ''}`,
      c.streak.n > 1 && `最长连着 <b>${c.streak.n}</b> 天：${md(c.streak.from)}到 ${md(c.streak.to)}`,
      c.best && `最忙的一天是 <b>${md(c.best.date)}</b>，${int(c.best.n)} 次`,
      c.weekday >= 0 && `最常在<b>${WEEK[c.weekday]}</b>写`,
      r.hidden && `其中 ${int(r.hidden)} 次在私有仓库里`,
    ].filter(Boolean).map((t) => `<div>${t}</div>`).join('')}</div>`);
    if (c.total) work.querySelector('.yr-chart').append(MochiGit.barChart(monthPoints(c.months), { unit: ' 次', name: '每月贡献' }));
    const parts = [['提交', r.commits], ['PR', r.prs], ['Issue', r.issues], ['评审', r.reviews]];
    const four = card('yr-four', parts.map(([t, n]) => `<div><b>${int(n)}</b><span>${t}</span></div>`).join(''));
    const repos = r.repos.length ? card('', `<div class="yr-k">写得最多的仓库</div>${barsHtml(r.repos, '')}<div class="yr-note">按提交数</div>`) : null;
    const s = r.stars;
    const stars = card('', s.n ? `<div class="yr-k">星标</div><div class="yr-n">${int(s.n)}<em>个新收藏</em></div><div class="yr-chart"></div><div class="yr-lines">${[s.first && `第一个是 <b>${esc(s.first.full_name)}</b>，${md(s.first.date)}`, s.top && `最火的是 <b>${esc(s.top.full_name)}</b>，${MochiGit.fmtNum(s.top.stars)} star`].filter(Boolean).map((t) => `<div>${t}</div>`).join('')}</div>${s.langs.length ? `<div class="yr-sub">收藏最多的语言</div>${barsHtml(s.langs.slice(0, 5), '')}` : ''}` : `<div class="yr-k">星标</div><div class="yr-lines"><div>这一年还没有新的收藏。</div></div>`);
    if (s.n) stars.querySelector('.yr-chart').append(MochiGit.barChart(monthPoints(s.months), { unit: ' 个', name: '每月新收藏' }));
    const read = r.reading || r.annots || r.asks ? card('', `<div class="yr-k">读书、提问</div>${r.reading ? `<div class="yr-n">${hours(r.reading.sec)}<em>在阅读窗口里</em></div>` : ''}<div class="yr-lines">${[
      r.reading && `${r.reading.days} 天打开过，读了 <b>${r.reading.docs}</b> 份`,
      r.reading && r.reading.top && `读得最久的是 <b>${esc(r.reading.top.title)}</b>，${hours(r.reading.top.sec)}`,
      r.annots && `划了 <b>${int(r.annots)}</b> 处重点`,
      r.asks && `问了 AI <b>${int(r.asks)}</b> 个问题`,
    ].filter(Boolean).map((t) => `<div>${t}</div>`).join('')}</div>`) : null;
    const foot = card('yr-foot', `<div class="row"><button class="btn primary" data-yr="save">${MochiGit.isMobile ? '做成一张图' : '存成图片…'}</button>${MochiGit.isMobile ? '' : '<button class="btn" data-yr="copy">复制图片</button>'}</div>${r.years.length > 1 ? `<div class="yr-years">${r.years.slice(0, 12).map((y) => `<button class="chip ${y === r.year ? 'on' : ''}" data-year="${y}">${y}</button>`).join('')}</div>` : ''}<div class="help">贡献、提交这些数来自 GitHub；星标、阅读、提问是在这台${MochiGit.isMobile ? '手机' : '电脑'}上数的，不会上传。</div>`);
    box.append(...[cover, work, four, repos, stars, read, foot].filter(Boolean));
    page.replaceChildren(box);
  }

  // ---------- 存成一张图 ----------
  async function picture(r) {
    const css = getComputedStyle(document.documentElement);
    const v = (n, d) => css.getPropertyValue(n).trim() || d;
    const T = { bg: v('--bg', '#fdf8f1'), card: v('--surface', '#fff'), line: v('--border', '#eadfd2'), text: v('--text-1', '#33261d'), sub: v('--text-3', '#8a7565'), brand: v('--brand', '#2b6cc4') };
    const W = 1080;
    const P = 64;
    const c = document.createElement('canvas');
    c.width = W;
    const font = (px, w = 400) => `${w} ${px}px "Segoe UI", "Microsoft YaHei UI", "PingFang SC", sans-serif`;
    const logo = await new Promise((res) => {
      const img = new Image();
      img.onload = () => res(img);
      img.onerror = () => res(null);
      api('yearLogo').then((u) => (img.src = u), () => res(null));
    });
    // 画两遍：第一遍只量有多高，第二遍真的画
    const paint = (g, real) => {
      let y = P;
      const text = (t, x, size, color, w, max) => {
        g.font = font(size, w);
        g.fillStyle = color;
        let s = String(t);
        if (max && g.measureText(s).width > max) {
          while (s.length > 1 && g.measureText(s + '…').width > max) s = s.slice(0, -1);
          s += '…';
        }
        if (real) g.fillText(s, x, y);
        return g.measureText(s).width;
      };
      const boxAt = (h, fn) => {
        const top = y;
        if (real) {
          g.fillStyle = T.card;
          g.strokeStyle = T.line;
          g.lineWidth = 2;
          g.beginPath();
          g.roundRect(P, top, W - P * 2, h, 28);
          g.fill();
          g.stroke();
        }
        fn(top);
        y = top + h + 28;
      };
      const plot = (list, top, h) => {
        const max = Math.max(...list, 1);
        const w = (W - P * 2 - 80) / list.length;
        list.forEach((n, i) => {
          const k = Math.max(n ? 6 : 2, (n / max) * h);
          if (real) {
            g.fillStyle = n ? T.brand : T.line;
            g.beginPath();
            g.roundRect(P + 40 + i * w + w * 0.18, top + h - k, w * 0.64, k, [8, 8, 0, 0]);
            g.fill();
          }
          y = top + h + 34;
          g.textAlign = 'center';
          text(i + 1, P + 40 + i * w + w / 2, 20, T.sub);
          g.textAlign = 'left';
        });
      };
      g.textBaseline = 'alphabetic';
      g.textAlign = 'left';
      y += 120;
      text(r.year, P, 150, T.brand, 800);
      if (real && logo) g.drawImage(logo, W - P - 150, y - 135, 150, 150);
      y += 64;
      text(`${r.name} 的这一年`, P, 44, T.text, 650, W - P * 2 - 180);
      if (r.upTo) {
        y += 42;
        text(`到 ${md(r.upTo)}为止`, P, 26, T.sub);
      }
      y += 48;
      let x = P;
      for (const t of r.titles) {
        g.font = font(28, 650);
        const w = Math.max(g.measureText(t.name).width, ((g.font = font(22)), g.measureText(t.why).width)) + 48;
        if (x + w > W - P) {
          x = P;
          y += 116;
        }
        if (real) {
          g.fillStyle = T.card;
          g.strokeStyle = T.brand;
          g.lineWidth = 3;
          g.beginPath();
          g.roundRect(x, y, w, 96, 24);
          g.fill();
          g.stroke();
        }
        const at = y;
        y = at + 42;
        text(t.name, x + 24, 28, T.brand, 700);
        y = at + 76;
        text(t.why, x + 24, 22, T.sub);
        y = at;
        x += w + 20;
      }
      y += 96 + 32;
      const k = r.contributions;
      boxAt(430, (top) => {
        y = top + 92;
        const w = text(int(k.total), P + 40, 76, T.text, 750);
        text('次贡献', P + 40 + w + 16, 30, T.sub);
        plot(k.months, top + 130, 170);
        y = top + 392;
        text([k.active && `${k.active} 天在写`, k.streak.n > 1 && `最长连着 ${k.streak.n} 天`, k.best && `最忙的一天 ${md(k.best.date)}`, k.weekday >= 0 && `最常在${WEEK[k.weekday]}`].filter(Boolean).join('　·　'), P + 40, 24, T.sub, 400, W - P * 2 - 80);
      });
      boxAt(150, (top) => {
        const w = (W - P * 2) / 4;
        [['提交', r.commits], ['PR', r.prs], ['Issue', r.issues], ['评审', r.reviews]].forEach(([t, n], i) => {
          g.textAlign = 'center';
          y = top + 74;
          text(int(n), P + w * i + w / 2, 46, T.text, 700);
          y = top + 114;
          text(t, P + w * i + w / 2, 24, T.sub);
          g.textAlign = 'left';
        });
      });
      const rows = (list, top) => {
        const max = Math.max(...list.map((q) => q.n), 1);
        list.forEach((q, i) => {
          y = top + i * 52 + 28;
          text(q.name, P + 40, 26, T.text, 400, 420);
          const full = W - P * 2 - 80 - 440 - 110;
          if (real) {
            g.fillStyle = T.brand;
            g.beginPath();
            g.roundRect(P + 40 + 440, y - 18, Math.max(8, (q.n / max) * full), 20, 10);
            g.fill();
          }
          g.textAlign = 'right';
          text(int(q.n), W - P - 40, 26, T.text, 600);
          g.textAlign = 'left';
        });
      };
      if (r.repos.length) boxAt(96 + r.repos.length * 52 + 20, (top) => {
        y = top + 58;
        text('写得最多的仓库', P + 40, 26, T.sub);
        rows(r.repos, top + 84);
      });
      if (r.stars.n) boxAt(150 + Math.min(4, r.stars.langs.length) * 52 + 24, (top) => {
        y = top + 86;
        const w = text(int(r.stars.n), P + 40, 60, T.text, 750);
        text('个新收藏', P + 40 + w + 16, 28, T.sub);
        if (r.stars.top) {
          g.textAlign = 'right';
          text(`最火的是 ${r.stars.top.full_name}`, W - P - 40, 24, T.sub, 400, 520);
          g.textAlign = 'left';
        }
        rows(r.stars.langs.slice(0, 4), top + 124);
      });
      const more = [r.reading && `读了 ${hours(r.reading.sec)}、${r.reading.docs} 份文献`, r.annots && `划了 ${int(r.annots)} 处重点`, r.asks && `问了 AI ${int(r.asks)} 个问题`].filter(Boolean);
      if (more.length) boxAt(40 + more.length * 48 + 16, (top) => more.forEach((t, i) => {
        y = top + 66 + i * 48;
        text(t, P + 40, 30, T.text, 550);
      }));
      y += 26;
      text(`@${r.login}　·　用 MochiGit 做的　mochimind.cc/git`, P, 24, T.sub);
      return y + P - 10;
    };
    const g0 = c.getContext('2d');
    c.height = Math.ceil(paint(g0, false));
    const g = c.getContext('2d');
    g.fillStyle = T.bg;
    g.fillRect(0, 0, c.width, c.height);
    paint(g, true);
    return c.toDataURL('image/png');
  }
  MochiGit.yearPicture = picture; // 测试用

  MochiGit.openYear = async function (openSubpage, year) {
    const page = openSubpage(year ? `我的 ${year}` : '年度回顾');
    page.innerHTML = MochiGit.skeleton('正在翻这一年的记录…', { rows: 6, avatar: false });
    let r;
    try {
      r = await api('getYear', year || 0);
    } catch (err) {
      page.innerHTML = MochiGit.errorView ? MochiGit.errorView(err) : `<div class="error-box">${esc(MochiGit.errorText(err))}</div>`;
      return;
    }
    if (!page.isConnected) return;
    document.querySelector('#subpage-title').textContent = `我的 ${r.year}`;
    draw(page, r);
    page.addEventListener('click', async (e) => {
      const y = e.target.closest('[data-year]');
      if (y) return Number(y.dataset.year) !== r.year && MochiGit.openYear(openSubpage, Number(y.dataset.year));
      const b = e.target.closest('[data-yr]');
      if (!b) return;
      b.disabled = true;
      try {
        const png = await picture(r);
        if (MochiGit.isMobile) {
          // 手机上没有「另存为」：把图放出来，长按就能存
          const m = document.createElement('div');
          m.className = 'modal-mask';
          m.innerHTML = '<div class="modal yr-pic" role="dialog" aria-label="做好的图"><div class="modal-title">长按图片保存</div><div class="modal-body"><img alt="年度回顾"></div><div class="modal-foot"><button class="btn primary">好了</button></div></div>';
          m.querySelector('img').src = png;
          m.querySelector('button').addEventListener('click', () => m.remove());
          MochiGit.onMaskClick(m, () => m.remove());
          document.body.append(m);
        } else if (b.dataset.yr === 'copy') {
          await api('copyYear', png);
          MochiGit.toast('图片复制好了，去聊天窗口里粘贴');
        } else {
          const out = await api('saveYear', png, r.year);
          if (out) MochiGit.toast('存好了：' + out.file, false, { label: '打开所在文件夹', run: () => api('revealExport', out.file).catch(() => {}) });
        }
      } catch (err) {
        MochiGit.toast(MochiGit.errorText(err), true);
      }
      b.disabled = false;
    });
  };
})();
