// MochiGit · Author: LiuZeen
// 设置里「使用习惯」这一节：链接在哪打开……每一项点一下就生效，存在 settings.json 的 options 里（src/main/options.js）
(function () {
  'use strict';
  const MochiGit = window.MochiGit;
  const { esc, api } = MochiGit;

  const seg = (key, items, value) =>
    `<div class="seg" data-opt="${key}" role="radiogroup">${items.map(([v, label]) => `<button role="radio" data-v="${esc(v)}" class="${v === value ? 'on' : ''}" aria-checked="${v === value}">${esc(label)}</button>`).join('')}</div>`;

  MochiGit.mountOptions = async function (box) {
    if (!box) return;
    let o;
    try {
      o = await api('getOptions');
    } catch {
      return; // 读不到就不显示这一节
    }
    const save = async (patch) => {
      try {
        o = await api('setOptions', patch);
        MochiGit.toast('已保存');
      } catch (err) {
        MochiGit.toast(MochiGit.errorText(err), true);
      }
      draw();
    };
    const desk = !MochiGit.isMobile;
    const ZOOMS = [[0.9, '小'], [1, '标准'], [1.1, '大'], [1.25, '更大'], [1.5, '特大']];
    const sw = (key, on, label) => `<label class="inline"><input type="checkbox" data-sw="${key}" ${on ? 'checked' : ''}> ${label}</label>`;
    let recording = false;
    function draw() {
      const near = ZOOMS.reduce((a, b) => (Math.abs(b[0] - o.zoom) < Math.abs(a[0] - o.zoom) ? b : a))[0];
      const at = box.contains(document.activeElement) ? document.activeElement.dataset.keep : '';
      box.innerHTML = `<h4>使用习惯</h4>
        ${desk ? `<div class="opt-lbl">界面大小</div>
        <div class="seg" data-opt="zoom" role="radiogroup">${ZOOMS.map(([v, t]) => `<button role="radio" data-v="${v}" class="${v === near ? 'on' : ''}" aria-checked="${v === near}">${t}</button>`).join('')}</div>
        <div class="help">所有窗口一起变，也可以按 ${MochiGit.modKey}加号、减号，${MochiGit.modKey}0 回到标准。</div>` : ''}
        <div class="opt-lbl">点提交、Issue、PR 和仓库链接时</div>
        ${seg('openIn', [['app', '在 MochiGit 里看'], ['browser', '在浏览器打开']], o.openIn)}
        <div class="help">${MochiGit.isMobile ? '' : `在 MochiGit 里看的时候，按住 ${MochiGit.isMac ? '⌘' : 'Ctrl'} 再点，还是去浏览器。`}软件里没有的页面（Wiki、Projects……）一直用浏览器打开。</div>
        <div class="opt-lbl">看英文</div>
        ${sw('readZh', o.readZh, '英文的仓库简介、群聊和 Issue 标题显示成中文')}
        <div class="help">用你自己的 AI 翻，看得见的才翻，翻过的记在本机不再花钱。鼠标移上去能看原文。</div>
        <div class="opt-lbl">AI 助手</div>
        ${sw('aiTools', o.aiTools, '自己翻代码、Issue 和你的星标，查过再答')}
        <div class="help">答得更准，查了哪些地方会写在回答上面。只看不改；查到的内容会一起发给你配置的 AI，多花一点 token。关掉就只读 README。</div>
        ${desk ? `<div class="opt-lbl">随时叫出主面板的快捷键</div>
        <div class="row"><button class="btn small ${recording ? 'primary' : ''}" data-hotkey data-keep="hotkey">${recording ? '按下想用的键…（Esc 取消）' : o.hotkey ? esc(nice(o.hotkey)) : '设一个快捷键'}</button>${o.hotkey && !recording ? '<button class="btn small ghost" data-nokey>不用了</button>' : ''}</div>
        <div class="help">在别的软件里按一下，主面板就出来；再按一下收进${MochiGit.isMac ? '程序坞' : '托盘'}。默认不设。</div>
        <div class="opt-lbl">免打扰时段</div>
        ${sw('quiet', o.quiet.on, '这段时间不弹系统通知')}
        ${o.quiet.on ? `<div class="row opt-time"><input class="input" type="time" value="${o.quiet.from}" data-time="from" aria-label="从几点"><span>到</span><input class="input" type="time" value="${o.quiet.to}" data-time="to" aria-label="到几点"></div>` : ''}
        <div class="help">只管 GitHub 的系统通知，软件里的角标照常。过了这段时间，把错过的合成一条告诉你。</div>
        ${sw('badge', o.badge, `在${MochiGit.isMac ? '程序坞' : '任务栏'}图标上显示未读通知数`)}
        ${sw('review', o.review, '收藏页显示「今日回顾」（每天挑三条以前划过的话）')}
        <div class="opt-lbl">备份</div>
        <div class="row"><button class="btn small" data-backup="save">备份到文件…</button><button class="btn small" data-backup="restore">从备份恢复…</button></div>
        <div class="help">带上置顶、备注、分组、笔记、AI 对话、阅读记录、设置，还有收藏的标签、批注和心得。不带 GitHub Token、AI 密钥，也不带收藏的 PDF 和网页本身（那个文件夹直接复制就行）。</div>` : ''}`;
      if (at) (box.querySelector(`[data-keep="${at}"]`) || document.body).focus();
    }
    const nice = (k) => k.split('+').map((p) => ({ Control: MochiGit.isMac ? '⌃' : 'Ctrl', Alt: MochiGit.isMac ? '⌥' : 'Alt', Shift: MochiGit.isMac ? '⇧' : 'Shift', Super: MochiGit.isMac ? '⌘' : 'Win', Space: '空格' })[p] || p).join(' + ');
    // 按键 → 'Control+Alt+G'；只按着 Ctrl、Alt 还没按别的：返回 ''
    const keyOf = (e) => {
      const code = e.code;
      const key = /^Key[A-Z]$/.test(code) ? code[3] : /^Digit\d$/.test(code) ? code[5] : /^F\d{1,2}$/.test(code) ? code : { Space: 'Space', ArrowUp: 'Up', ArrowDown: 'Down', ArrowLeft: 'Left', ArrowRight: 'Right', Home: 'Home', End: 'End', PageUp: 'PageUp', PageDown: 'PageDown', Insert: 'Insert', Backquote: '`', Minus: '-', Equal: '=', BracketLeft: '[', BracketRight: ']', Backslash: '\\', Semicolon: ';', Quote: "'", Comma: ',', Period: '.', Slash: '/' }[code] || '';
      return key ? [e.ctrlKey && 'Control', e.altKey && 'Alt', e.shiftKey && 'Shift', e.metaKey && 'Super', key].filter(Boolean).join('+') : '';
    };
    document.addEventListener(
      'keydown',
      (e) => {
        if (!recording || !box.isConnected) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        if (e.key === 'Escape') {
          recording = false;
          return draw();
        }
        const k = keyOf(e);
        if (!k) return;
        recording = false;
        save({ hotkey: k });
      },
      true
    );
    const what = (i) => [i.accounts.length && `${i.accounts.length} 个账号（${i.accounts.join('、')}）`, i.notes && `${i.notes} 篇笔记`, i.chats && `${i.chats} 份 AI 对话`, i.annots && `${i.annots} 份批注`, i.libNotes && `${i.libNotes} 篇心得`].filter(Boolean).join('，') || '只有设置';
    // 恢复以后 AI 那两家怎么样了（ai-portable.js）
    const AI_NAME = { anthropic: 'Anthropic（Claude）', openai: 'OpenAI 兼容接口' };
    const aiSaid = ({ kept = [], used = [] } = {}) =>
      [
        ...kept.map((k) => `${AI_NAME[k.provider]}的地址和模型没换：${k.why === 'key' ? '这台电脑上存着它的密钥，换了地址，密钥就会发到别处去。' : '备份里的地址不是 https，密钥会明文发出去。'}`),
        ...used.map((u) => `${AI_NAME[u.provider]}用上了备份里的地址：${u.host}。密钥要重新填，填之前看一眼是不是你要用的服务。`),
      ].map((t) => `\n\n${t}`).join('');
    async function doBackup(kind, btn) {
      btn.disabled = true;
      try {
        if (kind === 'save') {
          const r = await api('saveBackup');
          if (r) MochiGit.toast(`备份好了：${what(r)}${r.lost ? '。收藏文件夹没找到，里面的批注和心得没放进去' : ''}${r.missed ? `。有 ${r.missed} 个文件正被别的程序占着，没放进去` : ''}`, !!(r.lost || r.missed), { label: '打开所在文件夹', run: () => api('revealBackup', r.file).catch(() => {}) });
          return;
        }
        const info = await api('pickBackup');
        if (!info) return;
        const ok = await MochiGit.confirmDialog({
          title: '从备份恢复',
          message: `这份备份是 ${MochiGit.chatTime(info.at)} 做的，里面有${what(info)}。\n\n恢复后，置顶、分组、设置，还有同一篇笔记、同一份对话会换成备份里的；备份里没有的都留着，收藏的标签和批注合在一起。动手前会先把现在的自动备份一份，恢复错了也能退回来。`,
          okText: '恢复',
        });
        if (!ok) return;
        const r = await api('restoreBackup');
        const again = await MochiGit.confirmDialog({ title: '恢复好了', message: `恢复了 ${r.count} 个文件，重新打开 MochiGit 就全部生效。${r.skipped ? `\n\n收藏文件夹没找到，有 ${r.skipped} 份收藏的批注和心得没恢复。先在「设置 → 本地收藏」里选好位置，再恢复一次。` : ''}${aiSaid(r.ai)}\n\n恢复以前的样子自动存了一份：\n${r.safety}`, okText: '现在重新打开', cancelText: '等一下' });
        if (again) await api('relaunch');
      } catch (err) {
        MochiGit.toast(MochiGit.errorText(err), true);
      } finally {
        btn.disabled = false;
      }
    }
    box.addEventListener('change', (e) => {
      const s = e.target.dataset.sw;
      const t = e.target.dataset.time;
      if (s === 'quiet') save({ quiet: { ...o.quiet, on: e.target.checked } });
      else if (s) save({ [s]: e.target.checked });
      else if (t && e.target.value) save({ quiet: { ...o.quiet, [t]: e.target.value } });
    });
    box.addEventListener('click', (e) => {
      const b = e.target.closest('[data-opt] [data-v]');
      if (b && !b.classList.contains('on')) {
        const key = b.closest('[data-opt]').dataset.opt;
        return save({ [key]: key === 'zoom' ? Number(b.dataset.v) : b.dataset.v });
      }
      if (e.target.closest('[data-hotkey]')) {
        recording = !recording;
        return draw();
      }
      if (e.target.closest('[data-nokey]')) return save({ hotkey: '' });
      const bk = e.target.closest('[data-backup]');
      if (bk) doBackup(bk.dataset.backup, bk);
    });
    if (window.mochigit.onOptions) {
      const off = window.mochigit.onOptions((next) => {
        if (!box.isConnected) return off();
        o = next;
        if (!recording) draw();
      });
    }
    draw();
  };
})();
