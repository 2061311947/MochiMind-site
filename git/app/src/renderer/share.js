// MochiGit · Author: LiuZeen
// 「分享」：把一个仓库做成一张带二维码的图片，发到微信、QQ 里，对方扫一下就能打开。图在本机画，不上传。
(function () {
  'use strict';
  const MochiGit = window.MochiGit;
  const { esc, icons, api } = MochiGit;
  const W = 900;
  const P = 56;

  const load = (src) => new Promise((ok) => {
    if (!src) return ok(null);
    const img = new Image();
    if (/^https:/.test(src)) img.crossOrigin = 'anonymous'; // 头像要画进图里再导出，得是允许这样用的
    img.onload = () => ok(img);
    img.onerror = () => ok(null);
    img.src = src;
  });
  const colors = () => {
    const css = getComputedStyle(document.documentElement);
    const v = (n, d) => css.getPropertyValue(n).trim() || d;
    return { bg: v('--bg', '#fdf8f1'), card: v('--surface', '#fff'), line: v('--border', '#eadfd2'), text: v('--text-1', '#33261d'), sub: v('--text-3', '#8a7667'), brand: v('--brand-500', v('--brand', '#2a6fbe')), soft: v('--brand-soft', '#e8f2fd') };
  };
  const font = (px, w = 400) => `${w} ${px}px "Segoe UI", "Microsoft YaHei UI", "PingFang SC", sans-serif`;

  // 按宽度折行：英文按词，中文按字；最多几行，放不下的用省略号
  function wrap(g, text, width, max) {
    const out = [];
    let line = '';
    for (const w of String(text).replace(/\s+/g, ' ').match(/[\u2e80-\uffef]|[^\s\u2e80-\uffef]+\s?|\s/g) || []) {
      if (line && g.measureText(line + w.trimEnd()).width > width) {
        out.push(line.trimEnd());
        line = '';
        if (out.length === max) break;
      }
      line += w;
      while (g.measureText(line.trimEnd()).width > width && line.length > 1) {
        let n = line.length;
        while (n > 1 && g.measureText(line.slice(0, n)).width > width) n--;
        out.push(line.slice(0, n));
        line = line.slice(n);
        if (out.length === max) break;
      }
      if (out.length === max) break;
    }
    if (out.length < max && line.trim()) out.push(line.trimEnd());
    else if (out.length === max && line.trim()) {
      let s = out[max - 1];
      while (s && g.measureText(s + '…').width > width) s = s.slice(0, -1);
      out[max - 1] = s + '…';
    }
    return out;
  }

  // r：仓库信息；words：自己写的推荐语
  async function draw(r, words) {
    const T = colors();
    const url = `https://github.com/${r.real_name || r.full_name}`;
    const qr = MochiGit.qr(url);
    const [logo, face] = await Promise.all([api('yearLogo').then(load, () => null), load(r.owner && r.owner.avatar_url)]);
    const c = document.createElement('canvas');
    c.width = W;
    const paint = (g, real) => {
      let y = P;
      const text = (t, x, size, color, w) => {
        g.font = font(size, w);
        g.fillStyle = color;
        if (real) g.fillText(t, x, y);
        return g.measureText(t).width;
      };
      const [owner, name] = r.full_name.split('/');
      const left = face ? P + 108 : P;
      if (face && real) {
        g.save();
        g.beginPath();
        g.roundRect(P, y, 84, 84, 24);
        g.clip();
        g.drawImage(face, P, y, 84, 84);
        g.restore();
      }
      y += 30;
      text(owner, left, 26, T.sub);
      g.font = font(46, 750);
      const names = wrap(g, name, W - P - left, 2);
      for (const n of names) {
        y += 50;
        text(n, left, 46, T.text, 750);
      }
      y = Math.max(y, P + 84) + 24;
      const about = MochiGit.zhText(r.description) || r.description;
      if (about) {
        g.font = font(28);
        for (const l of wrap(g, about, W - P * 2, 4)) {
          y += 42;
          text(l, P, 28, T.text);
        }
        y += 14;
      }
      y += 48;
      let x = P;
      for (const t of [`★ ${MochiGit.fmtNum(r.stargazers_count)}`, r.language, ...(r.topics || []).slice(0, 3)].filter(Boolean)) {
        g.font = font(23, 550);
        const w = g.measureText(t).width + 36;
        if (x + w > W - P) break;
        if (real) {
          g.fillStyle = T.soft;
          g.beginPath();
          g.roundRect(x, y - 31, w, 44, 22);
          g.fill();
        }
        text(t, x + 18, 23, T.brand, 550);
        x += w + 14;
      }
      y += 46;
      const top = y;
      const Q = 210;
      const wide = W - P * 2 - Q - 100;
      g.font = font(27);
      const say = words ? wrap(g, words, wide, 7) : [];
      const h = Math.max(Q + 60, say.length * 40 + 60);
      if (real) {
        g.fillStyle = T.card;
        g.strokeStyle = T.line;
        g.lineWidth = 2;
        g.beginPath();
        g.roundRect(P, top, W - P * 2, h, 28);
        g.fill();
        g.stroke();
        // 二维码底下一定是白的，深色主题里也扫得出来
        const cell = Math.floor(Q / (qr.size + 4));
        const all = cell * (qr.size + 4);
        const [qx, qy] = [W - P - 30 - all, top + (h - all) / 2];
        g.fillStyle = '#fff';
        g.beginPath();
        g.roundRect(qx, qy, all, all, 10);
        g.fill();
        g.fillStyle = '#1b1410';
        for (let j = 0; j < qr.size; j++) for (let i = 0; i < qr.size; i++) if (qr.dark(i, j)) g.fillRect(qx + (i + 2) * cell, qy + (j + 2) * cell, cell, cell);
      }
      if (say.length) say.forEach((l, i) => {
        y = top + 58 + i * 40;
        text(l, P + 34, 27, T.text);
      });
      else {
        y = top + h / 2 - 8;
        text('扫一下，在 GitHub 上打开', P + 34, 28, T.text, 600);
        y += 40;
        text(url.replace('https://', '').slice(0, 40), P + 34, 22, T.sub);
      }
      y = top + h + 60;
      if (real && logo) g.drawImage(logo, P, y - 32, 44, 44);
      text('用 MochiGit 分享　mochimind.cc/git', logo ? P + 58 : P, 22, T.sub);
      return y + P - 18;
    };
    c.height = Math.ceil(paint(c.getContext('2d'), false));
    const g = c.getContext('2d');
    g.textBaseline = 'alphabetic';
    g.fillStyle = colors().bg;
    g.fillRect(0, 0, c.width, c.height);
    paint(g, true);
    try {
      return c.toDataURL('image/png');
    } catch {
      return draw({ ...r, owner: {} }, words); // 头像不让导出：不画头像
    }
  }
  MochiGit.shareCard = draw; // 测试用

  MochiGit.openShare = async function (r) {
    const m = document.createElement('div');
    m.className = 'modal-mask';
    m.innerHTML = `<div class="modal sh" role="dialog" aria-label="分享 ${esc(r.full_name)}"><div class="modal-title">分享 ${esc(r.full_name)}</div><div class="sh-pic"><img alt="分享卡片"></div>
      <textarea class="input" rows="2" maxlength="300" placeholder="写一句推荐的话（可以不写）" aria-label="推荐的话"></textarea>
      <div class="modal-acts sh-acts"><button class="btn small ghost" data-sh="ai" title="让你设置的 AI 用一句话介绍它">${icons.sparkles}让 AI 写一句</button><span class="grow"></span><button class="btn" data-sh="link">复制链接</button>${MochiGit.isMobile ? '' : '<button class="btn" data-sh="save">存成图片…</button><button class="btn primary" data-sh="copy">复制图片</button>'}</div>${MochiGit.isMobile ? '<div class="help">长按图片保存。</div>' : ''}</div>`;
    const ta = m.querySelector('textarea');
    let png = '';
    let timer = null;
    const again = async () => {
      png = await draw(r, ta.value.trim());
      m.querySelector('img').src = png;
    };
    const close = () => {
      m.remove();
      document.removeEventListener('keydown', onKey, true);
    };
    const onKey = (e) => {
      if (e.key !== 'Escape' || e.isComposing) return;
      e.preventDefault();
      e.stopPropagation();
      close();
    };
    document.addEventListener('keydown', onKey, true);
    MochiGit.onMaskClick(m, close);
    ta.addEventListener('input', () => {
      clearTimeout(timer);
      timer = setTimeout(() => again().catch(() => {}), 300);
    });
    m.addEventListener('click', async (e) => {
      const b = e.target.closest('[data-sh]');
      if (!b) return;
      b.disabled = true;
      try {
        if (b.dataset.sh === 'ai') {
          const t = await api('aiRepoBrief', r.full_name);
          ta.value = (t && t.text) || t || '';
          await again();
        } else if (b.dataset.sh === 'link') {
          await api('copyText', `https://github.com/${r.real_name || r.full_name}`);
          MochiGit.toast('链接复制好了');
        } else if (b.dataset.sh === 'copy') {
          await again();
          await api('copyYear', png);
          MochiGit.toast('图片复制好了，去聊天窗口里粘贴');
        } else {
          await again();
          const out = await api('savePicture', png, `${r.full_name.replace('/', '-')}.png`);
          if (out) MochiGit.toast('存好了：' + out.file, false, { label: '打开所在文件夹', run: () => api('revealExport', out.file).catch(() => {}) });
        }
      } catch (err) {
        MochiGit.toast(MochiGit.errorText(err), true);
      }
      b.disabled = false;
    });
    document.body.append(m);
    await again().catch((err) => (close(), MochiGit.toast(MochiGit.errorText(err), true)));
  };
})();
