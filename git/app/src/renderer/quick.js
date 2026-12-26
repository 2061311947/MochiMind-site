// MochiGit · Author: LiuZeen
// 快速跳转（Ctrl+K）：打几个字，找星标、自己的仓库、收藏、笔记、命令，找不到就去 GitHub 上搜。
(function () {
  'use strict';
  const MochiGit = window.MochiGit;
  const { esc, icons } = MochiGit;

  // 对得上的程度，越小越好；对不上返回 -1。words 都要有；名字开头 < 名字里 < 名字分段的首字母 < 说明里
  function score(q, name, more) {
    const n = name.toLowerCase();
    const m = (more || '').toLowerCase();
    let sum = 0;
    for (const w of q) {
      const last = n.slice(n.lastIndexOf('/') + 1);
      const initials = n.split(/[-_./\s]+/).map((x) => x[0] || '').join('');
      const s = last === w ? 0 : last.startsWith(w) ? 1 : n.startsWith(w) ? 2 : n.includes(w) ? 3 : w.length > 1 && initials.includes(w) ? 5 : m.includes(w) ? 7 : -1;
      if (s < 0) return -1;
      sum += s;
    }
    return sum + name.length / 1000;
  }

  // local(q 是空的吗)：[{ group, name, more, icon, run }]，本机就有的，马上出来
  // remote(q)：要问一下的（收藏全文、GitHub），返回同样的一组；empty：什么都没打时显示哪些
  MochiGit.createQuick = function ({ local, remote, placeholder = '找仓库、收藏、笔记、命令…' }) {
    let mask = null;
    let items = [];
    let at = 0;
    let turn = 0;
    let timer = null;
    let back = null;

    function close() {
      if (!mask) return;
      mask.remove();
      mask = null;
      turn++;
      clearTimeout(timer);
      if (back && back.isConnected) back.focus({ preventScroll: true });
    }
    const list = () => mask.querySelector('.qk-list');
    function draw(note) {
      let last = '';
      list().innerHTML =
        items
          .map((x, i) => {
            const head = x.group === last ? '' : `<div class="qk-g">${esc(x.group)}</div>`;
            last = x.group;
            return `${head}<div class="qk-i ${i === at ? 'on' : ''}" data-i="${i}" role="option" id="qk-${i}" aria-selected="${i === at}">${x.avatar !== undefined ? MochiGit.avatar(x.avatar, x.name) : `<span class="qk-ic">${icons[x.icon] || icons.chevronRight}</span>`}<span class="qk-m"><b>${esc(x.show || x.name)}</b>${x.more ? `<span>${esc(x.more)}</span>` : ''}</span>${x.key ? `<kbd>${esc(x.key)}</kbd>` : ''}</div>`;
          })
          .join('') + (note ? `<div class="qk-note">${esc(note)}</div>` : '');
      const on = list().querySelector('.on');
      if (on) on.scrollIntoView({ block: 'nearest' });
      mask.querySelector('input').setAttribute('aria-activedescendant', items.length ? 'qk-' + at : '');
    }
    function search() {
      const my = ++turn;
      const text = mask.querySelector('input').value.trim();
      const q = text.toLowerCase().split(/\s+/).filter(Boolean);
      const all = local(!q.length);
      const caps = {};
      const found = q.length
        ? all.map((x) => [score(q, x.name + (x.alias ? ' ' + x.alias : ''), x.more), x]).filter(([s]) => s >= 0).sort((a, b) => a[0] - b[0]).map(([, x]) => x).filter((x) => (caps[x.group] = (caps[x.group] || 0) + 1) <= 8)
        : all;
      // 同一组的放在一起；组的先后按各组里最像的那个
      const order = [...new Set(found.map((x) => x.group))];
      items = order.flatMap((g) => found.filter((x) => x.group === g));
      const direct = MochiGit.parseGitHub(text) || (/^[A-Za-z0-9_-]+\/[A-Za-z0-9_.-]+$/.test(text) && !text.includes('..') ? { full: text, kind: 'repo', id: '' } : null);
      if (direct && !items.some((x) => x.name.toLowerCase() === direct.full.toLowerCase() && direct.kind === 'repo')) {
        items.unshift({ group: '打开', name: direct.full, show: direct.kind === 'thread' ? `${direct.full} #${direct.id}` : direct.kind === 'commit' ? `${direct.full} 的提交 ${direct.id.slice(0, 7)}` : direct.full, icon: 'external', run: () => MochiGit.api('openRepo', direct.full, direct.kind === 'thread' || direct.kind === 'commit' ? `${direct.kind}:${direct.id}` : direct.kind === 'releases' ? 'releases' : 'readme') });
      }
      at = 0;
      const ask = !!remote && text.length >= 2;
      draw(ask ? '正在找…' : items.length ? '' : q.length ? '没有找到' : '');
      clearTimeout(timer);
      if (!ask) return;
      timer = setTimeout(async () => {
        let more = [];
        try {
          more = await remote(text, (part) => my === turn && add(part));
        } catch {
          /* 搜不到不碍事 */
        }
        if (my !== turn) return;
        add(more || []);
        draw(items.length ? '' : '没有找到');
      }, 350);
    }
    function add(more) {
      const have = new Set(items.map((x) => x.group + '|' + x.name.toLowerCase()));
      const names = new Set(items.map((x) => x.name.toLowerCase()));
      items = items.concat(more.filter((x) => !have.has(x.group + '|' + x.name.toLowerCase()) && !(x.once && names.has(x.name.toLowerCase()))));
      draw('正在找…');
    }
    function go(i) {
      const x = items[i];
      if (!x) return;
      close();
      Promise.resolve(x.run()).catch((err) => MochiGit.toast(MochiGit.errorText(err), true));
    }

    const self = {
      open() {
        if (mask) return close();
        if (document.querySelector('.modal-mask')) return;
        MochiGit.closeContextMenu();
        back = document.activeElement;
        mask = document.createElement('div');
        mask.className = 'qk-mask';
        mask.innerHTML = `<div class="qk" role="dialog" aria-label="快速跳转"><div class="qk-in">${icons.search}<input placeholder="${esc(placeholder)}" spellcheck="false" autocomplete="off" role="combobox" aria-expanded="true" aria-controls="qk-list" maxlength="200"></div><div class="qk-list" id="qk-list" role="listbox"></div></div>`;
        const input = mask.querySelector('input');
        input.addEventListener('input', search);
        input.addEventListener('keydown', (e) => {
          if (e.isComposing) return;
          const n = items.length;
          if (e.key === 'ArrowDown' && n) at = (at + 1) % n;
          else if (e.key === 'ArrowUp' && n) at = (at + n - 1) % n;
          else if (e.key === 'Enter') return e.preventDefault(), go(at);
          else if (e.key === 'Escape') return e.preventDefault(), e.stopPropagation(), close();
          else return;
          e.preventDefault();
          draw();
        });
        MochiGit.onMaskClick(mask, close);
        mask.addEventListener('click', (e) => {
          const el = e.target.closest('.qk-i');
          if (el) go(Number(el.dataset.i));
        });
        document.body.append(mask);
        input.focus();
        search();
      },
      close,
      isOpen: () => !!mask,
    };
    document.addEventListener('keydown', (e) => {
      if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || e.key.toLowerCase() !== 'k') return;
      e.preventDefault();
      self.open();
    });
    return self;
  };
  MochiGit.quickScore = score; // 测试用
})();
