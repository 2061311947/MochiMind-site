// MochiGit · Author: LiuZeen
// AI 对话组件：仓库窗口右侧栏（每个仓库一份）和主面板的全局「AI 助手」都用它。
// 对话记录由主进程按 scope 永久保存（userData/ai-history/<owner>__<repo>.json）。
(function () {
  'use strict';
  const MochiGit = (window.MochiGit = window.MochiGit || {});

  // 一个全局订阅，按 streamId 分发；还没登记的 streamId 先缓存起来，防止事件比 aiSend 的返回先到
  const handlers = new Map();
  const pending = new Map();
  let subscribed = false;
  function ensureSubscribed() {
    if (subscribed || !window.mochigit) return;
    subscribed = true;
    window.mochigit.onAiEvent((ev) => {
      const h = handlers.get(ev.streamId);
      if (h) h(ev);
      else {
        if (!pending.has(ev.streamId)) pending.set(ev.streamId, []);
        pending.get(ev.streamId).push(ev);
      }
    });
  }
  function listen(streamId, fn) {
    handlers.set(streamId, fn);
    const queued = pending.get(streamId);
    if (queued) {
      pending.delete(streamId);
      queued.forEach(fn);
    }
    return () => handlers.delete(streamId);
  }

  // 流式输出时，最后一段经常停在半个标记上（「可以在 **菜单」「```js」），marked 会把它原样显示成 ** 和 ```。
  // 渲染前临时补全：没闭合的代码块补一个结束围栏；最后一段里落单的 ** / * / ~~ / ` 补上结尾；
  // 刚打出来、后面还没有字的开头标记先去掉。只影响显示，保存的原文不变；回复结束后用原文重新渲染。
  function markerCounts(t) {
    // 行内代码里的符号不算；行首的「* 」是列表符号，也不算强调
    const p = t.replace(/`[^`]*`/g, '').replace(/^\s*\* /gm, '');
    return {
      strong: (p.match(/\*\*/g) || []).length,
      em: (p.replace(/\*\*/g, '').match(/\*/g) || []).length,
      del: (p.match(/~~/g) || []).length,
    };
  }
  MochiGit.closeOpenMarkdown = function (src) {
    const text = String(src || '');
    let fence = '';
    for (const line of text.split('\n')) {
      const m = /^ {0,3}(`{3,}|~{3,})/.exec(line);
      if (!m) continue;
      if (!fence) fence = m[1][0].repeat(m[1].length);
      else if (line.trim().startsWith(fence) && !line.trim().slice(fence.length).trim()) fence = '';
    }
    if (fence) return text + (text.endsWith('\n') ? '' : '\n') + fence;
    const cut = text.lastIndexOf('\n\n');
    const head = cut >= 0 ? text.slice(0, cut + 2) : '';
    let tail = cut >= 0 ? text.slice(cut + 2) : text;
    if ((tail.match(/`/g) || []).length % 2) tail += '`';
    // 末尾刚打出来、后面还没有字的开头标记：先去掉，免得补成「****」
    const end = /(\*+|~~)$/.exec(tail);
    if (end) {
      const c = markerCounts(tail);
      if (end[1] === '~~' ? c.del % 2 : c.strong % 2 || c.em % 2) tail = tail.slice(0, -end[1].length);
    }
    const c = markerCounts(tail);
    let close = '';
    if (c.em % 2) close += '*';
    if (c.strong % 2) close += '**';
    if (c.del % 2) close += '~~';
    // 链接打到一半：[文字](https://…  补上右括号
    if (/\[[^\]\n]*\]\([^)\s]*$/.test(tail)) close += ')';
    // 结尾标记前面不能是空格，否则 marked 不认它是结尾
    return head + (close ? tail.replace(/[ \t]+$/, '') : tail) + close;
  };

  // opts: { scope, title, placeholder }
  //   files / onRef(路径, 行)：回答里的文件能点开；onPage(页)：回答里的「第 3 页」能点；onSave(文字) + saveLabel：回答下面多一个「存进……」
  //   empty: { title, sub, none, suggest }：还没聊过时写什么；none：没有内容可看时写什么
  MochiGit.createAiChat = function (opts) {
    ensureSubscribed();
    const scope = opts.scope;
    const el = document.createElement('div');
    el.className = 'ai-chat';
    el.innerHTML = `
      <div class="ai-head">
        ${MochiGit.aiMarkHtml()}
        <span class="ai-title ellipsis">${MochiGit.esc(opts.title || 'AI 助手')}</span>
        <button class="icon-btn" data-act="clear" title="清空对话">${MochiGit.icons.trash}</button>
      </div>
      <div class="ai-hint hidden"></div>
      <div class="ai-list"></div>
      <div class="ai-about hidden" title="接着问的时候，AI 还会看着这个；点 × 就不看了">${MochiGit.icons.sparkles}<span class="t"></span><button class="icon-btn" data-act="about-off" aria-label="不看这个了">${MochiGit.icons.close}</button></div>
      <div class="ai-input">
        <textarea placeholder="${MochiGit.esc(opts.placeholder || '问问 AI…（Enter 发送，Shift+Enter 换行）')}"></textarea>
        <button class="btn primary small ai-send" data-act="send" title="发送（Enter）">${MochiGit.icons.send}<span>发送</span></button>
      </div>`;
    const list = el.querySelector('.ai-list');
    const hint = el.querySelector('.ai-hint');
    const input = el.querySelector('textarea');
    const sendBtn = el.querySelector('[data-act="send"]');
    const idlePlaceholder = input.placeholder;
    let current = null; // { streamId, bubble, body, text, steps, unlisten }
    let about = null; // 点「问 AI」带来的：正在看的那条讨论、改动、文件（ask-ai.js），接着问还带着
    const aboutBar = el.querySelector('.ai-about');
    function setAbout(a) {
      about = a;
      aboutBar.classList.toggle('hidden', !a);
      aboutBar.querySelector('.t').textContent = a ? `正在看：${a.title}` : '';
    }
    aboutBar.querySelector('[data-act="about-off"]').addEventListener('click', () => (setAbout(null), input.focus()));
    let renderTimer = null;

    function scrollBottom() {
      // 只有空状态时停在顶部：滚到底会把图标和标题从中间截掉
      if (list.querySelector('.ai-empty')) {
        list.scrollTop = 0;
        return;
      }
      list.scrollTop = list.scrollHeight;
    }

    // 用户往上翻着看前面的内容时，新来的字不能把他拽回底部
    const nearBottom = () => list.scrollHeight - list.scrollTop - list.clientHeight < 80;

    // 流式光标跟在最后一个字后面：钻进最后一个块元素（段落、列表项……）里面再追加
    const BLOCK_TAGS = /^(P|UL|OL|LI|BLOCKQUOTE|H[1-6]|DIV|TABLE|THEAD|TBODY|TR|TD|TH|DETAILS)$/;
    function appendCursor(md) {
      let target = md;
      while (target.lastElementChild && BLOCK_TAGS.test(target.lastElementChild.tagName)) target = target.lastElementChild;
      if (target.tagName === 'TABLE' || target.tagName === 'THEAD' || target.tagName === 'TBODY' || target.tagName === 'TR') target = md;
      const cursor = document.createElement('span');
      cursor.className = 'ai-cursor';
      target.appendChild(cursor);
    }

    // 「查了 5 处」：AI 自己翻过哪些文件、Issue，点开看清单；正在查的那一处写在标题上
    function drawSteps(bubble, steps, live) {
      if (!steps || !steps.length) return;
      let box = bubble.querySelector('.ai-steps');
      if (!box) {
        box = document.createElement('details');
        box.className = 'ai-steps';
        box.innerHTML = '<summary></summary><ul></ul>';
        bubble.prepend(box);
      }
      const now = live && steps.filter((s) => s.state === 'run').pop();
      box.classList.toggle('busy', !!now);
      box.querySelector('summary').innerHTML = `${MochiGit.icons.search}<span class="ellipsis">${now ? `正在${MochiGit.esc(now.text)}…` : `查了 ${steps.length} 处`}</span>`;
      box.querySelector('ul').innerHTML = steps.map((s) => `<li class="${s.fail || s.state === 'fail' ? 'fail' : ''}">${MochiGit.esc(s.text)}${s.fail || s.state === 'fail' ? '（没成功）' : ''}</li>`).join('');
    }

    // 回答里写的 `src/a.js:12`：仓库里真有这个文件的，点一下就打开
    const REF = /^([\w@.+()[\]/-]+?)(?::L?(\d+)(?:[-–]L?\d+)?)?$/;
    async function linkRefs(root) {
      if (!opts.files) return;
      const found = [];
      for (const c of root.querySelectorAll('.md code')) {
        const m = !c.closest('pre, a') && REF.exec(c.textContent.trim());
        if (m && /\/|\.[a-z]\w{0,9}$/i.test(m[1])) found.push([c, m[1].replace(/^\.?\//, ''), Number(m[2]) || 0]);
      }
      if (!found.length) return;
      const files = await opts.files().catch(() => null);
      for (const [c, path, line] of files ? found : []) {
        if (!files.has(path)) continue;
        c.classList.add('ref');
        Object.assign(c, { tabIndex: 0, title: `打开 ${path}${line ? ` 第 ${line} 行` : ''}` });
        c.setAttribute('role', 'link');
        c.addEventListener('click', () => opts.onRef(path, line));
        c.addEventListener('keydown', (e) => e.key === 'Enter' && opts.onRef(path, line));
      }
    }

    // 回答里的「第 3 页」变成按钮，点一下翻过去
    function linkPages(root) {
      if (!opts.onPage) return;
      const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, (n) => (n.parentElement.closest('pre, code, a, button') || !/第\s*\d+/.test(n.data) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT));
      const nodes = [];
      while (walk.nextNode()) nodes.push(walk.currentNode);
      for (const n of nodes) {
        const parts = n.data.split(/(第\s*\d{1,4}(?:\s*[-–—~、至到]\s*\d{1,4})?\s*页)/);
        if (parts.length < 2) continue;
        n.replaceWith(
          ...parts.map((t, i) => {
            if (i % 2 === 0) return document.createTextNode(t);
            // 用 span 不用 button：按钮自成一块，后面的句号会被挤到下一行
            const b = document.createElement('span');
            b.className = 'pg-ref';
            b.tabIndex = 0;
            b.setAttribute('role', 'link');
            b.textContent = t;
            const go = () => opts.onPage(Number(/\d+/.exec(t)[0]));
            b.addEventListener('click', go);
            b.addEventListener('keydown', (e) => e.key === 'Enter' && go());
            return b;
          })
        );
      }
    }

    // 回答下面的小按钮：复制、存起来
    function addActs(bubble, content) {
      if (!String(content || '').trim() || bubble.querySelector('.ai-acts')) return;
      const acts = document.createElement('div');
      acts.className = 'ai-acts';
      acts.innerHTML = `<button data-k="copy" title="复制这条回答">${MochiGit.icons.copy}<span>复制</span></button>${opts.onSave ? `<button data-k="save">${MochiGit.icons.note}<span>${MochiGit.esc(opts.saveLabel || '存起来')}</span></button>` : ''}`;
      acts.addEventListener('click', async (e) => {
        const b = e.target.closest('[data-k]');
        if (!b) return;
        try {
          if (b.dataset.k === 'save') await opts.onSave(content);
          else {
            await MochiGit.api('copyText', content);
            MochiGit.toast('复制好了');
          }
        } catch (err) {
          MochiGit.toast(MochiGit.errorText(err), true);
        }
      });
      bubble.append(acts);
    }

    function addMsg(role, content, notice, isError, aboutTitle, steps) {
      clearEmpty();
      const row = document.createElement('div');
      row.className = 'ai-msg ' + role;
      if (role !== 'user') row.insertAdjacentHTML('afterbegin', MochiGit.aiMarkHtml('AI'));
      const bubble = document.createElement('div');
      bubble.className = 'ai-bubble';
      if (role === 'user') {
        bubble.textContent = content;
        if (aboutTitle) {
          const t = document.createElement('div');
          t.className = 'ai-on ellipsis';
          t.textContent = t.title = aboutTitle;
          bubble.prepend(t);
        }
      }
      else {
        bubble.innerHTML = `<div class="ai-body"><div class="md">${MochiGit.renderAiMarkdown(content)}</div></div>`;
        drawSteps(bubble, steps);
        linkRefs(bubble);
        linkPages(bubble);
      }
      if (notice) {
        const n = document.createElement('div');
        n.className = 'ai-notice' + (isError ? ' error' : '');
        n.textContent = notice;
        bubble.appendChild(n);
      }
      if (role !== 'user') addActs(bubble, content);
      row.appendChild(bubble);
      list.appendChild(row);
      return bubble;
    }

    function setBusy(busy) {
      sendBtn.innerHTML = busy ? `${MochiGit.icons.stop}<span>停止</span>` : `${MochiGit.icons.send}<span>发送</span>`;
      sendBtn.title = busy ? '停止生成' : '发送（Enter）';
      sendBtn.setAttribute('aria-label', busy ? '停止' : '发送');
      sendBtn.classList.toggle('busy', busy);
      // 回复中换一句短提示：窄侧栏里长提示会折成两行
      input.placeholder = busy ? '回复中，可以先写下一句…' : idlePlaceholder;
    }

    function renderStreaming() {
      if (!current) return;
      const follow = nearBottom();
      current.body.innerHTML = `<div class="md">${MochiGit.renderAiMarkdown(MochiGit.closeOpenMarkdown(current.text))}</div>`;
      appendCursor(current.body.firstElementChild);
      if (follow) scrollBottom();
    }

    function finish(notice, isError) {
      if (!current) return;
      clearTimeout(renderTimer);
      renderTimer = null;
      const c = current;
      const follow = nearBottom();
      current = null;
      c.unlisten && c.unlisten();
      c.body.innerHTML = c.text ? `<div class="md">${MochiGit.renderAiMarkdown(c.text)}</div>` : '';
      drawSteps(c.bubble, c.steps);
      linkRefs(c.body);
      linkPages(c.body);
      if (notice) {
        const n = document.createElement('div');
        n.className = 'ai-notice' + (isError ? ' error' : '');
        n.textContent = notice;
        c.bubble.appendChild(n);
      }
      addActs(c.bubble, c.text);
      // 一个字都没回就失败了：把问题放回输入框，改好设置或网络恢复后按 Enter 就能再问，不用重打
      if (isError && !c.text && !input.value.trim()) input.value = c.question;
      setBusy(false);
      if (follow) scrollBottom();
    }

    // 经典：三个跳动的点；萌猫：小猫爪在键盘上敲（两份都放，CSS 按主题只显示一份，读屏也只念显示的那份；猫爪的插画经典主题下是空占位）
    function showTyping(bubble) {
      bubble.innerHTML = `<span class="ai-typing" title="AI 正在思考" role="img" aria-label="AI 正在思考"><i></i><i></i><i></i></span>${MochiGit.pawTyping ? `<span class="paw-typing-wrap" title="AI 正在思考" role="img" aria-label="AI 正在思考">${MochiGit.pawTyping()}</span>` : ''}`;
    }

    async function send() {
      if (current) {
        // 正在回复 → 这个按钮是「停止」。还没拿到 streamId（主进程还在读 README）就先记下，拿到后马上停
        if (current.streamId) MochiGit.api('aiStop', current.streamId).catch(() => {});
        else current.stopRequested = true;
        return;
      }
      const text = input.value.trim();
      if (!text) return;
      input.value = '';
      addMsg('user', text, '', false, about && about.title);
      current = begin('', text);
      showTyping(current.body);
      setBusy(true);
      scrollBottom();
      try {
        const r = await MochiGit.api('aiSend', scope, text, about);
        if (!current) return;
        if (current.stopRequested) MochiGit.api('aiStop', r.streamId).catch(() => {});
        if (r.truncated && !opts.empty) showTruncated(r.readmeChars);
        follow(r.streamId);
      } catch (err) {
        finish(MochiGit.errorText(err), true);
      }
    }

    const begin = (text, question, steps = []) => {
      const bubble = addMsg('assistant', '');
      return { streamId: null, bubble, body: bubble.querySelector('.ai-body'), text, question, steps: steps.slice() };
    };

    // 收这条回复的字
    function follow(streamId) {
      current.streamId = streamId;
      current.unlisten = listen(streamId, (ev) => {
        if (!current || ev.streamId !== current.streamId) return;
        if (ev.type === 'delta') {
          current.text += ev.text;
          // 节流而不是防抖：字流得很快时也每 60ms 刷新一次，光标跟着走
          if (!renderTimer)
            renderTimer = setTimeout(() => {
              renderTimer = null;
              renderStreaming();
            }, 60);
        } else if (ev.type === 'step') {
          const down = nearBottom();
          const at = current.steps.findIndex((s) => s.id === ev.step.id);
          at < 0 ? current.steps.push(ev.step) : (current.steps[at] = ev.step);
          drawSteps(current.bubble, current.steps, true);
          if (down) scrollBottom();
        } else if (ev.type === 'done') {
          finish(ev.notice, false);
        } else if (ev.type === 'error') {
          finish(ev.message, true);
        }
      });
    }

    // 上次关掉窗口时还没回复完：接着往下显示
    function resume(live, question) {
      current = begin(live.text, question, live.steps);
      showTyping(current.body);
      drawSteps(current.bubble, current.steps, true);
      setBusy(true);
      if (live.text) renderStreaming();
      follow(live.streamId);
    }

    function showTruncated(chars) {
      // 一行就够：空状态的建议问题不能被它挤出去；完整说明放在悬停提示里
      const n = Number(chars) || 0;
      hint.textContent = 'README 太长，AI 只读了前 6 万字';
      hint.title = `README 有 ${n} 个字符，只把前 60000 个字符发给了 AI，并在提示里告诉它已截断。`;
      hint.classList.add('one-line');
      hint.classList.remove('hidden');
    }

    sendBtn.addEventListener('click', send);
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
        e.preventDefault();
        // 正在回复时可以先写下一句，但 Enter 不能算成点「停止」：写好的留着，回复完再发
        if (current) MochiGit.toast('等这条回复完再发，要停下就点「停止」');
        else send();
      }
    });
    el.querySelector('[data-act="clear"]').addEventListener('click', async () => {
      if (current) return MochiGit.toast('正在回复，先停止再清空');
      const ok = await MochiGit.confirmDialog({ title: '清空对话', message: '确定清空和 AI 的这段对话吗？清空后不能恢复。', okText: '清空', danger: true });
      if (!ok) return;
      try {
        await MochiGit.api('aiClear', scope);
        list.innerHTML = '';
        setAbout(null);
        renderEmpty();
        list.scrollTop = 0;
      } catch (err) {
        MochiGit.toast(MochiGit.errorText(err), true);
      }
    });

    // 空状态：3 个建议问题，点一下直接发送
    const SUGGEST = opts.empty
      ? opts.empty.suggest
      : scope === MochiGit.GLOBAL_SCOPE
        ? ['我收藏过哪些能处理 PDF 的项目？', '帮我找一个轻量的截图工具', '怎么给开源项目提第一个 PR？']
        : ['这个项目是做什么的？', '怎么安装和上手？', '核心代码在哪些目录？', '画一张图，说明它是怎么工作的'];
    function renderEmpty() {
      if (list.children.length) return;
      const box = document.createElement('div');
      box.className = 'ai-empty';
      box.innerHTML = `${MochiGit.aiMarkHtml()}${MochiGit.mascotSlot ? `<span class="ai-empty-art">${MochiGit.mascotSlot('chat', { idle: 'blink look wave tail' })}</span>` : ''}
        <div class="ai-empty-title">${opts.empty ? opts.empty.title : scope === MochiGit.GLOBAL_SCOPE ? '有什么想问的？' : '问问这个仓库'}</div>
        <div class="ai-empty-sub">${opts.empty ? opts.empty.sub : scope === MochiGit.GLOBAL_SCOPE ? 'GitHub 用法、git 命令都可以问，也能让它翻你的星标、在 GitHub 上找项目。' : '它会先读 README，不够就自己翻代码和 Issue。'}</div>
        <div class="ai-suggest"></div>`;
      const sug = box.querySelector('.ai-suggest');
      SUGGEST.forEach((q) => {
        const b = document.createElement('button');
        b.innerHTML = MochiGit.icons.sparkles;
        b.appendChild(document.createTextNode(q));
        b.addEventListener('click', () => {
          if (current) return;
          input.value = q;
          send();
        });
        sug.appendChild(b);
      });
      list.appendChild(box);
    }
    function clearEmpty() {
      const e = list.querySelector('.ai-empty');
      if (e) e.remove();
    }

    // 载入历史
    (async () => {
      try {
        const live = await MochiGit.api('aiResume', scope); // 先接上还在回复的那条，再读记录：反过来的话，中间正好回复完就两边都没有
        const history = await MochiGit.api('aiHistory', scope);
        history.forEach((m) => addMsg(m.role === 'user' ? 'user' : 'assistant', m.content, m.notice || '', false, m.about, m.steps));
        renderEmpty();
        const last = history[history.length - 1];
        if (live && !current && last && last.role === 'user') resume(live, last.content);
        scrollBottom();
      } catch (err) {
        hint.textContent = MochiGit.errorText(err);
        hint.classList.remove('hidden');
      }
      if (scope !== MochiGit.GLOBAL_SCOPE) {
        try {
          const info = await MochiGit.api('aiContext', scope);
          if (info.truncated && !opts.empty) showTruncated(info.readmeChars);
          const sub = list.querySelector('.ai-empty-sub');
          if (sub && !info.readmeChars) sub.textContent = opts.empty ? opts.empty.none : '没有读到 README，它会自己翻文件再回答。';
        } catch {
          /* 没登录等情况，发消息时会再报错 */
        }
      }
    })();

    return {
      el,
      scope,
      focus: () => input.focus(),
      setAbout,
      // 带着正在看的内容直接问一句
      ask(question, a) {
        if (current) return MochiGit.toast('等这条回复完再问，要停下就点「停止」');
        setAbout(a);
        const draft = input.value;
        input.value = question;
        send();
        input.value = draft; // 写了一半的还在
      },
      isBusy: () => !!current,
    };
  };
})();
