// MochiGit · Author: LiuZeen
// 「把文件夹传上去」「新建仓库」：主面板「我的仓库」里的两个按钮。不用装 git：选文件夹 → 看清楚传什么、不传什么 → 传。
// 真正读文件、传文件的在主进程（publish-ipc.js、repo-upload.js）。
(function () {
  'use strict';
  const MochiGit = window.MochiGit;
  const { esc, icons, api } = MochiGit;
  const int = (n) => Number(n).toLocaleString('en-US');
  const size = (n) => MochiGit.fmtSize(n);
  const seg = (key, items, value) => `<div class="seg" data-seg="${key}" role="radiogroup">${items.map(([v, t]) => `<button role="radio" data-v="${v}" class="${v === value ? 'on' : ''}" aria-checked="${v === value}">${t}</button>`).join('')}</div>`;
  const EYES = [['private', '只有我看得见'], ['public', '公开，所有人都能看']];

  // ---------- 新建一个空的仓库 ----------
  // ctx：{ done(full) 建好以后 }
  MochiGit.newRepoForm = function (body, ctx) {
    const s = { eye: 'private', readme: true };
    body.innerHTML = `<div class="up form"><label>名字（英文、数字、横线）<input class="input" id="nr-name" maxlength="100" spellcheck="false" placeholder="my-project"></label>
      <label>简介（可以不写）<input class="input" id="nr-desc" maxlength="350"></label>
      <div class="opt-lbl">谁能看</div>${seg('eye', EYES, s.eye)}
      <label class="inline"><input type="checkbox" id="nr-readme" checked> 放一个 README（说明文件）进去</label>
      <div class="row"><button class="btn primary" id="nr-go">建好它</button></div>
      <div class="help">已经有项目文件夹了？返回去用「把文件夹传上去」，会一起建好仓库。</div></div>`;
    const $ = (q) => body.querySelector(q);
    body.addEventListener('click', async (e) => {
      const b = e.target.closest('[data-seg] [data-v]');
      if (b) {
        s.eye = b.dataset.v;
        return b.parentElement.querySelectorAll('button').forEach((x) => {
          x.classList.toggle('on', x === b);
          x.setAttribute('aria-checked', String(x === b));
        });
      }
      const go = e.target.closest('#nr-go');
      if (!go) return;
      go.disabled = true;
      try {
        const r = await api('createRepo', { name: $('#nr-name').value, description: $('#nr-desc').value, isPrivate: s.eye === 'private', readme: $('#nr-readme').checked });
        MochiGit.toast('仓库建好了');
        ctx.done(r.full_name);
      } catch (err) {
        go.disabled = false;
        MochiGit.toast(MochiGit.errorText(err), true);
      }
    });
    $('#nr-name').focus({ preventScroll: true });
  };

  // ---------- 传文件夹 ----------
  // ctx：{ repos() 能写的仓库 [{ full_name }], done(full) }
  MochiGit.uploadPage = function (body, ctx) {
    let job = null; // 看过的文件夹
    let to = 'new';
    let eye = 'private';
    let cmp = null;
    let cmpFor = '';
    let busy = false;
    const off = new Set(); // 不传的
    const $ = (q) => body.querySelector(q);
    const alive = () => body.isConnected;

    async function start() {
      job = cmp = null;
      body.innerHTML = `<div class="up"><div class="up-drop" tabindex="0" role="button">${icons.folderPlus}<b>把项目文件夹拖到这里</b><span>或者点一下选一个</span></div>
        <div class="help">不用装 git。会先让你看清楚传哪些、不传哪些：.gitignore 里写的、node_modules 这类不传，像密码和密钥的默认不传。</div><div class="up-known"></div></div>`;
      const known = await api('upKnown').catch(() => []);
      if (!alive() || job || !known.length) return;
      $('.up-known').innerHTML = `<div class="opt-lbl">以前传过的</div>${known.map((k) => `<div class="up-k"><div class="mid"><b>${esc(k.dir.split(/[\\/]/).pop())}</b><span title="${esc(k.dir)}">${k.there ? `→ ${esc(k.full)}，${esc(MochiGit.relTime(k.at))}传过` : '文件夹不在了'}</span></div>${k.there ? `<button class="btn small" data-again="${esc(k.dir)}">看看改了什么</button>` : `<button class="btn small ghost" data-forget="${esc(k.dir)}">不记了</button>`}</div>`).join('')}`;
    }

    async function look(dir) {
      body.innerHTML = MochiGit.skeleton('正在看这个文件夹里有什么…', { rows: 5, avatar: false });
      try {
        job = await api('upScan', dir);
      } catch (err) {
        if (!alive()) return;
        MochiGit.toast(MochiGit.errorText(err), true);
        return start();
      }
      off.clear();
      cmp = null;
      job.files.filter((f) => f.flag).forEach((f) => off.add(f.path));
      to = job.known ? 'old' : 'new';
      if (alive()) draw();
    }

    const fileRow = (f) => `<label class="up-f ${f.flag ? 'warn' : ''}"><input type="checkbox" data-f="${esc(f.path)}" ${off.has(f.path) ? '' : 'checked'}><span>${esc(f.path)}</span><em>${size(f.size)}</em></label>`;
    function draw() {
      const secret = job.files.filter((f) => f.flag);
      const rest = job.files.filter((f) => !f.flag);
      const names = ctx.repos();
      if (job.known && !names.includes(job.known)) names.unshift(job.known);
      const on = job.files.filter((f) => !off.has(f.path));
      body.innerHTML = `<div class="up form"><div class="up-head">${icons.folder}<div class="mid"><b>${esc(job.name)}</b><span title="${esc(job.dir)}">${int(on.length)} 个文件，${size(on.reduce((n, f) => n + f.size, 0))}${job.ignored ? `；跳过了 ${int(job.ignored)} 个不用传的` : ''}</span></div><button class="btn small" data-act="other">换一个</button></div>
        ${secret.length ? `<div class="up-warn"><b>这 ${secret.length} 个像是密码、密钥，默认不传</b>${secret.slice(0, 60).map(fileRow).join('')}<span>传到公开的仓库里，几分钟内就会被人拿去用。确定没事的才勾上。</span></div>` : ''}
        ${job.big.length ? `<div class="up-warn plain"><b>这 ${job.big.length} 个太大，GitHub 收不了，不传</b>${job.big.slice(0, 20).map((f) => `<div class="up-f"><span>${esc(f.path)}</span><em>${size(f.size)}</em></div>`).join('')}</div>` : ''}
        ${rest.length ? `<details class="up-all"><summary>看看都有哪些文件（可以去掉不想传的）</summary><div>${rest.slice(0, 1000).map(fileRow).join('')}${rest.length > 1000 ? `<div class="help">还有 ${int(rest.length - 1000)} 个没列出来，也会传。</div>` : ''}</div></details>` : ''}
        <div class="opt-lbl">传到哪</div>${seg('to', [['new', '新建一个仓库'], ['old', '更新已有的仓库']], to)}
        <div class="up-to"></div>
        <label>说明这次传了什么<input class="input" id="up-msg" maxlength="300" value="${to === 'new' ? '第一次上传' : '更新文件'}"></label>
        <div class="row"><button class="btn primary" id="up-go">传上去</button></div></div>`;
      drawTo(names);
    }

    function drawTo(names = ctx.repos()) {
      const box = $('.up-to');
      if (to === 'new') {
        box.innerHTML = `<label>仓库名（英文、数字、横线）<input class="input" id="up-name" maxlength="100" spellcheck="false" value="${esc(job.name.replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^[-.]+|[-.]+$/g, ''))}" placeholder="my-project"></label><label>简介（可以不写）<input class="input" id="up-desc" maxlength="350"></label><div class="opt-lbl">谁能看</div>${seg('eye', EYES, eye)}`;
        return;
      }
      if (job.known && !names.includes(job.known)) names.unshift(job.known);
      box.innerHTML = names.length ? `<label>哪个仓库<select class="input" id="up-repo"><option value="">选一个…</option>${names.map((n) => `<option ${n === (cmpFor || job.known) ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select></label><div class="up-cmp"></div>` : '<div class="help">你还没有能写的仓库，选「新建一个仓库」。</div>';
      if (names.length && $('#up-repo').value) compare($('#up-repo').value);
    }

    async function compare(full) {
      const box = $('.up-cmp');
      cmp = null;
      cmpFor = full;
      if (!full) return void (box.innerHTML = '');
      box.innerHTML = '<div class="muted">正在和仓库里的比…</div>';
      try {
        const r = await api('upCompare', job.id, full);
        if (cmpFor !== full || !box.isConnected) return;
        cmp = r;
        const list = (rows) => rows.slice(0, 200).map((p) => `<div class="up-f"><span>${esc(p)}</span></div>`).join('') + (rows.length > 200 ? `<div class="help">还有 ${rows.length - 200} 个</div>` : '');
        const part = (word, rows) => (rows.length ? `<details class="up-all"><summary>${word} ${int(rows.length)} 个</summary><div>${list(rows)}</div></details>` : '');
        box.innerHTML = `${!r.added.length && !r.changed.length ? `<div class="up-same">${icons.check}和仓库里的一样，没有要传的</div>` : ''}${part('新的', r.added)}${part('改过的', r.changed)}<div class="help">没变的 ${int(r.same)} 个不用再传。会提交到 ${esc(r.branch)} 分支。</div>
          ${r.extra.length ? `<label class="inline"><input type="checkbox" id="up-del"> 仓库里多出来的 ${int(r.extra.length)} 个也删掉</label>${part('多出来的', r.extra)}` : ''}`;
      } catch (err) {
        if (cmpFor === full && box.isConnected) box.innerHTML = MochiGit.errorBox(esc(MochiGit.errorText(err)));
      }
    }

    async function go(btn) {
      const leak = job.files.filter((f) => f.flag && !off.has(f.path));
      const o = { skip: [...off], leak: leak.map((f) => f.path), message: $('#up-msg').value.trim() };
      let full = '';
      if (to === 'old') {
        full = $('#up-repo') ? $('#up-repo').value : '';
        if (!full) return MochiGit.toast('先选一个仓库');
        if (!cmp) return MochiGit.toast('等它比完');
        o.only = [...cmp.added, ...cmp.changed];
        o.remove = $('#up-del') && $('#up-del').checked ? cmp.extra : [];
        o.branch = cmp.branch;
        if (!o.only.filter((p) => !off.has(p)).length && !o.remove.length) return MochiGit.toast('没有要传的');
        const ok = await MochiGit.confirmDialog({ title: '更新仓库', message: `把 ${o.only.filter((p) => !off.has(p)).length} 个文件传到 ${full} 的 ${cmp.branch} 分支${o.remove.length ? `，并从仓库里删掉 ${o.remove.length} 个` : ''}？会合成一条提交。${leak.length ? `\n\n注意：里面有 ${leak.length} 个像密码或密钥的文件。` : ''}`, okText: '传上去', danger: !!(o.remove.length || leak.length) });
        if (!ok) return;
      } else {
        const name = $('#up-name').value.trim();
        if (!name) return MochiGit.toast('给仓库起个名字');
        const ok = await MochiGit.confirmDialog({ title: '新建仓库并上传', message: `新建${eye === 'public' ? '公开' : '私有'}仓库 ${name}，把 ${job.files.length - off.size} 个文件传上去？${eye === 'public' ? '\n公开的仓库，所有人都能看到里面的内容。' : ''}${leak.length ? `\n\n注意：里面有 ${leak.length} 个像密码或密钥的文件。` : ''}`, okText: '传上去', danger: !!leak.length });
        if (!ok) return;
      }
      btn.disabled = true;
      busy = true;
      try {
        if (to === 'new') {
          const r = await api('createRepo', { name: $('#up-name').value, description: $('#up-desc').value, isPrivate: eye === 'private', readme: true });
          full = r.full_name;
          o.branch = r.branch;
          to = 'old'; // 仓库已经建好了：后面要是断了，再点就是接着传到它
          cmpFor = job.known = full;
        }
        body.innerHTML = `<div class="up"><div class="up-run"><b>正在传到 ${esc(full)}</b><div class="lib-prog"><i style="width:0"></i></div><span class="up-now">准备中…</span><button class="btn small" data-act="stop">停下来</button></div></div>`;
        await api('upPush', job.id, full, o);
        if (!alive()) return MochiGit.toast(`${full} 传好了`);
        body.innerHTML = `<div class="up"><div class="up-run done">${icons.check}<b>传好了</b><span>${esc(full)}</span><div class="row"><button class="btn primary" data-open="${esc(full)}">打开看看</button><button class="btn" data-act="other">再传一个</button></div></div></div>`;
        ctx.done('');
      } catch (err) {
        if (!alive()) return;
        MochiGit.toast(MochiGit.errorText(err), true);
        draw();
      } finally {
        busy = false;
      }
    }

    const unsub = window.mochigit.onUpload((p) => {
      if (!alive()) return unsub();
      const bar = $('.up-run .lib-prog i');
      if (!job || p.id !== job.id || !bar) return;
      bar.style.width = `${p.total ? Math.round((p.done / p.total) * 100) : 100}%`;
      $('.up-now').textContent = p.phase === 'commit' ? '快好了，正在合成一条提交…' : `${int(p.done)} / ${int(p.total)} 个文件`;
    });

    body.addEventListener('click', async (e) => {
      const s = e.target.closest('[data-seg] [data-v]');
      if (s) {
        const key = s.closest('[data-seg]').dataset.seg;
        s.parentElement.querySelectorAll('button').forEach((x) => {
          x.classList.toggle('on', x === s);
          x.setAttribute('aria-checked', String(x === s));
        });
        if (key === 'eye') return void (eye = s.dataset.v);
        if (to === s.dataset.v) return;
        to = s.dataset.v;
        $('#up-msg').value = to === 'new' ? '第一次上传' : '更新文件';
        return drawTo();
      }
      if (e.target.closest('.up-drop')) {
        const f = await api('upPick').catch((err) => MochiGit.toast(MochiGit.errorText(err), true));
        return f && look(f.path);
      }
      const again = e.target.closest('[data-again]');
      if (again) return look(again.dataset.again);
      const forget = e.target.closest('[data-forget]');
      if (forget) return api('upForget', forget.dataset.forget).then(start, () => {});
      const open = e.target.closest('[data-open]');
      if (open) return ctx.done(open.dataset.open);
      const act = e.target.closest('[data-act]');
      if (act && act.dataset.act === 'other') return start();
      if (act && act.dataset.act === 'stop') return void ((act.disabled = true), api('upStop', job.id));
      const g = e.target.closest('#up-go');
      if (g && !busy) go(g);
    });
    body.addEventListener('keydown', (e) => e.target.matches('.up-drop') && (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), e.target.click()));
    body.addEventListener('change', (e) => {
      if (e.target.dataset.f !== undefined) {
        e.target.checked ? off.delete(e.target.dataset.f) : off.add(e.target.dataset.f);
        const on = job.files.filter((f) => !off.has(f.path));
        $('.up-head span').firstChild.textContent = `${int(on.length)} 个文件，${size(on.reduce((n, f) => n + f.size, 0))}${job.ignored ? `；跳过了 ${int(job.ignored)} 个不用传的` : ''}`;
      }
      if (e.target.id === 'up-repo') compare(e.target.value);
    });
    for (const ev of ['dragenter', 'dragover'])
      body.addEventListener(ev, (e) => {
        if (busy || !e.dataTransfer || ![...e.dataTransfer.types].includes('Files')) return;
        e.preventDefault();
        e.stopPropagation();
        const d = $('.up-drop');
        if (d) d.classList.add('over');
      });
    body.addEventListener('dragleave', (e) => !body.contains(e.relatedTarget) && $('.up-drop') && $('.up-drop').classList.remove('over'));
    body.addEventListener('drop', async (e) => {
      if (busy || !e.dataTransfer.files.length) return;
      e.preventDefault();
      e.stopPropagation();
      try {
        const f = await api('allowFile', e.dataTransfer.files[0]);
        if (!f.isDir) return MochiGit.toast('拖一个文件夹进来，不是单个文件');
        look(f.path);
      } catch (err) {
        MochiGit.toast(MochiGit.errorText(err), true);
      }
    });
    start();
  };
})();
