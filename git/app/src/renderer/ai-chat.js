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
      <div class="ai-input">
        <textarea placeholder="${MochiGit.esc(opts.placeholder || '问问 AI…（Enter 发送，Shift+Enter 换行）')}"></textarea>
        <button class="btn primary small ai-send" data-act="send" title="发送（Enter）">${MochiGit.icons.send}<span>发送</span></button>
      </div>`;
    const list = el.querySelector('.ai-list');
    const hint = el.querySelector('.ai-hint');
    const input = el.querySelector('textarea');
    const sendBtn = el.querySelector('[data-act="send"]');
    const idlePlaceholder = input.placeholder;
    let current = null; // { streamId, bubble, text, unlisten }
    let renderTimer = null;

    function scrollBottom() {
      // 只有空状态时停在顶部：滚到底会把图标和标题从中间截掉
      if (list.querySelector('.ai-empty')) {
        list.scrollTop = 0;
        return;
      }
      list.scrollTop = list.scrollHeight;
    }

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

    function addMsg(role, content, notice, isError) {
      clearEmpty();
      const row = document.createElement('div');
      row.className = 'ai-msg ' + role;
      if (role !== 'user') row.insertAdjacentHTML('afterbegin', MochiGit.aiMarkHtml('AI'));
      const bubble = document.createElement('div');
      bubble.className = 'ai-bubble';
      if (role === 'user') bubble.textContent = content;
      else bubble.innerHTML = `<div class="md">${MochiGit.renderMarkdown(content)}</div>`;
      if (notice) {
        const n = document.createElement('div');
        n.className = 'ai-notice' + (isError ? ' error' : '');
        n.textContent = notice;
        bubble.appendChild(n);
      }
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
      current.bubble.innerHTML = `<div class="md">${MochiGit.renderMarkdown(MochiGit.closeOpenMarkdown(current.text))}</div>`;
      appendCursor(current.bubble.firstElementChild);
      const nearBottom = list.scrollHeight - list.scrollTop - list.clientHeight < 80;
      if (nearBottom) scrollBottom();
    }

    function finish(notice, isError) {
      if (!current) return;
      clearTimeout(renderTimer);
      renderTimer = null;
      const c = current;
      current = null;
      c.unlisten && c.unlisten();
      c.bubble.innerHTML = c.text ? `<div class="md">${MochiGit.renderMarkdown(c.text)}</div>` : '';
      if (notice) {
        const n = document.createElement('div');
        n.className = 'ai-notice' + (isError ? ' error' : '');
        n.textContent = notice;
        c.bubble.appendChild(n);
      }
      setBusy(false);
      scrollBottom();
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
      addMsg('user', text);
      const bubble = addMsg('assistant', '');
      // 经典：三个跳动的点；萌猫：小猫爪在键盘上敲（两份都放，CSS 按主题只显示一份，读屏也只念显示的那份；猫爪的插画经典主题下是空占位）
      bubble.innerHTML = `<span class="ai-typing" title="AI 正在思考" role="img" aria-label="AI 正在思考"><i></i><i></i><i></i></span>${MochiGit.pawTyping ? `<span class="paw-typing-wrap" title="AI 正在思考" role="img" aria-label="AI 正在思考">${MochiGit.pawTyping()}</span>` : ''}`;
      current = { streamId: null, bubble, text: '' };
      setBusy(true);
      scrollBottom();
      try {
        const r = await MochiGit.api('aiSend', scope, text);
        if (!current) return;
        current.streamId = r.streamId;
        if (current.stopRequested) MochiGit.api('aiStop', r.streamId).catch(() => {});
        if (r.truncated) showTruncated(r.readmeChars);
        current.unlisten = listen(r.streamId, (ev) => {
          if (!current || ev.streamId !== current.streamId) return;
          if (ev.type === 'delta') {
            current.text += ev.text;
            // 节流而不是防抖：字流得很快时也每 60ms 刷新一次，光标跟着走
            if (!renderTimer)
              renderTimer = setTimeout(() => {
                renderTimer = null;
                renderStreaming();
              }, 60);
          } else if (ev.type === 'done') {
            finish(ev.notice, false);
          } else if (ev.type === 'error') {
            finish(ev.message, true);
          }
        });
      } catch (err) {
        finish(MochiGit.errorText(err), true);
      }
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
        send();
      }
    });
    el.querySelector('[data-act="clear"]').addEventListener('click', async () => {
      if (current) return MochiGit.toast('正在回复，先停止再清空');
      const ok = await MochiGit.confirmDialog({ title: '清空对话', message: '确定清空和 AI 的这段对话吗？清空后不能恢复。', okText: '清空', danger: true });
      if (!ok) return;
      try {
        await MochiGit.api('aiClear', scope);
        list.innerHTML = '';
        renderEmpty();
        list.scrollTop = 0;
      } catch (err) {
        MochiGit.toast(MochiGit.errorText(err), true);
      }
    });

    // 空状态：3 个建议问题，点一下直接发送
    const SUGGEST =
      scope === MochiGit.GLOBAL_SCOPE
        ? ['git rebase 和 merge 有什么区别？', '怎么给开源项目提第一个 PR？', '帮我写一个 .gitignore（Node 项目）']
        : ['这个项目是做什么的？', '怎么安装和上手？', '核心代码在哪些目录？'];
    function renderEmpty() {
      if (list.children.length) return;
      const box = document.createElement('div');
      box.className = 'ai-empty';
      box.innerHTML = `${MochiGit.aiMarkHtml()}${MochiGit.mascotSlot ? `<span class="ai-empty-art">${MochiGit.mascotSlot('chat', { idle: 'blink look wave tail' })}</span>` : ''}
        <div class="ai-empty-title">${scope === MochiGit.GLOBAL_SCOPE ? '有什么想问的？' : '问问这个仓库'}</div>
        <div class="ai-empty-sub">${scope === MochiGit.GLOBAL_SCOPE ? 'GitHub 用法、git 命令、某个开源项目……都可以问。' : '已经读过它的 README，可以直接问。'}</div>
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
        const history = await MochiGit.api('aiHistory', scope);
        history.forEach((m) => addMsg(m.role === 'user' ? 'user' : 'assistant', m.content, m.notice || '', false));
        renderEmpty();
        scrollBottom();
      } catch (err) {
        hint.textContent = MochiGit.errorText(err);
        hint.classList.remove('hidden');
      }
      if (scope !== MochiGit.GLOBAL_SCOPE) {
        try {
          const info = await MochiGit.api('aiContext', scope);
          if (info.truncated) showTruncated(info.readmeChars);
        } catch {
          /* 没登录等情况，发消息时会再报错 */
        }
      }
    })();

    return {
      el,
      scope,
      focus: () => input.focus(),
      isBusy: () => !!current,
    };
  };
})();
