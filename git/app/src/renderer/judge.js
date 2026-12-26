// MochiGit · Author: LiuZeen
// 「概况」里帮人拿主意的三块：体检、类似的项目、放在一起比。数据在 src/main/repo-judge.js。
(function () {
  'use strict';
  const MochiGit = window.MochiGit;
  const { esc, icons, api } = MochiGit;
  const MAX = 4;
  const picked = new Map(); // 仓库 → 要和它比的那几个，换个标签再回来还在

  const section = (title, sub = '') => {
    const s = document.createElement('section');
    s.className = 'ov-sec';
    s.innerHTML = `<h3>${title}${sub ? `<span>${sub}</span>` : ''}</h3>`;
    return s;
  };

  function health(full) {
    const s = section('体检', '帮你看看值不值得用');
    const body = document.createElement('div');
    body.innerHTML = MochiGit.skeleton('正在体检…', { rows: 3, avatar: false });
    s.append(body);
    api('getHealth', full).then(
      (r) => {
        const MARK = { ok: [icons.check, '没问题'], warn: ['!', '留意'], bad: [icons.close, '有问题'] };
        body.innerHTML = `<div class="hc">${r.items.map((x) => `<div class="hc-row ${x.level}"><i title="${MARK[x.level][1]}">${MARK[x.level][0]}</i><b>${esc(x.name)}</b><span>${esc(x.text)}</span></div>`).join('')}</div>`;
      },
      (err) => (body.innerHTML = MochiGit.errorView(err))
    );
    return s;
  }

  const days = (iso) => (iso ? MochiGit.relTime(iso) : '—');
  const int = (n) => Number(n).toLocaleString('en-US');
  // 每一行：名字、怎么写、谁最好（比大小用的数，越大越好；null = 不比）
  const ROWS = [
    ['star', (r) => int(r.stars), (r) => r.stars],
    ['30 天涨了', (r) => (r.star30 === null ? '—' : `+${int(r.star30)}`), (r) => r.star30],
    ['fork', (r) => int(r.forks), null],
    ['最近更新', (r) => (r.archived ? '已归档' : days(r.pushedAt)), (r) => (r.archived ? 0 : Date.parse(r.pushedAt))],
    ['三个月的提交', (r) => (r.commits90 === null ? '—' : int(r.commits90)), (r) => r.commits90],
    ['最近的版本', (r) => (r.release ? `${esc(r.release.tag)}<em>${esc(days(r.release.time))}</em>` : '没发布过'), (r) => (r.release ? Date.parse(r.release.time) : 0)],
    ['没关的 Issue', (r) => `${int(r.openIssues)}<em>处理了 ${r.openIssues + r.closedIssues ? Math.round((r.closedIssues / (r.openIssues + r.closedIssues)) * 100) : 0}%</em>`, (r) => (r.openIssues + r.closedIssues ? r.closedIssues / (r.openIssues + r.closedIssues) : null)],
    ['关一个要多久', (r) => (r.closeDays === null ? '—' : r.closeDays < 1 ? '不到一天' : `${Math.round(r.closeDays)} 天`), (r) => (r.closeDays === null ? null : -r.closeDays)],
    ['许可证', (r) => esc(r.license || '没写'), null],
    ['语言', (r) => esc(r.language || '—'), null],
    ['建了多久', (r) => days(r.createdAt).replace(/前$/, ''), null],
  ];
  function table(repos) {
    const best = (f) => {
      if (!f || repos.length < 2) return -1;
      const v = repos.map(f);
      const top = Math.max(...v.map((x) => (x === null || !Number.isFinite(x) ? -Infinity : x)));
      return Number.isFinite(top) && v.filter((x) => x === top).length === 1 ? v.indexOf(top) : -1;
    };
    return `<div class="vs-wrap"><table class="vs"><thead><tr><th></th>${repos.map((r, i) => `<th><button data-open="${esc(r.full_name)}" title="打开 ${esc(r.full_name)}">${MochiGit.avatar(r.avatar_url, r.full_name.split('/')[0], 'xs')}<span>${esc(r.full_name.split('/')[1])}</span></button>${i ? `<button class="icon-btn" data-off="${esc(r.full_name)}" title="不比这个了" aria-label="不比 ${esc(r.full_name)} 了">${icons.close}</button>` : ''}</th>`).join('')}</tr></thead>
      <tbody>${ROWS.map(([name, text, num]) => {
        const b = best(num);
        return `<tr><th>${name}</th>${repos.map((r, i) => `<td class="${i === b ? 'top' : ''}">${text(r)}</td>`).join('')}</tr>`;
      }).join('')}</tbody></table></div>`;
  }

  // ctx：{ full, topics, open(仓库) }
  MochiGit.judgeSections = function (ctx) {
    const { full } = ctx;
    const list = picked.get(full) || [];
    picked.set(full, list);
    const vs = section('放在一起比', '最多四个');
    vs.insertAdjacentHTML('beforeend', `<form class="vs-add"><input class="input" placeholder="owner/repo 或者 GitHub 地址" aria-label="要一起比的仓库" spellcheck="false"><button class="btn small">加上</button></form><div class="vs-body"></div>`);
    const input = vs.querySelector('input');
    const body = vs.querySelector('.vs-body');
    let turn = 0;
    async function draw() {
      const my = ++turn;
      near.querySelectorAll('[data-vs]').forEach((b) => ((b.textContent = list.includes(b.dataset.vs) ? '不比了' : '比一比'), b.classList.toggle('on', list.includes(b.dataset.vs))));
      if (!list.length) return void (body.innerHTML = '<div class="help">填一个同类的仓库，或者在下面「类似的项目」里点「比一比」。</div>');
      body.classList.add('busy');
      if (!body.querySelector('.vs')) body.innerHTML = MochiGit.skeleton('正在比…', { rows: 5, avatar: false });
      try {
        const r = await api('compareRepos', [full, ...list]);
        if (my !== turn) return;
        for (const m of r.missing) {
          list.splice(list.indexOf(m), 1);
          MochiGit.toast(`找不到 ${m}`, true);
        }
        body.innerHTML = table(r.repos);
      } catch (err) {
        if (my === turn) body.innerHTML = MochiGit.errorView(err);
      }
      body.classList.remove('busy');
    }
    const add = (name) => {
      if (name.toLowerCase() === full.toLowerCase()) return MochiGit.toast('就是现在这个仓库');
      if (list.some((x) => x.toLowerCase() === name.toLowerCase())) return MochiGit.toast('已经在比了');
      if (list.length >= MAX - 1) return MochiGit.toast('最多四个一起比，先去掉一个');
      list.push(name);
      draw();
    };
    const drop = (name) => {
      const i = list.indexOf(name);
      if (i >= 0) list.splice(i, 1);
      draw();
    };
    vs.querySelector('form').addEventListener('submit', (e) => {
      e.preventDefault();
      // 仓库里哪一页的网址都行，只取前面的 owner/repo
      const u = /^(?:https?:\/\/)?(?:www\.)?github\.com\/([^/\s]+\/[^/\s?#]+)/i.exec(input.value.trim());
      const name = u ? u[1].replace(/\.git$/i, '') : input.value.trim();
      if (!/^[A-Za-z0-9_-]+\/[A-Za-z0-9_.-]+$/.test(name)) return MochiGit.toast('写成 owner/repo 的样子，比如 vuejs/core');
      input.value = '';
      add(name);
    });
    vs.addEventListener('click', (e) => {
      const off = e.target.closest('[data-off]');
      if (off) return drop(off.dataset.off);
      const o = e.target.closest('[data-open]');
      if (o && o.dataset.open !== full) ctx.open(o.dataset.open);
    });

    // 类似的：搜索接口每分钟次数不多，点了才找
    const near = section('类似的项目', '主题一样的');
    const nb = document.createElement('div');
    nb.innerHTML = ctx.topics.length ? '<button class="btn small" data-find>找一找</button>' : '<div class="help">这个仓库没有写主题，找不了类似的。</div>';
    near.append(nb);
    near.addEventListener('click', async (e) => {
      const f = e.target.closest('[data-find]');
      if (f) {
        f.disabled = true;
        try {
          const r = await api('findSimilar', full, ctx.topics);
          nb.innerHTML = r.length
            ? r.map((x) => `<div class="near-row"><button class="near-go" data-open="${esc(x.full_name)}" title="${esc(x.full_name)}">${MochiGit.avatar(x.avatar_url, x.full_name.split('/')[0], 'xs')}<span class="near-mid"><b>${esc(x.full_name)}</b><em${MochiGit.zhAttr(x.description)}>${esc(MochiGit.zhText(x.description))}</em></span><span class="near-n">${icons.star}${MochiGit.fmtNum(x.stars)}</span></button><button class="btn small" data-vs="${esc(x.full_name)}">${list.includes(x.full_name) ? '不比了' : '比一比'}</button></div>`).join('')
            : '<div class="help">没有找到主题一样的仓库。</div>';
        } catch (err) {
          f.disabled = false;
          MochiGit.toast(MochiGit.errorText(err), true);
        }
        return;
      }
      const v = e.target.closest('[data-vs]');
      if (v) return list.includes(v.dataset.vs) ? drop(v.dataset.vs) : add(v.dataset.vs);
      const o = e.target.closest('[data-open]');
      if (o) ctx.open(o.dataset.open);
    });
    draw();
    return [health(full), MochiGit.depsSection(full), vs, near];
  };
})();
