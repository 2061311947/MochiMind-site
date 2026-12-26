// MochiGit · Author: LiuZeen
// 「发新版本」：版本号、说明（自动列出改动，或者让 AI 写）、给人下载的文件。先看清楚再发。接在详情层上（detail.js）。
(function () {
  'use strict';
  const MochiGit = window.MochiGit;
  const { icons, esc, api } = MochiGit;

  MochiGit.detailViews.release = {
    title: () => '发新版本',
    loading: '正在看上一个版本…',
    fresh: true,
    load: (full) => api('relForm', full),
    url: (full) => `https://github.com/${full}/releases/new`,
    render(d, { v, body, foot, full, me, run, replace, changed, alive }) {
      const f = (v.ed = v.ed || { tag: d.next, name: '', body: '', files: [], prerelease: false, draft: false });
      const canFiles = !MochiGit.isMobile && !!window.mochigit.relPick;
      body.innerHTML = `<div class="ed-go rel">
        <div class="rel-two"><label>版本号<input class="input" id="rl-tag" maxlength="100" spellcheck="false" value="${esc(f.tag)}"></label><label>标题（空着就用版本号）<input class="input" id="rl-name" maxlength="200" value="${esc(f.name)}"></label></div>
        <div class="help">${d.lastTag ? `上一个版本是 ${esc(d.lastTag)}。` : '这是第一个版本。'}会在 ${esc(d.branch)} 分支现在的位置打上这个版本号。</div>
        <textarea class="input ed-more" id="rl-body" rows="12" placeholder="这次更新了什么，支持 Markdown" aria-label="更新说明"></textarea>
        <div class="row"><button class="btn small" data-rl="auto" title="列出上个版本以后合进来的改动">自动列出改动</button><button class="btn small" data-rl="ai" title="把上个版本以后的提交发给你设置的 AI，让它写成给用户看的说明">${icons.sparkles}让 AI 写</button><button class="btn small ghost" data-rl="view">预览</button></div>
        <div class="md rel-view hidden"></div>
        ${canFiles ? `<div class="rel-files"></div>` : ''}
        <label class="inline"><input type="checkbox" id="rl-pre" ${f.prerelease ? 'checked' : ''}> 这是测试版（预发布），不当成最新版本</label>
        <label class="inline"><input type="checkbox" id="rl-draft" ${f.draft ? 'checked' : ''}> 先存成草稿，不公开</label></div>`;
      const $ = (q) => body.querySelector(q);
      const text = $('#rl-body');
      text.value = f.body;
      const view = $('.rel-view');
      const list = $('.rel-files');
      const drawFiles = () => {
        if (!list) return;
        list.innerHTML = `<div class="opt-lbl">给人下载的文件</div>${f.files.map((x, i) => `<div class="up-f"><span title="${esc(x.path)}">${esc(x.name)}</span><em>${MochiGit.fmtSize(x.size)}</em><button class="icon-btn" data-off="${i}" title="不传这个" aria-label="不传 ${esc(x.name)}">${icons.close}</button></div>`).join('')}<button class="btn small" data-rl="files">${icons.filePlus}${f.files.length ? '再加几个' : '选文件，或者拖到这里'}</button>`;
      };
      drawFiles();
      const add = (xs) => {
        for (const x of xs) if (!x.isDir && !f.files.some((y) => y.path === x.path)) f.files.push(x);
        drawFiles();
      };
      body.oninput = () => Object.assign(f, { tag: $('#rl-tag').value.trim(), name: $('#rl-name').value, body: text.value, prerelease: $('#rl-pre').checked, draft: $('#rl-draft').checked });
      body.onclick = (e) => {
        const off = e.target.closest('[data-off]');
        if (off) return void (f.files.splice(Number(off.dataset.off), 1), drawFiles());
        const b = e.target.closest('[data-rl]');
        if (!b) return;
        const act = b.dataset.rl;
        if (act === 'view') {
          const on = view.classList.contains('hidden');
          view.classList.toggle('hidden', !on);
          text.classList.toggle('hidden', on);
          b.textContent = on ? '接着写' : '预览';
          if (on) view.innerHTML = MochiGit.renderMarkdown(text.value);
          return;
        }
        if (act === 'files') return void api('relPick').then(add, (err) => MochiGit.toast(MochiGit.errorText(err), true));
        run(b, async () => {
          let out;
          if (act === 'auto') {
            if (!f.tag) return MochiGit.toast('先写版本号');
            out = await api('relNotes', full, { tag: f.tag, target: d.branch, since: d.lastTag });
          } else {
            const c = d.lastTag ? await api('compare', full, d.lastTag, d.branch) : { commits: (await api('getFileHistory', full, '', d.branch, 1)).items };
            if (!c.commits.length) return MochiGit.toast('上个版本以后还没有新的提交');
            out = await api('aiDraft', 'release', `仓库：${full}\n新版本号：${f.tag}\n以往的发布说明：\n${d.names.slice(0, 3).map((x) => `【${x.name}】\n${x.body.slice(0, 900)}`).join('\n\n') || '（没有）'}\n\n上个版本 ${d.lastTag || '（没有）'} 以后的提交：\n${c.commits.slice(0, 300).map((x) => `- ${x.title}`).join('\n')}`);
            out.name = out.title;
          }
          if (!alive()) return;
          const had = text.value.trim();
          if (had && !(await MochiGit.confirmDialog({ title: '换掉现在写的说明？', message: '新写好的会盖掉你现在写的内容。', okText: '换掉' }))) return;
          text.value = out.body;
          if (!$('#rl-name').value.trim() && out.name && out.name !== f.tag) $('#rl-name').value = out.name;
          body.oninput();
        });
      };
      if (list) {
        body.ondragover = (e) => {
          if (![...e.dataTransfer.types].includes('Files')) return;
          e.preventDefault();
          list.classList.add('over');
        };
        body.ondragleave = (e) => !body.contains(e.relatedTarget) && list.classList.remove('over');
        body.ondrop = async (e) => {
          if (!e.dataTransfer.files.length) return;
          e.preventDefault();
          list.classList.remove('over');
          const files = [...e.dataTransfer.files];
          for (const x of files) await api('allowFile', x).then((r) => (r.isDir ? MochiGit.toast('文件夹传不了，先压缩成 zip') : add([r])), (err) => MochiGit.toast(MochiGit.errorText(err), true));
        };
      }

      foot.classList.remove('hidden');
      foot.innerHTML = '<div class="dt-acts ed-acts"><span class="grow rel-now"></span><button class="btn primary small" data-go="pub">发布</button></div>';
      let off = () => {};
      foot.onclick = (e) => {
        if (e.target.closest('[data-stop]')) return void api('relStop').catch(() => {});
        const b = e.target.closest('[data-go]');
        if (!b) return;
        run(b, async () => {
          body.oninput();
          if (!f.tag) return MochiGit.toast('写上版本号');
          const ok = await MochiGit.confirmDialog({ title: f.draft ? '存成草稿' : '发布新版本', message: `以 @${me()} 的身份，在 ${full} ${f.draft ? '存一个草稿' : '公开发布'} ${f.tag}${f.files.length ? `，带上 ${f.files.length} 个文件（${MochiGit.fmtSize(f.files.reduce((n, x) => n + x.size, 0))}）` : ''}？${f.draft ? '\n草稿只有你看得见。' : '\n订阅了这个仓库的人会收到通知。'}${!f.body.trim() ? '\n\n还没有写更新说明。' : ''}`, okText: f.draft ? '存草稿' : '发布' });
          if (!ok) return;
          if (f.files.length) {
            foot.querySelector('.rel-now').innerHTML = '<span class="up-now">正在传文件…</span><button class="btn small" data-stop>停下来</button>';
            off = window.mochigit.onRelease((p) => {
              const now = foot.querySelector('.up-now');
              if (p.full === full && now) now.textContent = `正在传 ${p.name}：${p.total ? Math.floor((p.done / p.total) * 100) : 0}%`;
            });
          }
          try {
            const r = await api('relPublish', full, { ...f, target: d.branch, files: f.files.map((x) => x.path) });
            MochiGit.toast(r.draft ? '草稿存好了，在 GitHub 上能看到' : `${r.tag} 发布好了`);
            changed('releases');
            replace('', '');
          } finally {
            off();
            const now = foot.querySelector('.rel-now');
            if (now) now.innerHTML = '';
          }
        });
      };
      $('#rl-tag').focus({ preventScroll: true });
    },
  };
})();
