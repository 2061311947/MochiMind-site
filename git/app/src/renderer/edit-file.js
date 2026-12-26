// MochiGit · Author: LiuZeen
// 改文件：写 → 看看改了什么 → 提交，或者提一个 PR。没有写权限的仓库会先 fork 到自己账号下（主进程 repo-edit.js）。
// 写到一半的存在本机，关掉再打开还在。接在详情层上（detail.js）。
(function () {
  'use strict';
  const MochiGit = window.MochiGit;
  const { icons, esc, api } = MochiGit;
  const KEEP = 'mochigit.edit.';
  const DRAFT_MAX = 300000;
  const DRAFTS = 12;

  // id：{ ref, path }；path 空着 = 新建，dir 是默认放在哪个文件夹
  MochiGit.editId = (ref, path, dir = '') => JSON.stringify(path ? { ref, path } : { ref, dir });
  const readId = (id) => {
    try {
      return JSON.parse(id);
    } catch {
      return {};
    }
  };
  const nameOf = (p) => p.slice(p.lastIndexOf('/') + 1);

  // ---------- 草稿 ----------
  const keyOf = (full, o) => `${KEEP}${full}|${o.ref}|${o.path || 'new:' + (o.dir || '')}`;
  function loadDraft(k) {
    try {
      return JSON.parse(localStorage.getItem(k) || 'null');
    } catch {
      return null;
    }
  }
  function saveDraft(k, d) {
    try {
      if (!d || d.text.length > DRAFT_MAX) return localStorage.removeItem(k);
      localStorage.setItem(k, JSON.stringify(d));
      const all = Object.keys(localStorage).filter((x) => x.startsWith(KEEP));
      if (all.length > DRAFTS) all.map((x) => [(loadDraft(x) || {}).at || 0, x]).sort((a, b) => a[0] - b[0]).slice(0, all.length - DRAFTS).forEach(([, x]) => localStorage.removeItem(x));
    } catch {
      /* 存不下就算了，还开着的那份不受影响 */
    }
  }

  // ---------- 编辑框：行号跟着滚；Tab 缩进，回车接着上一行的缩进；Esc 离开输入框 ----------
  function editor(host, text, onInput) {
    host.innerHTML = '<div class="ed-box"><div class="ed-gut" aria-hidden="true"><pre></pre></div><textarea class="ed-text" wrap="off" spellcheck="false" autocapitalize="off" autocorrect="off" aria-label="文件内容"></textarea></div>';
    const ta = host.querySelector('textarea');
    const nums = host.querySelector('.ed-gut pre');
    let shown = 0;
    const count = () => {
      const n = ta.value.split('\n').length;
      if (n === shown) return;
      shown = n;
      nums.textContent = Array.from({ length: n }, (_, i) => i + 1).join('\n');
    };
    const insert = (t) => document.execCommand('insertText', false, t) || ta.setRangeText(t, ta.selectionStart, ta.selectionEnd, 'end');
    const unit = /^\t/m.test(text) ? '\t' : /^ {4}\S/m.test(text) && !/^ {2}\S/m.test(text) ? '    ' : '  ';
    ta.value = text;
    count();
    ta.addEventListener('input', () => {
      count();
      onInput(ta.value);
    });
    ta.addEventListener('scroll', () => (nums.style.transform = `translateY(${-ta.scrollTop}px)`));
    ta.addEventListener('keydown', (e) => {
      if (e.isComposing) return;
      const line = ta.value.slice(ta.value.lastIndexOf('\n', ta.selectionStart - 1) + 1, ta.selectionStart);
      if (e.key === 'Tab' && !e.shiftKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        insert(unit);
      } else if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey) {
        const pad = /^[ \t]*/.exec(line)[0];
        if (!pad) return;
        e.preventDefault();
        insert('\n' + pad);
      }
    });
    return ta;
  }

  MochiGit.detailViews.edit = {
    title: (v) => (readId(v.id).path ? `改 ${nameOf(readId(v.id).path)}` : '新建文件'),
    loading: '正在准备…',
    fresh: true, // 每次打开都拿最新的
    load: (full, id) => api('getEdit', full, readId(id).path || '', readId(id).ref || ''),
    url: (full, id) => `https://github.com/${full}/${readId(id).path ? 'edit' : 'new'}/${readId(id).ref}/${readId(id).path || readId(id).dir || ''}`,
    render(d, kit) {
      const { v, body, foot, full, me, run, replace, changed } = kit;
      const o = readId(v.id);
      const isNew = !o.path;
      const k = keyOf(full, { ...o, ref: d.ref });
      const old = v.ed ? null : loadDraft(k);
      const fresh = old && old.sha === d.sha && old.text !== d.text;
      const ed = (v.ed = v.ed || { sha: d.sha, text: fresh ? old.text : d.text, path: (fresh && old.path) || d.path || (o.dir ? o.dir + '/' : ''), step: 1, title: '', body: '', pr: !d.can });
      const keep = () => saveDraft(k, ed.text !== d.text || (isNew && ed.text) ? { sha: d.sha, text: ed.text, path: ed.path, at: Date.now() } : null);
      if (v.ed && ed.sha !== d.sha) {
        // 重新加载以后，文件已经是别人改过的新内容：不能拿旧的盖上去
        if (ed.text !== d.text) api('copyText', ed.text).then(() => MochiGit.toast('文件被别人改过，换成了新的内容。你刚才写的已经复制，可以挑着粘贴回来', true), () => {});
        Object.assign(ed, { sha: d.sha, text: d.text, step: 1 });
      }
      const isMmd = () => /\.(mmd|mermaid)$/i.test(ed.path);
      const isMd = () => /\.(md|markdown|mdown)$/i.test(ed.path) || isMmd();
      const diff = () => MochiGit.linePatch(d.text, ed.gone ? '' : ed.text);

      function write() {
        ed.step = 1;
        ed.gone = false;
        body.classList.add('has-ed');
        body.innerHTML = `<div class="ed"><div class="ed-bar">${isNew ? `<input class="input ed-path" value="${esc(ed.path)}" placeholder="文件名，要放进文件夹就写 docs/说明.md" spellcheck="false" aria-label="文件名">` : `<span class="path" title="${esc(d.path)}">${esc(d.path)}</span>`}<span class="ed-ref" title="改的是这个分支">${icons.branch || ''}${esc(d.ref)}</span><button class="btn small" data-ed="view">预览</button></div>
          ${old && !fresh && old.text !== d.text ? `<div class="ed-tip">上次在这里写了一半，但文件后来变了，没有放进来。<button class="btn small" data-ed="old">复制那份</button><button class="btn small ghost" data-ed="drop">不要了</button></div>` : fresh ? '<div class="ed-tip">接着上次没提交的写。<button class="btn small ghost" data-ed="reset">换回原来的内容</button></div>' : ''}
          <div class="ed-host"></div><div class="ed-view md hidden"></div></div>`;
        const ta = editor(body.querySelector('.ed-host'), ed.text, (t) => {
          ed.text = t;
          keep();
          sync();
        });
        const view = body.querySelector('.ed-view');
        const btn = body.querySelector('[data-ed="view"]');
        btn.classList.toggle('hidden', !isMd());
        const path = body.querySelector('.ed-path');
        if (path)
          path.addEventListener('input', () => {
            ed.path = path.value.trim();
            btn.classList.toggle('hidden', !isMd());
            keep();
            sync();
          });
        body.onclick = (e) => {
          const b = e.target.closest('[data-ed]');
          if (!b) return;
          const act = b.dataset.ed;
          if (act === 'view') {
            const on = view.classList.contains('hidden');
            view.classList.toggle('hidden', !on);
            body.querySelector('.ed-host').classList.toggle('hidden', on);
            b.textContent = on ? '接着写' : '预览';
            if (on) view.innerHTML = isMmd() ? MochiGit.diagramHtml(ed.text) : MochiGit.renderMarkdown(ed.text);
            else ta.focus();
          } else if (act === 'old') api('copyText', old.text).then(() => MochiGit.toast('复制好了'), (err) => MochiGit.toast(MochiGit.errorText(err), true));
          else if (act === 'drop' || act === 'reset') {
            localStorage.removeItem(k);
            if (act === 'reset') ed.text = d.text;
            b.closest('.ed-tip').remove();
            if (act === 'reset') write();
          }
        };
        foot.classList.remove('hidden');
        foot.innerHTML = `<div class="dt-acts ed-acts">${isNew ? '' : '<button class="btn small ghost danger" data-go="del">删掉这个文件</button>'}<span class="ed-sum"></span><span class="grow"></span><button class="btn primary small" data-go="next">看看改了什么</button></div>`;
        sync();
        (path && !ed.path ? path : ta).focus({ preventScroll: true });
        if (ed.top) ta.scrollTop = ed.top;
        ta.addEventListener('scroll', () => (ed.top = ta.scrollTop));
      }
      let timer = null;
      function sync() {
        clearTimeout(timer);
        timer = setTimeout(() => {
          const sum = foot.querySelector('.ed-sum');
          if (!sum) return;
          const r = diff();
          sum.innerHTML = r.patch ? `<span class="ev-diff"><b class="add">+${r.additions}</b><b class="del">−${r.deletions}</b></span>` : isNew ? '' : '<span class="muted">还没有改动</span>';
        }, 200);
      }

      // ---------- 第二步：看改动、写说明、提交 ----------
      function submit() {
        ed.step = 2;
        body.classList.remove('has-ed');
        body.onclick = null;
        const word = ed.gone ? 'Delete' : isNew ? 'Create' : 'Update';
        if (!ed.title) ed.title = `${word} ${nameOf(ed.path)}`;
        const r = diff();
        const how = d.can
          ? `<div class="seg-tabs ed-how" role="radiogroup"><button role="radio" data-pr="0" class="${ed.pr ? '' : 'on'}" aria-checked="${!ed.pr}">直接提交到 ${esc(d.ref)}</button><button role="radio" data-pr="1" class="${ed.pr ? 'on' : ''}" aria-checked="${ed.pr}">新建分支，提一个 PR</button></div>`
          : `<div class="ed-tip">你没有这个仓库的写权限。提交时会先在你的账号下 fork 一份，改在那边的新分支上，再提一个 PR 给作者看，作者同意了才会合进去。</div>`;
        body.innerHTML = `<div class="ed-go">${how}
          <input class="input ed-title" maxlength="256" value="${esc(ed.title)}" aria-label="标题">
          <textarea class="input ed-more" rows="4" placeholder="想多说几句就写在这里（可以不写）" aria-label="详细说明"></textarea>
          <div class="row"><button class="btn small" data-ed="draft" title="把改动发给你设置的 AI，让它起草标题和说明">${icons.sparkles}让 AI 写说明</button><button class="btn small ghost" data-ed="en">译成英文</button></div>
          <div class="ed-files"></div></div>`;
        const title = body.querySelector('.ed-title');
        const more = body.querySelector('.ed-more');
        more.value = ed.body;
        const hint = () => (title.placeholder = ed.pr ? 'PR 的标题' : '提交说明：改了什么');
        hint();
        body.querySelector('.ed-files').append(MochiGit.filesView([{ path: ed.path, status: ed.gone ? 'removed' : isNew ? 'added' : 'modified', additions: r.additions, deletions: r.deletions, patch: r.patch }]));
        body.oninput = () => {
          ed.title = title.value;
          ed.body = more.value;
        };
        body.onclick = (e) => {
          const p = e.target.closest('[data-pr]');
          if (p) {
            ed.pr = p.dataset.pr === '1';
            body.querySelectorAll('[data-pr]').forEach((b) => {
              b.classList.toggle('on', b === p);
              b.setAttribute('aria-checked', String(b === p));
            });
            hint();
            go.textContent = ed.pr ? '提 PR' : '提交';
          }
          const b = e.target.closest('[data-ed]');
          if (!b) return;
          if (b.dataset.ed === 'en') return MochiGit.toEnglish(b, [title, more]);
          run(b, async () => {
            const past = await api('getFileHistory', full, isNew ? '' : d.path, d.ref, 1).catch(() => ({ items: [] }));
            const x = await api('aiDraft', ed.pr ? 'pr' : 'commit', `仓库：${full}\n以往的提交说明：\n${past.items.slice(0, 12).map((c) => `- ${c.title}`).join('\n') || '（没有）'}\n\n这次${ed.gone ? '删掉' : isNew ? '新建' : '改'}的文件：${ed.path}\n${r.patch}`);
            title.value = x.title;
            more.value = x.body;
            body.oninput();
          });
        };
        foot.classList.remove('hidden');
        foot.innerHTML = `<div class="dt-acts ed-acts"><button class="btn small" data-go="back">返回接着改</button><span class="grow"></span><button class="btn primary small" data-go="send">${ed.pr ? '提 PR' : '提交'}</button></div>`;
        const go = foot.querySelector('[data-go="send"]');
        body.scrollTop = 0;
        title.focus({ preventScroll: true });
        title.select();
      }

      async function send() {
        if (!ed.title.trim()) return MochiGit.toast('写一句提交说明');
        const ok = await MochiGit.confirmDialog({
          title: ed.pr ? '提 PR' : '提交',
          message: `以 @${me()} 的身份，${ed.gone ? '删掉' : isNew ? '新建' : '修改'} ${full} 的 ${ed.path}${ed.pr ? `，并公开提一个 PR 到 ${d.ref}` : `，直接提交到 ${d.ref}`}？${d.can || !ed.pr ? '' : '\n会先在你的账号下 fork 一份，可能要等十几秒。'}`,
          okText: ed.pr ? '提 PR' : '提交',
          danger: !!ed.gone && !ed.pr,
        });
        if (!ok) return;
        const r = await api('saveEdit', full, { path: ed.path, ref: d.ref, sha: d.sha, text: ed.gone ? null : ed.text, crlf: d.crlf, title: ed.title, body: ed.body, pr: ed.pr });
        localStorage.removeItem(k);
        MochiGit.toast(r.kind === 'pr' ? `PR 提好了：#${r.number}` : '提交好了');
        changed('files', ed.path);
        replace(r.kind === 'pr' ? 'thread' : 'commit', r.kind === 'pr' ? r.number : r.sha);
      }

      foot.onclick = (e) => {
        const b = e.target.closest('[data-go]');
        if (!b) return;
        const act = b.dataset.go;
        if (act === 'back') return write();
        if (act === 'send') return run(b, send);
        ed.gone = act === 'del';
        if (!ed.path || ed.path.endsWith('/')) return MochiGit.toast('先写文件名');
        if (!ed.gone && !diff().patch) return MochiGit.toast(isNew ? '先写点内容' : '还没有改动');
        submit();
      };
      if (!me()) {
        body.innerHTML = MochiGit.emptyHtml('连上 GitHub 以后才能改文件', 'lock');
        return;
      }
      if (ed.step === 2) submit();
      else write();


    },
  };
})();
