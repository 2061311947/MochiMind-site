// MochiGit · Author: LiuZeen
// 把页面上的一大块内容（README、讨论、发布说明）翻译成中文，排版、图片、链接都不动：
// 一段一段取出文字，链接和代码换成记号，译文回来再放回去。「译文 / 对照 / 原文」随时切换。
(function () {
  'use strict';
  const MochiGit = window.MochiGit;
  const { api } = MochiGit;
  const BLOCK = new Set(['P', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'LI', 'TD', 'TH', 'DT', 'DD', 'SUMMARY', 'FIGCAPTION', 'BLOCKQUOTE', 'DIV', 'SECTION', 'ARTICLE', 'UL', 'OL', 'TABLE', 'THEAD', 'TBODY', 'TR', 'DETAILS', 'DL', 'CENTER', 'FIGURE', 'HR', 'PRE', 'MARKDOWN-ACCESSIBLITY-TABLE', 'VIDEO']);
  const WHOLE = new Set(['CODE', 'KBD', 'SAMP', 'IMG', 'PICTURE', 'SVG', 'svg', 'BR', 'MATH-RENDERER']); // 不翻、当成一个整体
  const isWhole = (n) => WHOLE.has(n.tagName) || n.matches('.math, .mmd, .mmd-err') || !n.textContent.trim(); // 公式也不翻
  const BATCH_CHARS = 3000;
  const BATCH_ITEMS = 40;

  // 值不值得翻：有外文字母的词，而且不是以中文为主
  function worth(text) {
    const words = text.replace(/⟦\/?\d+⟧/g, ' ').replace(/https?:\/\/\S+/g, ' ');
    const han = (words.match(/[\u4e00-\u9fff]/g) || []).length;
    const other = (words.match(/[A-Za-z\u00c0-\u024f\u0400-\u04ff\u3040-\u30ff\uac00-\ud7af]/g) || []).length;
    return other >= 3 && /[A-Za-z\u00c0-\u024f\u0400-\u04ff\u3040-\u30ff\uac00-\ud7af]{2}/.test(words) && han < other * 0.4;
  }

  // 一串行内节点 → 带记号的文字；tags[编号] = 原来的元素
  function pack(nodes) {
    const tags = [];
    const read = (n) => {
      if (n.nodeType === 3) return n.data.replace(/\s+/g, ' ').replace(/[⟦⟧]/g, '');
      if (n.nodeType !== 1) return '';
      const id = tags.push(n);
      return isWhole(n) ? `⟦${id}⟧` : `⟦${id}⟧${[...n.childNodes].map(read).join('')}⟦/${id}⟧`;
    };
    return { text: nodes.map(read).join('').trim(), tags };
  }

  // 译文 → 节点。记号对不上的（AI 漏了、写错了）就只留文字
  function unpack(text, tags) {
    const root = document.createDocumentFragment();
    const stack = [root];
    const open = [];
    for (const m of text.matchAll(/⟦(\/?)(\d+)⟧|([^⟦]+|⟦)/g)) {
      const at = stack[stack.length - 1];
      if (m[3]) at.append(m[3]);
      else {
        const id = Number(m[2]);
        const src = tags[id - 1];
        if (!src) continue;
        const whole = isWhole(src);
        if (m[1]) {
          if (open[open.length - 1] === id) {
            open.pop();
            stack.pop();
          }
        } else if (whole) at.append(src.cloneNode(true));
        else {
          const el = src.cloneNode(false);
          el.removeAttribute('id');
          at.append(el);
          stack.push(el);
          open.push(id);
        }
      }
    }
    return root;
  }

  // 找出要翻的每一段：一个块里连着的行内内容算一段。原文包进 .t-src，后面放一个空的 .t-out 等译文
  function units(root) {
    const out = [];
    const walk = (el) => {
      let run = [];
      const flush = () => {
        const nodes = run;
        run = [];
        if (!nodes.some((n) => n.textContent.trim())) return;
        const p = pack(nodes);
        if (p.text.length > 4000 || !worth(p.text)) return;
        const src = document.createElement('span');
        src.className = 't-src';
        nodes[0].before(src);
        src.append(...nodes);
        const tr = document.createElement('span');
        tr.className = 't-out';
        tr.lang = 'zh-CN';
        src.after(tr);
        out.push({ ...p, src, tr, done: false });
      };
      for (const n of [...el.childNodes]) {
        if (n.nodeType === 3 || (n.nodeType === 1 && !BLOCK.has(n.tagName))) run.push(n);
        else {
          flush();
          if (n.nodeType === 1 && n.tagName !== 'PRE' && !n.classList.contains('t-src')) walk(n);
        }
      }
      flush();
    };
    walk(root);
    return out;
  }

  let seq = 0;
  const waiting = new Map(); // 编号 → 收到一段时做什么
  if (window.mochigit.onTranslate) window.mochigit.onTranslate((m) => waiting.has(m.id) && waiting.get(m.id)(m));

  // 一批文字 → 一段段回来。onOne(第几段, 译文)
  function translateBatch(items, onOne) {
    const id = ++seq;
    return new Promise((resolve, reject) => {
      waiting.set(id, (m) => (m.error ? reject(new Error(m.error)) : m.done ? resolve(m) : onOne(m.i, m.text)));
      api('aiTranslate', id, items).catch(reject);
    }).finally(() => waiting.delete(id));
  }

  // 给一块内容配一个翻译器。roots()：要翻的元素；btn：按钮；done(mode)：换了显示方式以后
  MochiGit.createTranslate = function ({ roots, btn, onShow }) {
    let list = null; // 所有段落；null = 还没开始
    let mode = 'src'; // 'src' 原文 | 'out' 译文 | 'both' 对照
    let busy = false;
    let stopped = false;
    let running = 0; // 正在翻的那一批的编号

    const left = () => list.filter((u) => !u.done);
    function show(m) {
      mode = m;
      for (const r of roots()) {
        r.classList.toggle('t-only', m === 'out');
        r.classList.toggle('t-both', m === 'both');
      }
      label();
      if (onShow) onShow();
    }
    function label() {
      if (!btn) return;
      const total = list ? list.length : 0;
      btn.classList.toggle('on', mode !== 'src');
      btn.querySelector('.lbl').textContent = busy ? `翻译中 ${total ? Math.round(((total - left().length) / total) * 100) : 0}%` : mode === 'out' ? '译文' : mode === 'both' ? '对照' : '翻译';
      btn.title = busy ? '点一下停止' : mode === 'src' ? '用你设置的 AI 把这一页翻译成中文' : '切换译文、对照、原文';
    }

    async function batch(us) {
      const id = ++seq;
      running = id;
      await new Promise((resolve, reject) => {
        waiting.set(id, (m) => {
          if (m.error) return reject(new Error(m.error));
          if (m.done) return resolve(m.notice);
          const u = us[m.i];
          if (!u || !u.tr.isConnected) return;
          u.tr.replaceChildren(unpack(m.text, u.tags));
          u.src.classList.add('ok');
          u.tr.classList.add('ok');
          u.done = true;
          label();
        });
        api('aiTranslate', id, us.map((u) => u.text)).catch(reject);
      }).finally(() => waiting.delete(id));
    }

    async function run() {
      if (!list) list = roots().flatMap(units);
      if (!list.length) return MochiGit.toast('这一页已经是中文了');
      const todo = left();
      const chars = todo.reduce((n, u) => n + u.text.length, 0);
      if (chars > 20000) {
        const ok = await MochiGit.confirmDialog({ title: '翻译整页', message: `这一页有 ${Math.round(chars / 1000)} 千字要翻译，会分成大约 ${Math.ceil(chars / BATCH_CHARS)} 次发给你设置的 AI，用的是你自己的额度。\n翻过的会记在本机，再看不用重翻。`, okText: '开始翻译' });
        if (!ok) return;
      }
      busy = true;
      stopped = false;
      show(mode === 'src' ? 'out' : mode);
      try {
        for (let i = 0; i < todo.length && !stopped; ) {
          const us = [];
          for (let n = 0; i < todo.length && us.length < BATCH_ITEMS && (!us.length || n + todo[i].text.length <= BATCH_CHARS); i++) {
            n += todo[i].text.length;
            us.push(todo[i]);
          }
          await batch(us);
          if (!us[0].src.isConnected) stopped = true; // 已经换到别的页面了
        }
        const missed = left().length;
        if (!stopped && missed) MochiGit.toast(`有 ${missed} 段没有翻出来，再点一次「翻译」会接着翻`, true);
      } catch (err) {
        MochiGit.toast(MochiGit.errorText(err), true);
        if (left().length === list.length) show('src');
      }
      busy = false;
      label();
    }

    const self = {
      click(e) {
        if (busy) {
          stopped = true;
          return void api('aiTranslateStop', running).catch(() => {});
        }
        if (!list || (mode === 'src' && left().length === list.length)) return run();
        const r = btn.getBoundingClientRect();
        const items = [['out', '只看译文'], ['both', '中英对照'], ['src', '看原文']].map(([m, t]) => ({ label: (mode === m ? '✓ ' : '　') + t, action: () => show(m) }));
        if (left().length) items.push('sep', { label: `接着翻（还有 ${left().length} 段）`, action: run });
        if (e) MochiGit.contextMenu(r.left, r.bottom + 4, items, btn);
      },
      // 内容换掉了：停下来，重新开始
      reset() {
        if (busy) {
          stopped = true;
          api('aiTranslateStop', running).catch(() => {});
        }
        list = null;
        mode = 'src';
        busy = false;
        label();
      },
      mode: () => mode,
    };
    label();
    return self;
  };
  MochiGit.translateParts = { units, pack, unpack, worth }; // 测试用

  // ---------- 「看得懂」：一句一句的英文（仓库简介、群聊标题）换成中文 ----------
  // 页面上写 data-zh="原文" 的元素，滚到看得见时才翻（省钱），翻过的后台记着；原文放在悬停提示里。设置里开，默认关
  const zh = new Map(); // 原文 → 译文
  let zhOn = false;
  let zhDead = ''; // 翻不了的原因（没填 Key……）：这个窗口里不再试，改了设置再说
  let zhTimer = null;
  let zhBusy = false;
  const zhWait = new Set();
  const seen = new IntersectionObserver((list) => {
    for (const e of list) {
      if (!e.isIntersecting) continue;
      seen.unobserve(e.target);
      if (!zhOn || zhDead || !e.target.isConnected) continue;
      const raw = e.target.dataset.zh;
      if (zh.has(raw)) paint(e.target);
      else zhWait.add(raw);
    }
    if (zhWait.size && !zhTimer && !zhBusy) zhTimer = setTimeout(flushZh, 250);
  });
  function paint(el) {
    const raw = el.dataset.zh;
    const t = zhOn && zh.get(raw);
    if (t ? el.textContent === t : el.textContent === raw) return;
    el.textContent = t || raw;
    if (t) {
      if (el.dataset.zhTip === undefined) el.dataset.zhTip = el.title || '';
      el.title = raw;
    } else if (el.dataset.zhTip !== undefined) el.title = el.dataset.zhTip;
  }
  const look = (el) => {
    if (zh.has(el.dataset.zh) || !zhOn) paint(el);
    else if (!zhDead && el.dataset.zh.length <= 2000 && worth(el.dataset.zh)) seen.observe(el);
  };
  async function flushZh() {
    zhTimer = null;
    if (zhBusy) return;
    zhBusy = true;
    const list = [];
    let chars = 0;
    for (const t of zhWait) {
      if (list.length >= BATCH_ITEMS || (list.length && chars + t.length > BATCH_CHARS)) break;
      list.push(t);
      zhWait.delete(t);
      chars += t.length;
    }
    try {
      await translateBatch(list, (i, text) => {
        zh.set(list[i], text);
        document.querySelectorAll('[data-zh]').forEach((el) => el.dataset.zh === list[i] && paint(el));
      });
    } catch (err) {
      zhDead = MochiGit.errorText(err);
      zhWait.clear();
      MochiGit.toast(`简介没翻成中文：${zhDead}`, true);
    }
    zhBusy = false;
    if (zhWait.size && zhOn) zhTimer = setTimeout(flushZh, 100);
  }
  function setZh(on) {
    zhOn = !!on;
    zhDead = '';
    document.querySelectorAll('[data-zh]').forEach(look);
    document.querySelectorAll('[data-zh-switch]').forEach((b) => {
      b.classList.toggle('on', zhOn);
      b.setAttribute('aria-pressed', String(zhOn));
    });
  }
  // 模板里用：<div${MochiGit.zhAttr(简介)}>${esc(MochiGit.zhText(简介))}</div>
  MochiGit.zhAttr = (raw) => (raw ? ` data-zh="${MochiGit.esc(raw)}"` : '');
  MochiGit.zhText = (raw) => (zhOn && zh.get(raw)) || raw || '';
  MochiGit.zhIsOn = () => zhOn;
  // 直接改一个元素的（不是整块重画的地方）
  MochiGit.setZhText = (el, raw) => {
    el.dataset.zh = raw || '';
    el.textContent = MochiGit.zhText(raw);
    delete el.dataset.zhTip;
    el.title = raw || '';
    if (raw) look(el);
  };
  new MutationObserver((list) => {
    for (const m of list) for (const n of m.addedNodes) if (n.nodeType === 1) (n.matches('[data-zh]') ? [n] : n.querySelectorAll('[data-zh]')).forEach(look);
  }).observe(document.documentElement, { childList: true, subtree: true });
  if (window.mochigit && window.mochigit.getOptions) {
    api('getOptions').then((o) => o.readZh && setZh(true), () => {});
    if (window.mochigit.onOptions) window.mochigit.onOptions((o) => o.readZh !== zhOn && setZh(o.readZh));
  }
  document.addEventListener('click', async (e) => {
    const b = e.target.closest && e.target.closest('[data-zh-switch]');
    if (!b) return;
    try {
      if (!zhOn) {
        const s = await api('getAiSettings');
        if (!s[s.provider].hasKey) return MochiGit.toast('要先在 菜单 → 设置 里填好 AI 的密钥，翻译用的是你自己的 AI', true);
      }
      await api('setOptions', { readZh: !zhOn });
      MochiGit.toast(zhOn ? '简介和群聊标题显示中文，移上去能看原文' : '显示原文');
    } catch (err) {
      MochiGit.toast(MochiGit.errorText(err), true);
    }
  });

  // ---------- 写的中文译成英文再发 ----------
  // 换进去以后按 Ctrl+Z 能变回中文
  async function putEnglish(ta) {
    const text = ta.value;
    const out = (await api('aiToEnglish', text)).trim();
    if (!ta.isConnected || ta.value !== text) throw new Error('译好了，但你又改过内容，没有换进去。');
    ta.focus();
    ta.setSelectionRange(0, text.length);
    if (!document.execCommand('insertText', false, ta.tagName === 'INPUT' ? out.replace(/\s+/g, ' ') : out)) {
      ta.value = out;
      ta.dispatchEvent(new Event('input', { bubbles: true }));
    }
  }
  // tas：一个或几个输入框，里面有中文的才译
  MochiGit.toEnglish = async function (btn, tas) {
    const all = [].concat(tas);
    if (!all.some((t) => t.value.trim())) return MochiGit.toast('先用中文写好，再点这里译成英文');
    const list = all.filter((t) => /[\u4e00-\u9fff]/.test(t.value));
    if (!list.length) return MochiGit.toast('里面没有中文，不用译');
    if (btn.classList.contains('busy')) return;
    btn.classList.add('busy');
    btn.disabled = true;
    try {
      for (const t of list) await putEnglish(t);
      MochiGit.toast(`译成英文了，发之前看一眼。按 ${MochiGit.modKey}Z 变回中文`);
    } catch (err) {
      MochiGit.toast(MochiGit.errorText(err), true);
    } finally {
      btn.classList.remove('busy');
      btn.disabled = false;
    }
  };
})();
