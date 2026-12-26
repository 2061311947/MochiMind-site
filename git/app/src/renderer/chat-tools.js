// MochiGit · Author: LiuZeen
// 群聊上面的两样东西：群公告（置顶的讨论、刚发布的版本），和「聊天记录」——按字搜、按日子找。后者接在详情层上（detail.js）。
(function () {
  'use strict';
  const MochiGit = window.MochiGit;
  const { icons, esc, api } = MochiGit;

  // ---------- 群公告 ----------
  const HIDE = 'mochigit.notice.';
  const got = new Map(); // 仓库 → { list, at }，十分钟内不重复问
  const sign = (list) => list.map((x) => `${x.kind}:${x.id}`).join('|').slice(0, 300);
  // bar：放在哪；open(kind, id)：点一条
  MochiGit.chatNotice = async function (bar, full, alive, open) {
    bar.classList.add('hidden');
    let list;
    try {
      const old = got.get(full);
      list = old && Date.now() - old.at < 600000 ? old.list : await api('getNotice', full);
      if (!old || old.list !== list) got.set(full, { list, at: Date.now() });
    } catch {
      return; // 拿不到公告不影响聊天
    }
    if (!alive() || !list.length || localStorage.getItem(HIDE + full) === sign(list)) return;
    let all = false;
    const draw = () => {
      const show = all ? list : list.slice(0, 1);
      bar.innerHTML = `<span class="nt-ic">${icons.megaphone}</span><div class="nt-list">${show.map((x, i) => `<button data-nt="${i}"><em>${esc(x.word)}</em><span${MochiGit.zhAttr(x.title)}>${esc(MochiGit.zhText(x.title))}</span></button>`).join('')}</div>${list.length > 1 ? `<button class="btn small ghost" data-nt-all>${all ? '收起' : `共 ${list.length} 条`}</button>` : ''}<button class="icon-btn" data-nt-off title="收起公告，有新的再显示" aria-label="收起公告">${icons.close}</button>`;
    };
    draw();
    bar.classList.remove('hidden');
    bar.onclick = (e) => {
      if (e.target.closest('[data-nt-off]')) {
        localStorage.setItem(HIDE + full, sign(list));
        return bar.classList.add('hidden');
      }
      if (e.target.closest('[data-nt-all]')) return (all = !all), draw();
      const b = e.target.closest('[data-nt]');
      if (b) open(list[Number(b.dataset.nt)].kind, list[Number(b.dataset.nt)].id);
    };
  };

  // ---------- 聊天记录 ----------
  const KINDS = [['', '全部'], ['commit', '提交'], ['issue', 'Issue'], ['pr', 'PR'], ['release', '发布']];
  const WORD = { commit: '提交', issue: 'Issue', pr: 'PR', release: '发布' };
  const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const mark = (text, words) => {
    const safe = words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    return safe.length ? String(text).split(new RegExp(`(${safe.join('|')})`, 'gi')).map((t, i) => (i % 2 ? `<mark>${esc(t)}</mark>` : esc(t))).join('') : esc(text);
  };

  MochiGit.detailViews.talk = {
    title: () => '聊天记录',
    url: (full) => `https://github.com/${full}/issues`,
    render(_d, { v, body, foot, full, open, alive }) {
      const s = (v.ed = v.ed || { text: '', from: '', to: '', kind: '', items: null, more: false, page: 1 });
      foot.classList.add('hidden');
      body.innerHTML = `<div class="tk"><div class="tk-bar"><input class="input" id="tk-q" placeholder="搜提交、Issue、PR、发布，按 Enter" value="${esc(s.text)}" spellcheck="false" aria-label="搜聊天记录"><button class="btn primary small" data-tk="go">${icons.search}搜</button></div>
        <div class="tk-days"><button class="chip" data-days="0">今天</button><button class="chip" data-days="6">最近 7 天</button><button class="chip" data-days="29">最近 30 天</button><span class="tk-range">从<input class="input" type="date" id="tk-from" value="${esc(s.from)}" aria-label="从哪天">到<input class="input" type="date" id="tk-to" value="${esc(s.to)}" aria-label="到哪天"></span><button class="btn small ghost" data-tk="clear">不限日子</button></div>
        <div class="tk-kinds" role="tablist">${KINDS.map(([k, t]) => `<button class="chip ${k === s.kind ? 'on' : ''}" data-tkk="${k}" role="tab" aria-selected="${k === s.kind}">${t}</button>`).join('')}</div>
        <div class="tk-list"></div></div>`;
      const $ = (q) => body.querySelector(q);
      const list = $('.tk-list');
      let turn = 0;
      const read = () => Object.assign(s, { text: $('#tk-q').value.trim(), from: $('#tk-from').value, to: $('#tk-to').value });

      function draw() {
        if (!s.items) {
          list.innerHTML = MochiGit.emptyHtml('写几个字搜，或者选个日子，看看那几天大家在做什么', 'search');
          return;
        }
        if (!s.items.length) {
          list.innerHTML = MochiGit.emptyHtml('没有找到。换几个字，或者把日子放宽一点', 'search');
          return;
        }
        const words = s.text.split(/\s+/).filter(Boolean);
        let day = '';
        list.innerHTML = s.items.map((m, i) => {
          const d = ymd(new Date(m.time));
          const head = d === day ? '' : `<div class="time-sep"><span>${esc(d)}</span></div>`;
          day = d;
          return `${head}<button class="tk-row" data-i="${i}">${MochiGit.avatar(m.author.avatar_url, m.author.login, 'sm')}<span class="mid"><span class="tk-t">${mark(m.type === 'release' ? String(m.text).replace(/^发布了\s*/, '') : m.text, words)}</span><span class="tk-m">${WORD[m.type] || ''} ${esc(m.sub || '')} · ${esc(m.author.login)} · ${esc(MochiGit.chatTime(m.time))}</span></span></button>`;
        }).join('') + (s.more ? `<div class="chat-more"><button data-tk="more">${icons.clock}再找早一点的</button></div>` : '');
      }

      async function go(more) {
        read();
        if (!s.text && !s.from && !s.to) return MochiGit.toast('写几个字，或者选个日子');
        const my = ++turn;
        if (!more) {
          s.page = 1;
          list.innerHTML = MochiGit.skeleton('正在翻聊天记录…', { rows: 5 });
        }
        try {
          const r = await api('searchChat', full, { text: s.text, from: s.from, to: s.to, kind: s.kind, page: more ? s.page + 1 : 1 });
          if (my !== turn || !alive()) return;
          if (more) s.page++;
          const have = new Set(more ? s.items.map((m) => m.id) : []);
          s.items = [...(more ? s.items : []), ...r.items.filter((m) => !have.has(m.id))].sort((a, b) => (a.time < b.time ? 1 : -1));
          s.more = r.more;
          const at = body.scrollTop;
          draw();
          if (more) body.scrollTop = at;
        } catch (err) {
          if (my !== turn || !alive()) return;
          if (more) return MochiGit.toast(MochiGit.errorText(err), true);
          list.innerHTML = MochiGit.errorView(err);
        }
      }

      body.onclick = (e) => {
        const row = e.target.closest('.tk-row');
        if (row) {
          const m = s.items[Number(row.dataset.i)];
          const g = MochiGit.parseGitHub(m.url);
          v.top = body.scrollTop;
          if (m.type === 'commit') return open('commit', m.id.slice(1));
          if (g && g.kind === 'thread') return open('thread', g.id);
          return MochiGit.openExternal(m.url);
        }
        const days = e.target.closest('[data-days]');
        if (days) {
          const now = new Date();
          $('#tk-to').value = ymd(now);
          now.setDate(now.getDate() - Number(days.dataset.days));
          $('#tk-from').value = ymd(now);
          return go();
        }
        const k = e.target.closest('[data-tkk]');
        if (k) {
          s.kind = k.dataset.tkk;
          body.querySelectorAll('[data-tkk]').forEach((b) => (b.classList.toggle('on', b === k), b.setAttribute('aria-selected', String(b === k))));
          return s.items || $('#tk-q').value.trim() || $('#tk-from').value ? go() : undefined;
        }
        const b = e.target.closest('[data-tk]');
        if (!b) return;
        if (b.dataset.tk === 'clear') {
          $('#tk-from').value = $('#tk-to').value = '';
          read();
          return s.text ? go() : ((s.items = null), draw());
        }
        go(b.dataset.tk === 'more');
      };
      body.onkeydown = (e) => e.key === 'Enter' && e.target.matches('#tk-q') && !e.isComposing && go();
      $('#tk-from').addEventListener('change', () => {
        // 只选了开始的日子 = 就看这一天
        if ($('#tk-from').value && !$('#tk-to').value) $('#tk-to').value = $('#tk-from').value;
        go();
      });
      $('#tk-to').addEventListener('change', () => go());
      draw();
      if (!s.items) $('#tk-q').focus({ preventScroll: true });
    },
  };
})();
