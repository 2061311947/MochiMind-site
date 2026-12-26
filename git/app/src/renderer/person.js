// MochiGit · Author: LiuZeen
// 人物名片：点头像或名字弹出来。谁、关注者、这半年的贡献、最火的几个仓库。
(function () {
  'use strict';
  const MochiGit = window.MochiGit;
  const { esc, icons, api } = MochiGit;
  const cache = new Map(); // 用户名 → 资料（这次打开期间）
  let card = null;
  let turn = 0;

  function close() {
    if (!card) return;
    card.remove();
    card = null;
    turn++;
  }
  function place(anchor) {
    const r = anchor.getBoundingClientRect();
    const w = card.offsetWidth;
    const h = card.offsetHeight;
    const right = r.right + 8 + w <= innerWidth - 8;
    const x = right ? r.right + 8 : Math.max(8, Math.min(r.left, innerWidth - w - 8));
    const y = right ? r.top - 8 : r.bottom + 6 + h <= innerHeight - 8 ? r.bottom + 6 : r.top - h - 6;
    card.style.left = x + 'px';
    card.style.top = Math.max(8, Math.min(y, innerHeight - h - 8)) + 'px';
  }

  function yearHtml(y) {
    const weeks = y.weeks.slice(-26);
    const cells = weeks.map((w) => `<div class="pc-w">${w.map(([d, n, l]) => `<i class="l${l}" title="${esc(d)}：${n} 次贡献"></i>`).join('')}</div>`).join('');
    return `<div class="pc-year"><div class="pc-t">最近半年的贡献 <span>一年共 ${y.total.toLocaleString('zh-CN')} 次</span></div><div class="pc-cal" role="img" aria-label="一年共 ${y.total} 次贡献">${cells}</div></div>`;
  }

  function html(p) {
    const site = p.website && (/^https?:\/\//i.test(p.website) ? p.website : 'https://' + p.website);
    const lines = [
      p.company && `<div>${icons.users}<span>${esc(p.company)}</span></div>`,
      p.location && `<div>${icons.globe}<span>${esc(p.location)}</span></div>`,
      site && `<div>${icons.link}<a href="${esc(site)}">${esc(p.website.replace(/^https?:\/\//i, '').replace(/\/$/, ''))}</a></div>`,
      p.created && `<div>${icons.clock}<span>${new Date(p.created).getFullYear()} 年加入 GitHub</span></div>`,
    ].filter(Boolean);
    const num = (n, word) => (n == null ? '' : `<span><b>${MochiGit.fmtNum(n)}</b> ${word}</span>`);
    return `<div class="pc-head">${MochiGit.avatar(p.avatar_url, p.login)}<div class="pc-who"><div class="pc-name">${esc(p.name || p.login)}</div><div class="pc-login">@${esc(p.login)}${p.kind === 'org' ? ' · 组织' : p.kind === 'bot' ? ' · 机器人' : ''}</div></div></div>
      ${p.bio ? `<div class="pc-bio">${esc(p.bio)}</div>` : ''}${p.kind === 'bot' ? '<div class="pc-bio">这是一个机器人账号，自动发提交、提 PR。</div>' : `<div class="pc-nums">${num(p.followers, '关注者')}${num(p.following, '正在关注')}${num(p.repos, '公开仓库')}</div>`}
      ${lines.length ? `<div class="pc-lines">${lines.join('')}</div>` : ''}${p.year ? yearHtml(p.year) : ''}
      ${p.top && p.top.length ? `<div class="pc-top"><div class="pc-t">最受欢迎的仓库</div>${p.top.map((r) => `<button data-repo="${esc(r.full_name)}" title="${esc(r.full_name + (r.description ? '\n' + r.description : ''))}"><span class="n">${esc(r.full_name.split('/')[1])}</span><span class="s">${icons.star}${MochiGit.fmtNum(r.stars)}</span></button>`).join('')}</div>` : ''}
      <div class="pc-foot"><a class="btn small" data-out="1" href="${esc(p.url)}">GitHub 主页 ${icons.external}</a></div>`;
  }

  // anchor：点的是哪个元素，名片贴着它
  MochiGit.showPerson = async function (login, anchor) {
    if (!login) return;
    const same = card && card.dataset.login === login;
    close();
    if (same) return; // 再点一次收起来
    const my = ++turn;
    card = document.createElement('div');
    card.className = 'person';
    card.dataset.login = login;
    card.setAttribute('role', 'dialog');
    card.setAttribute('aria-label', `${login} 的名片`);
    card.tabIndex = -1;
    const p = cache.get(login);
    card.innerHTML = p ? html(p) : MochiGit.skeleton('正在看 TA 的资料…', { rows: 3 });
    document.body.append(card);
    place(anchor);
    card.focus({ preventScroll: true });
    if (p) return;
    try {
      const got = await api('getPerson', login);
      cache.set(login, got);
      if (my !== turn) return;
      card.innerHTML = html(got);
    } catch (err) {
      if (my !== turn) return;
      card.innerHTML = `<div class="pc-err">${esc(MochiGit.errorText(err))}</div>`;
    }
    if (anchor.isConnected) place(anchor);
  };

  document.addEventListener('mousedown', (e) => card && !card.contains(e.target) && !e.target.closest('[data-person], .msg .avatar, .who, .member, .feed-item .avatar') && close());
  document.addEventListener(
    'keydown',
    (e) => {
      if (e.key !== 'Escape' || !card) return;
      e.preventDefault();
      e.stopPropagation();
      close();
    },
    true
  );
  window.addEventListener('resize', close);
  document.addEventListener('scroll', (e) => card && !card.contains(e.target) && close(), true);
  document.addEventListener('click', (e) => {
    const b = card && e.target.closest('.person [data-repo]');
    if (!b) return;
    const full = b.dataset.repo;
    close();
    api('openRepo', full, 'readme').catch((err) => MochiGit.toast(MochiGit.errorText(err), true));
  });
})();
