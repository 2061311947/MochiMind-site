// MochiGit · Author: LiuZeen
// 新建 Issue：先挑仓库自己的模板或表单，写标题时顺便找有没有人提过，写到一半的自动留着。提交前先确认，提交后就在软件里打开。
(function () {
  'use strict';
  const MochiGit = window.MochiGit;
  const { esc, icons, api } = MochiGit;

  // 表单填好的内容 → 和 GitHub 网页上提交出来的一样的正文
  MochiGit.issueBody = function (fields, values) {
    return fields
      .map((f, i) => {
        const v = values[i];
        if (f.type === 'markdown') return '';
        if (f.type === 'checkboxes') return `### ${f.label}\n\n${f.options.map((o, k) => `- [${v && v[k] ? 'X' : ' '}] ${o.label}`).join('\n')}`;
        const text = f.type === 'dropdown' ? (Array.isArray(v) ? v : [v]).filter(Boolean).join(', ') : String(v || '').trim();
        const body = !text ? '_No response_' : f.render ? '```' + f.render + '\n' + text + '\n```' : text;
        return `### ${f.label}\n\n${body}`;
      })
      .filter(Boolean)
      .join('\n\n');
  };
  // 必填的没填：返回第一个没填的位置，都填了是 -1
  MochiGit.issueMissing = (fields, values) =>
    fields.findIndex((f, i) => {
      const v = values[i];
      if (f.type === 'checkboxes') return f.options.some((o, k) => o.must && !(v && v[k]));
      return f.must && !(Array.isArray(v) ? v.length : String(v || '').trim());
    });

  const draftKey = (full) => 'mochigit.issue.' + full.toLowerCase();
  const loadDraft = (full) => {
    try {
      return JSON.parse(localStorage.getItem(draftKey(full))) || null;
    } catch {
      return null;
    }
  };

  // host：画在哪；ctx：{ full, me, alive(), done(编号), open(编号) }
  MochiGit.composeIssue = async function (host, ctx) {
    const { full } = ctx;
    host.innerHTML = MochiGit.skeleton('正在看这个仓库要怎么提 Issue…', { rows: 4, avatar: false });
    let info;
    try {
      info = await api('getIssueForms', full);
    } catch (err) {
      if (ctx.alive()) host.innerHTML = MochiGit.errorView(err);
      return;
    }
    if (!ctx.alive()) return;
    if (!info.enabled) {
      host.innerHTML = MochiGit.emptyHtml(esc(info.why), 'issue');
      return;
    }
    const BLANK = { kind: 'md', file: '', name: '直接写', about: '不用模板', title: '', body: '', labels: [] };
    const draft = loadDraft(full);
    const all = [...info.templates, ...(info.blank ? [BLANK] : [])];
    const last = draft && all.find((t) => t.file === draft.file && t.kind !== 'web');
    if (last) return form(last, draft);
    if (all.length === 1 && all[0].kind !== 'web' && !info.links.length) return form(all[0]);
    pick();

    function pick() {
      host.innerHTML = `<div class="ni"><div class="help">这个仓库准备了几种模板，按情况挑一个。</div><div class="ni-list">${all
        .map((t, i) => `<button data-t="${i}">${t.kind === 'web' ? icons.external : icons.issue}<span><b>${esc(t.name)}</b>${t.about ? `<em>${esc(t.about)}</em>` : ''}</span></button>`)
        .join('')}${info.links.map((l) => `<button data-link="${esc(l.url)}">${icons.external}<span><b>${esc(l.name)}</b><em>${esc(l.about || l.url)}</em></span></button>`).join('')}</div></div>`;
      host.querySelector('.ni-list').addEventListener('click', (e) => {
        const b = e.target.closest('button');
        if (!b) return;
        if (b.dataset.link) return MochiGit.openExternal(b.dataset.link);
        const t = all[Number(b.dataset.t)];
        if (t.kind === 'web') return MochiGit.openExternal(t.url);
        form(t);
      });
    }

    function form(t, old) {
      const fields = t.kind === 'form' ? t.fields : [{ type: 'textarea', label: '', about: '', hint: '写清楚：遇到了什么、怎么重现、想要什么样。支持 Markdown', value: t.body, big: true }];
      const values = old && Array.isArray(old.values) && old.values.length === fields.length ? old.values : fields.map((f) => (f.type === 'dropdown' ? (f.many ? [] : f.options[f.at] || '') : f.type === 'checkboxes' ? f.options.map(() => false) : f.value || ''));
      const labels = new Set((old && old.labels) || []);
      const row = (f, i) => {
        if (f.type === 'markdown') return `<div class="ni-md md">${MochiGit.renderMarkdown(f.text)}</div>`;
        const head = f.label ? `<div class="ni-l" id="ni-l${i}">${esc(f.label)}${f.must ? '<i title="必填">*</i>' : ''}</div>` : '';
        const about = f.about ? `<div class="ni-a md">${MochiGit.renderMarkdown(f.about)}</div>` : '';
        const by = f.label ? `aria-labelledby="ni-l${i}"` : 'aria-label="内容"';
        let box;
        if (f.type === 'input') box = `<input class="input" data-f="${i}" ${by} placeholder="${esc(f.hint)}" value="${esc(values[i])}">`;
        else if (f.type === 'textarea') box = `<textarea class="input ${f.big ? 'big' : ''} ${f.render ? 'mono' : ''}" data-f="${i}" ${by} rows="${f.big ? 12 : 4}" placeholder="${esc(f.hint)}">${esc(values[i])}</textarea>`;
        else if (f.type === 'dropdown' && !f.many) box = `<select class="input" data-f="${i}" ${by}><option value="">请选择</option>${f.options.map((o) => `<option ${values[i] === o ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select>`;
        else if (f.type === 'dropdown') box = `<div class="ni-checks">${f.options.map((o, k) => `<label class="check"><input type="checkbox" data-many="${i}" data-k="${k}" ${values[i].includes(o) ? 'checked' : ''}><span>${esc(o)}</span></label>`).join('')}</div>`;
        else box = `<div class="ni-checks">${f.options.map((o, k) => `<label class="check"><input type="checkbox" data-box="${i}" data-k="${k}" ${values[i][k] ? 'checked' : ''}><span class="md">${MochiGit.renderMarkdown(o.label)}${o.must ? '<i title="必须勾上">*</i>' : ''}</span></label>`).join('')}</div>`;
        return `<div class="ni-f" data-row="${i}">${head}${about}${box}</div>`;
      };
      host.innerHTML = `<div class="ni">
        ${all.length > 1 || info.links.length ? `<div class="ni-from"><span>${esc(t.name)}</span><button class="btn small ghost" data-ni="pick">换一个模板</button></div>` : ''}
        <input class="input ni-title" maxlength="256" placeholder="标题：一句话说清楚" aria-label="标题" value="${esc((old && old.title) || t.title)}">
        <div class="ni-same hidden"></div>
        ${fields.map(row).join('')}
        ${info.labels.length ? `<div class="ni-f"><div class="ni-l">标签</div><div class="ni-labels">${info.labels.map((l) => `<button class="label ${labels.has(l.name) ? 'on' : ''}" data-label="${esc(l.name)}" aria-pressed="${labels.has(l.name)}"><i style="background:#${/^[0-9a-f]{6}$/i.test(l.color) ? l.color : '999999'}"></i>${esc(l.name)}</button>`).join('')}</div></div>` : ''}
        <div class="ni-foot"><button class="btn ghost" data-ni="en" title="把标题和内容里的中文译成英文（用你设置的 AI），提交以前还能改">译成英文</button><button class="btn" data-ni="view">预览</button><button class="btn primary" data-ni="send">提交 Issue</button></div>
        <div class="ni-view md hidden"></div></div>`;
      const $ = (q) => host.querySelector(q);
      const title = $('.ni-title');
      const same = $('.ni-same');
      const body = () => (t.kind === 'form' ? MochiGit.issueBody(fields, values) : String(values[0]));
      const started = fields.map((f) => f.value || '').join('');
      const dirty = () => title.value.trim() !== (t.title || '').trim() || values.some((v, i) => (Array.isArray(v) ? v.some(Boolean) : v !== (fields[i].value || '') && v !== (fields[i].options || [])[fields[i].at]));
      const save = () => (dirty() ? localStorage.setItem(draftKey(full), JSON.stringify({ file: t.file, title: title.value, values, labels: [...labels] })) : localStorage.removeItem(draftKey(full)));

      host.oninput = (e) => {
        const d = e.target.dataset;
        if (d.f !== undefined) values[d.f] = e.target.value;
        else if (d.many !== undefined) values[d.many] = fields[d.many].options.filter((_o, k) => host.querySelector(`[data-many="${d.many}"][data-k="${k}"]`).checked);
        else if (d.box !== undefined) values[d.box][d.k] = e.target.checked;
        const f = e.target.closest('.ni-f');
        if (f) f.classList.remove('bad');
        save();
      };
      // 有没有人提过：停下来一秒再找，免得每打一个字找一次
      let timer = null;
      let asked = '';
      title.addEventListener('input', () => {
        clearTimeout(timer);
        timer = setTimeout(async () => {
          const q = title.value.replace(/^\s*[[【(].*?[\]】)]\s*:?/, '').trim(); // [Bug]: 这种前缀不拿去找
          if (q === asked || q.length < 5) return;
          asked = q;
          const list = await api('findIssues', full, q).catch(() => []);
          if (!same.isConnected || asked !== q) return;
          same.classList.toggle('hidden', !list.length);
          same.innerHTML = list.length ? `<div>可能有人提过了，先看看：</div>${list.map((x) => `<button data-same="${x.number}"><i class="${x.state === 'open' ? 'open' : ''}"></i><span>${esc(x.title)}</span><em>#${x.number} · ${x.state === 'open' ? '未关闭' : '已关闭'} · ${x.comments} 条评论</em></button>`).join('')}` : '';
        }, 1000);
      });
      host.onclick = async (e) => {
        const old2 = e.target.closest('[data-same]');
        if (old2) return ctx.open(Number(old2.dataset.same));
        const lb = e.target.closest('[data-label]');
        if (lb) {
          const n = lb.dataset.label;
          labels.has(n) ? labels.delete(n) : labels.add(n);
          lb.classList.toggle('on', labels.has(n));
          lb.setAttribute('aria-pressed', labels.has(n));
          return save();
        }
        const b = e.target.closest('[data-ni]');
        if (!b) return;
        if (b.dataset.ni === 'pick') {
          if (dirty() && !(await MochiGit.confirmDialog({ title: '换一个模板', message: '现在写的这些不会带过去。', okText: '换' }))) return;
          localStorage.removeItem(draftKey(full));
          host.oninput = host.onclick = null;
          return pick();
        }
        if (b.dataset.ni === 'en') return MochiGit.toEnglish(b, [title, ...host.querySelectorAll('.ni-f textarea, .ni-f input.input')]);
        if (b.dataset.ni === 'view') {
          const v = $('.ni-view');
          const show = v.classList.contains('hidden');
          v.classList.toggle('hidden', !show);
          b.textContent = show ? '收起预览' : '预览';
          if (show) v.innerHTML = MochiGit.renderMarkdown(body()) || '<span class="muted">还没有写内容。</span>';
          if (show) v.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
          return;
        }
        if (!title.value.trim()) return title.focus(), MochiGit.toast('先写个标题');
        const miss = MochiGit.issueMissing(fields, values);
        if (miss >= 0) {
          const r = host.querySelector(`[data-row="${miss}"]`);
          r.classList.add('bad');
          r.scrollIntoView({ block: 'center', behavior: 'smooth' });
          return MochiGit.toast(fields[miss].type === 'checkboxes' ? '有必须勾上的还没勾' : `「${fields[miss].label}」是必填的`);
        }
        if (t.kind !== 'form' && body().trim() === started.trim() && !(await MochiGit.confirmDialog({ title: '还没写内容', message: '正文没有改过，就这样提交吗？维护者可能看不懂。', okText: '就这样提交', danger: true }))) return;
        const text = title.value.trim();
        if (!(await MochiGit.confirmDialog({ title: '确认提交', message: `将以 @${ctx.me()} 的身份，在 ${full} 公开提交 Issue：\n\n${text}\n\n所有能看到这个仓库的人都看得到，仓库的维护者会收到通知。`, okText: '提交' }))) return;
        b.disabled = true;
        try {
          const r = await api('createIssue', full, { title: text, body: body(), labels: [...new Set([...t.labels, ...labels])] });
          localStorage.removeItem(draftKey(full));
          host.oninput = host.onclick = null;
          MochiGit.toast(`提交好了，编号 #${r.number}`);
          ctx.done(r.number);
        } catch (err) {
          b.disabled = false;
          MochiGit.toast(MochiGit.errorText(err), true);
        }
      };
      if (old) MochiGit.toast('上次写了一半的还在');
      title.focus({ preventScroll: true });
    }
  };
})();
