// MochiGit · Author: LiuZeen
// 「构建记录」：自动构建跑过哪些、哪一步没过、日志里出错的地方；重跑、取消；让 AI 看看为什么失败。接在详情层上（detail.js）。
(function () {
  'use strict';
  const MochiGit = window.MochiGit;
  const { icons, esc, api } = MochiGit;

  const RUN = { ok: ['ok', '成功'], bad: ['bad', '失败'], run: ['go', '在跑'], queue: ['go', '排队'], wait: ['go', '等人处理'], off: ['off', '没跑'] };
  const EVENT = { push: '推送', pull_request: 'PR', pull_request_target: 'PR', schedule: '定时', workflow_dispatch: '手动', release: '发布', workflow_run: '接着别的跑', merge_group: '合并队列', issue_comment: '评论', issues: 'Issue', dynamic: 'GitHub 自己跑的' };
  const chip = (s) => `<span class="rs ${(RUN[s] || RUN.off)[0]}"><i></i>${(RUN[s] || RUN.off)[1]}</span>`;
  const span = (sec) => (!sec ? '' : sec < 60 ? `${sec} 秒` : sec < 3600 ? `${Math.floor(sec / 60)} 分${sec % 60 ? ` ${sec % 60} 秒` : ''}` : `${Math.floor(sec / 3600)} 小时 ${Math.floor((sec % 3600) / 60)} 分`);
  MochiGit.runChip = chip;

  const rowHtml = (r) => `<button class="run" data-run="${r.id}">${chip(r.state)}<span class="rt" title="${esc(r.title)}">${esc(r.title)}</span><span class="rm">${[r.name !== r.title ? r.name : '', r.branch, EVENT[r.event] || r.event, span(r.took), MochiGit.relTime(r.time)].filter(Boolean).map(esc).join(' · ')}</span></button>`;

  // ---------- 一共跑过哪些 ----------
  MochiGit.detailViews.runs = {
    title: () => '构建记录',
    loading: '正在看跑过哪些…',
    load: (full, id) => api('listRuns', full, { only: id === 'bad' ? 'bad' : '' }),
    url: (full) => `https://github.com/${full}/actions`,
    render(d, { v, body, full, open, run, redraw }) {
      const box = document.createElement('div');
      box.className = 'dt-list runs-page';
      box.innerHTML = `<div class="seg-tabs runs-only"><button data-only="all" class="${v.id === 'bad' ? '' : 'on'}">全部</button><button data-only="bad" class="${v.id === 'bad' ? 'on' : ''}">只看失败的</button></div>
        ${d.items.length ? `<div class="runs">${d.items.map(rowHtml).join('')}</div>` : MochiGit.emptyHtml(v.id === 'bad' ? '没有失败的' : '这个仓库没有用自动构建', 'check')}
        ${d.next ? `<div class="chat-more"><button data-next>${icons.clock}看更早的</button></div>` : ''}`;
      box.addEventListener('click', (e) => {
        const only = e.target.closest('[data-only]');
        if (only) return redraw(only.dataset.only);
        const r = e.target.closest('[data-run]');
        if (r) return open('run', r.dataset.run);
        const next = e.target.closest('[data-next]');
        if (next)
          run(next, async () => {
            const more = await api('listRuns', full, { page: d.next, only: v.id === 'bad' ? 'bad' : '' });
            d.items.push(...more.items);
            d.next = more.next;
            const top = body.scrollTop;
            redraw(v.id);
            body.scrollTop = top;
          });
      });
      body.replaceChildren(box);
    },
  };

  // ---------- 一次构建 ----------
  const lineHtml = (l) => `<span class="lg ${l.k || ''}">${esc(l.t) || ' '}</span>`;
  const logText = (log) => log.parts.map(([a, b]) => log.lines.slice(a, b + 1).map((l) => (l.k === 'err' ? `[错误] ${l.t}` : l.t)).join('\n')).join('\n…\n');

  MochiGit.detailViews.run = {
    title: (v) => `构建 ${v.id}`,
    needRepo: true, // 能不能重跑，要等仓库信息到了才知道
    loading: '正在看每一步…',
    load: (full, id) => api('getRun', full, Number(id)),
    url: (full, id) => `https://github.com/${full}/actions/runs/${id}`,
    render(d, { v, body, foot, full, repo, me, setHead, reload, run, alive, ask, changed }) {
      setHead(d.title, [`r-${(RUN[d.state] || RUN.off)[0]}`, (RUN[d.state] || RUN.off)[1]]);
      const logs = (v.logs = v.logs || new Map()); // 哪一项的日志拿过了，换页再回来还在
      const box = document.createElement('div');
      box.className = 'dt-list run-page';
      box.innerHTML = `<div class="dt-facts"><span>${esc(d.name)} #${d.number}${d.attempt > 1 ? `，第 ${d.attempt} 次跑` : ''}</span>${d.branch ? `<span><code>${esc(d.branch)}</code></span>` : ''}<span>${esc(EVENT[d.event] || d.event)}${d.user.login ? `，${esc(d.user.login)}` : ''}</span><span>${esc(MochiGit.relTime(d.time))}${d.took ? `，跑了 ${span(d.took)}` : ''}</span>${d.sha ? `<span><a href="#" data-commit="${esc(d.sha)}" data-internal="1">提交 ${esc(d.sha.slice(0, 7))}</a></span>` : ''}</div>
        ${d.jobs.map((j) => `<section class="job" data-job="${j.id}"><button class="job-h" aria-expanded="false">${chip(j.state)}<b>${esc(j.name)}</b><span class="rm">${span(j.took)}</span>${icons.chevronRight}</button><div class="job-b hidden"></div></section>`).join('') || '<div class="empty">还没有开始。</div>'}`;
      const jobOf = (sec) => d.jobs.find((j) => String(j.id) === sec.dataset.job);

      function drawLog(sec, log, all) {
        const at = sec.querySelector('.job-log');
        const parts = all ? [[0, log.lines.length - 1]] : log.parts;
        at.innerHTML = `<div class="log-bar"><span>${all ? `日志，一共 ${log.total} 行${log.cut ? `，前面 ${log.cut} 行没显示` : ''}` : log.errors.length ? '日志里出错的地方' : '日志的最后几行'}</span><button class="btn small" data-log="${all ? 'part' : 'all'}">${all ? '只看出错的' : '看全部'}</button><button class="btn small icon" data-log="copy" title="复制日志" aria-label="复制日志">${icons.copy}</button></div>
          <pre class="log${all ? '' : ' part'}">${parts.map(([a, b]) => log.lines.slice(a, b + 1).map(lineHtml).join('')).join('<span class="lg gap">…</span>')}</pre>`;
        // 直接停在出错的那一行，上面留几行看前因
        const pre = at.querySelector('pre');
        const err = !all && pre.querySelector('.lg.err');
        if (err) pre.scrollTop = err.offsetTop - pre.offsetTop - pre.clientHeight * 0.3;
      }
      async function openJob(sec, on) {
        const j = jobOf(sec);
        const b = sec.querySelector('.job-b');
        const show = on === undefined ? b.classList.contains('hidden') : on;
        b.classList.toggle('hidden', !show);
        sec.querySelector('.job-h').setAttribute('aria-expanded', String(show));
        if (!show || b.innerHTML) return;
        b.innerHTML = `<div class="steps">${j.steps.map((s) => `<div class="step">${chip(s.state)}<span>${esc(s.name)}</span><span class="rm">${span(s.took)}</span></div>`).join('')}</div><div class="job-log"></div>`;
        const at = b.querySelector('.job-log');
        if (j.state === 'off' && !j.steps.length) return void (at.innerHTML = '<div class="muted">这一项没有跑。</div>');
        if (j.state === 'run' || j.state === 'queue') return void (at.innerHTML = '<div class="muted">跑完才有日志。</div>');
        if (!me()) return void (at.innerHTML = '<div class="muted">连上 GitHub 以后才能看日志。</div>');
        at.innerHTML = MochiGit.skeleton('正在拿日志…', { rows: 3, avatar: false });
        try {
          if (!logs.has(j.id)) logs.set(j.id, await api('getJobLog', full, j.id));
          if (sec.isConnected) drawLog(sec, logs.get(j.id));
        } catch (err) {
          at.innerHTML = `<div class="muted">${esc(MochiGit.errorText(err))} <a href="${esc(j.url)}" data-out="1">在浏览器里看</a></div>`;
        }
      }
      box.addEventListener('click', (e) => {
        const sec = e.target.closest('.job');
        if (!sec) return;
        if (e.target.closest('.job-h')) return void openJob(sec);
        const l = e.target.closest('[data-log]');
        const log = l && logs.get(jobOf(sec).id);
        if (!log) return;
        if (l.dataset.log === 'copy') return void api('copyText', log.lines.map((x) => x.t).join('\n')).then(() => MochiGit.toast('复制好了'), (err) => MochiGit.toast(MochiGit.errorText(err), true));
        drawLog(sec, log, l.dataset.log === 'all');
      });
      body.replaceChildren(box);
      // 没过的先打开，只有一项的也打开
      const first = [...box.querySelectorAll('.job')].filter((s) => jobOf(s).state === 'bad');
      (first.length ? first.slice(0, 2) : d.jobs.length === 1 ? [box.querySelector('.job')] : []).forEach((s) => openJob(s, true));

      const can = !!(repo && repo.can_push) && !!me();
      const going = d.state === 'run' || d.state === 'queue' || d.state === 'wait';
      foot.classList.toggle('hidden', !can);
      foot.innerHTML = can ? `<div class="dt-acts run-acts">${going ? '<button class="btn small" data-ra="cancel">停下来</button>' : `${d.state === 'bad' ? '<button class="btn primary small" data-ra="failed">重跑没过的</button>' : ''}<button class="btn small" data-ra="all">全部重跑</button>`}</div>` : '';
      foot.onclick = (e) => {
        const b = e.target.closest('[data-ra]');
        if (!b) return;
        const act = b.dataset.ra;
        run(b, async () => {
          const ok = await MochiGit.confirmDialog(
            act === 'cancel'
              ? { title: '停下来', message: `停掉 ${full} 的「${d.title}」？已经跑完的几步不受影响。`, okText: '停下来' }
              : { title: '重跑', message: `${act === 'failed' ? '只重跑没过的那几项' : '从头全部重跑'}：${full} 的「${d.title}」。会用掉这个仓库的自动构建时间。`, okText: '重跑' }
          );
          if (!ok) return;
          if (act === 'cancel') await api('cancelRun', full, d.id);
          else await api('rerunRun', full, d.id, act === 'failed');
          MochiGit.toast(act === 'cancel' ? '已经叫它停了' : '开始重跑了');
          changed();
          setTimeout(() => alive() && reload(), 2500);
        });
      };
      // 还在跑的：隔一会儿自己再看一次
      if (going) setTimeout(() => alive() && !document.hidden && reload(true), 12000);
      v.askOne = async () => {
        const bad = d.jobs.filter((j) => j.state === 'bad').slice(0, 3);
        const list = bad.length ? bad : d.jobs.slice(0, 1);
        const text = [];
        for (const j of list) {
          if (!logs.has(j.id)) logs.set(j.id, await api('getJobLog', full, j.id).catch((err) => ({ lines: [{ t: MochiGit.errorText(err) }], parts: [[0, 0]], errors: [] })));
          text.push(`## ${j.name}（${(RUN[j.state] || RUN.off)[1]}）\n没过的步骤：${j.steps.filter((s) => s.state === 'bad').map((s) => s.name).join('、') || '没有'}\n日志：\n${logText(logs.get(j.id)).slice(-24000)}`);
        }
        return { title: `构建「${d.title}」`.slice(0, 160), text: `${d.name}，分支 ${d.branch}，提交 ${d.sha.slice(0, 7)}，${EVENT[d.event] || d.event}触发，结果：${(RUN[d.state] || RUN.off)[1]}\n\n${text.join('\n\n')}` };
      };
    },
    asks: (d) => (d.state === 'bad' ? [['为什么失败，怎么修', '看看这次构建为什么失败：先用一两句话说原因，再说具体怎么改（改哪个文件、改成什么）。日志里看不出来的，自己去翻工作流文件和代码。']] : [['讲讲它在做什么', '讲讲这次构建跑了哪些步骤，各是干什么的。']]),
    about: (d, v) => v.askOne(),
  };
})();
