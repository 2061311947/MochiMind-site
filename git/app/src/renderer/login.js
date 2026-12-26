// MochiGit · Author: LiuZeen
// 登录窗口：左边品牌区，右边表单——账号卡片（圆角方形头像，可切换记住的账号）→ 两张登录方式卡片（本机 gh / 粘贴 Token）
// → 输入框和下面的说明（出错时说明换成错误）→ 自动登录 / 记住账号 → 登录按钮 → 一行注册链接。
// token 只进不出：输入框里的 token 交给主进程验证、加密保存，主进程从不把 token 发回页面。
(function () {
  'use strict';
  const MochiGit = window.MochiGit;
  const { esc, api } = MochiGit;
  const $ = (sel) => document.querySelector(sel);

  const TOKEN_URL = 'https://github.com/settings/tokens/new?scopes=repo,read:user,notifications&description=MochiGit';
  const GH_URL = 'https://cli.github.com';

  // 登录窗口自己用的几个图标（和 common.js 同一套 24 网格、1.75 描边）
  const svg = (d) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
  const ic = {
    minus: svg('<path d="M5 12h14"/>'),
    close: MochiGit.icons.close,
    gear: MochiGit.icons.gear,
    chevron: svg('<path d="m6 9 6 6 6-6"/>'),
    eye: svg('<path d="M2.06 12.35a1 1 0 0 1 0-.7 10.75 10.75 0 0 1 19.88 0 1 1 0 0 1 0 .7 10.75 10.75 0 0 1-19.88 0"/><circle cx="12" cy="12" r="3"/>'),
    eyeOff: svg('<path d="M10.73 5.08A10.43 10.43 0 0 1 12 5c4.4 0 8.2 2.7 9.94 6.65a1 1 0 0 1 0 .7 10.8 10.8 0 0 1-1.44 2.49M14.08 14.16a3 3 0 0 1-4.24-4.24M17.48 17.5A10.75 10.75 0 0 1 2.06 12.35a1 1 0 0 1 0-.7 10.75 10.75 0 0 1 4.45-5.14"/><path d="m2 2 20 20"/>'),
    key: svg('<path d="m15.5 7.5 2.3 2.3a1 1 0 0 0 1.4 0l2.1-2.1a1 1 0 0 0 0-1.4L19 4"/><path d="m21 2-9.6 9.6"/><circle cx="7.5" cy="15.5" r="5.5"/>'),
    terminal: svg('<path d="m4 17 6-6-6-6M12 19h8"/>'),
    check: svg('<path d="M20 6 9 17l-5-5"/>'),
    checkCircle: svg('<circle cx="12" cy="12" r="10"/><path d="m8.5 12.5 2.5 2.5 4.5-5"/>'),
    alert: MochiGit.icons.alertTriangle,
    alertCircle: svg('<circle cx="12" cy="12" r="10"/><path d="M12 8v4.5M12 16h.01"/>'),
    trash: svg('<path d="M18 6 6 18M6 6l12 12"/>'),
    plus: svg('<path d="M12 5v14M5 12h14"/>'),
  };

  const state = {
    accounts: [], // 记住的账号
    gh: null, // { installed, login }；null = 还在检测
    sel: null, // 当前选中的账号（null = 新账号）
    mode: 'token', // 'gh' | 'token'
    busy: false,
    auto: null, // 启动时正在进行的自动登录 { login }
    showToken: false,
    error: null, // { message, field, warn, net, switchTo, offline }：显示在输入框下面
  };

  // ---------- 账号 ----------
  const lower = (s) => String(s || '').toLowerCase();
  const ghAvatar = (login) => `https://github.com/${encodeURIComponent(login)}.png?size=144`;

  function remembered(login) {
    return state.accounts.find((a) => lower(a.login) === lower(login)) || null;
  }

  // 列表里的「本机 gh 检测到的账号」：已经记住了就不重复列
  // gh 版本太旧（没有 gh auth token）时，认出了账号也登录不了，不列
  function ghCandidate() {
    if (!state.gh || !state.gh.login || state.gh.problem === 'old') return null;
    const r = remembered(state.gh.login);
    return r ? null : { login: state.gh.login, name: '', avatar_url: ghAvatar(state.gh.login), source: 'gh', remembered: false, hasToken: false };
  }

  function asSel(a) {
    return a ? { ...a, remembered: true } : null;
  }

  function isGhLogin(login) {
    return !!(state.gh && state.gh.login && lower(state.gh.login) === lower(login));
  }

  function select(acc, opts = {}) {
    state.sel = acc;
    // 选了账号就切到它的登录方式；「使用其他账号」用 Token（gh 的账号由 gh 自己决定）
    if (!opts.keepMode) state.mode = acc && acc.source === 'gh' ? 'gh' : 'token';
    $('#cb-remember').checked = true;
    // 手机上新账号默认自动登录（手机 App 一般不每次都重新登录）
    $('#cb-auto').checked = acc && acc.remembered ? !!acc.autoLogin : !!MochiGit.isMobile;
    if (!opts.keepMode) $('#token').value = ''; // keepMode：检测 gh 回来自动选的，用户可能已经粘贴了 Token
    clearError();
    render();
  }

  function defaultSelection(current) {
    const cur = current && remembered(current);
    if (cur) return asSel(cur);
    const g = ghCandidate();
    if (g) return g;
    if (state.accounts[0]) return asSel(state.accounts[0]);
    return null;
  }

  // ---------- 渲染 ----------
  function render() {
    renderAcctCard();
    renderMode();
    renderFieldText();
    renderSubmitLabel();
  }

  // 来源标签：本机 gh 正登录着这个账号 → 带勾的绿色「本机 gh 已登录」（代替头像上的在线状态点）
  function sourceTag(a, long) {
    if (a.source !== 'gh') return '<span class="src">Token</span>';
    if (isGhLogin(a.login)) return `<span class="src gh">${ic.check}${long ? '本机 gh 已登录' : '本机 gh'}</span>`;
    return '<span class="src">gh</span>';
  }

  function renderAcctCard() {
    const s = state.sel;
    $('#acct-face').innerHTML = s ? MochiGit.avatar(s.avatar_url || ghAvatar(s.login), s.login) : `<span class="avatar plus">${ic.plus}</span>`;
    const name = $('#acct-name');
    if (s) name.innerHTML = esc(s.login) + (s.name ? `<span class="real">${esc(s.name)}</span>` : '');
    else name.textContent = '新账号';
    const meta = $('#acct-meta');
    if (!s) meta.textContent = '用 Token 登录后自动识别是谁';
    else if (!s.remembered) meta.innerHTML = `${sourceTag(s, true)}<span>还没有记住</span>`;
    else meta.innerHTML = `${sourceTag(s, true)}<span>${s.lastLoginAt ? '上次登录 ' + esc(MochiGit.relTime(s.lastLoginAt)) : ''}</span>`;
    $('#acct-btn').title = s ? `${s.login}（点击切换账号）` : '点击选择记住的账号';
    $('#acct-btn').setAttribute('aria-label', s ? `当前账号 ${s.login}，点击切换` : '新账号，点击选择记住的账号');
  }

  // 本机 gh 的状态：'pending' 检测中 / 'none' 没装 / 'timeout' 没响应 / 'old' 版本太旧 / 'invalid' 登录已失效 / 'nologin' 没登录 / 'ok'
  function ghStatus() {
    const g = state.gh;
    if (!g) return 'pending';
    if (!g.installed) return 'none';
    if (g.problem === 'timeout' || g.problem === 'old' || g.problem === 'invalid') return g.problem;
    return g.login ? 'ok' : 'nologin';
  }
  const GH_SUB = { pending: '正在检测本机 gh…', none: '未检测到 gh', timeout: 'gh 没有响应', old: 'gh 版本太旧', invalid: 'gh 登录已失效', nologin: 'gh 还没有登录', ok: '推荐 · 不保存 Token' };

  function renderMode() {
    document.querySelectorAll('#methods [data-mode]').forEach((b) => {
      const on = b.dataset.mode === state.mode;
      b.classList.toggle('on', on);
      b.setAttribute('aria-checked', String(on));
      b.tabIndex = on ? 0 : -1;
    });
    // gh 卡片的副标题直接写 gh 的状态，不用点进去也知道能不能用
    const st = ghStatus();
    const ghCard = $('#methods [data-mode=gh]');
    ghCard.querySelector('.m-sub').textContent = GH_SUB[st];
    ghCard.classList.toggle('unavail', st !== 'ok' && st !== 'pending');
    ghCard.title = st === 'ok' || st === 'pending' ? '' : GH_SUB[st] + '，点开看怎么办';
    const gh = state.mode === 'gh';
    $('#gh-line').classList.toggle('hidden', !gh);
    $('#token-box').classList.toggle('hidden', gh);
    if (gh) renderGhLine();
    else {
      const saved = state.sel && state.sel.hasToken;
      $('#token').placeholder = saved ? '已保存 Token，可直接登录（或粘贴新的）' : '粘贴 ghp_… 或 github_pat_…';
      $('#token-box').classList.toggle('saved', !!saved);
    }
  }

  function renderGhLine() {
    const line = $('#gh-line');
    const text = $('#gh-text');
    let cls = '';
    let icon = ic.checkCircle;
    const st = ghStatus();
    if (st === 'pending') {
      cls = 'pending';
      icon = ic.terminal;
      text.textContent = '正在检测本机 gh…';
    } else if (st !== 'ok') {
      cls = 'warn';
      icon = ic.alertCircle;
      text.textContent = {
        none: '没有检测到 GitHub CLI（gh）',
        timeout: 'gh 超过 10 秒没有响应',
        old: `gh 版本太旧${state.gh.version ? `（${state.gh.version}）` : ''}，没有 gh auth token`,
        invalid: 'gh 里保存的登录已失效',
        nologin: 'gh 还没有登录',
      }[st];
    } else if (state.sel && state.sel.remembered && state.sel.source === 'gh' && !isGhLogin(state.sel.login)) {
      cls = 'warn';
      icon = ic.alertCircle;
      text.textContent = `gh 当前登录的是 ${state.gh.login}，不是 ${state.sel.login}`;
    } else {
      text.innerHTML = `将使用 gh 当前登录的账号 <b>${esc(state.gh.login)}</b>`;
    }
    line.className = 'gh-line' + (cls ? ' ' + cls : '');
    $('#gh-ic').innerHTML = icon;
    line.title = text.textContent;
  }

  // 输入框下面的一行：平时是说明（带链接），出错时换成错误
  function renderFieldText() {
    const help = $('#field-help');
    const err = $('#field-error');
    const hasErr = !!state.error;
    help.hidden = hasErr;
    err.hidden = !hasErr;
    $('#token-box').classList.toggle('invalid', hasErr && state.error.field && state.mode === 'token');
    if (hasErr) {
      $('#fe-text').textContent = state.error.message;
      $('#fe-text').append(...errorHelp());
      err.classList.toggle('warn', !!state.error.warn);
      return;
    }
    if (state.mode === 'gh') {
      const link = (kind, text) => `<a href="#" data-internal="1" data-help="${kind}">${text}</a>`;
      const st = ghStatus();
      if (st === 'pending') {
        help.textContent = '正在运行 gh auth status，看本机 gh 登录的是哪个账号…';
      } else if (st === 'none') {
        help.innerHTML = `${link('gh', '下载 GitHub CLI')}，装好后在终端运行 <b>gh auth login</b>，再${link('redetect', '重新检测')}；或者${link('use-token', '改用 Token')}。`;
      } else if (st === 'timeout') {
        help.innerHTML = `可以在终端运行 <b>gh auth status</b> 看看卡在哪里，然后${link('redetect', '重新检测')}；或者${link('use-token', '改用 Token')}。`;
      } else if (st === 'old') {
        help.innerHTML = `${link('gh', '升级 GitHub CLI')}到 2.17 以上，再${link('redetect', '重新检测')}；或者${link('use-token', '改用 Token')}。`;
      } else if (st === 'invalid') {
        help.innerHTML = `在终端重新运行 <b>gh auth login</b>，再${link('redetect', '重新检测')}；或者${link('use-token', '改用 Token')}。`;
      } else if (st === 'nologin') {
        help.innerHTML = `先在终端运行 <b>gh auth login</b> 登录一次，再${link('redetect', '重新检测')}；或者${link('use-token', '改用 Token')}。`;
      } else if (state.sel && state.sel.remembered && state.sel.source === 'gh' && !isGhLogin(state.sel.login)) {
        help.innerHTML = `在终端运行 <b>gh auth switch</b> 切换后${link('redetect', '重新检测')}，或者${link('use-gh', `改用 ${esc(state.gh.login)} 登录`)}。`;
      } else {
        help.textContent = '每次登录时向 gh 现取 Token，MochiGit 不另外保存。';
      }
    } else {
      // 窗口只有 400 高，说明保持两行以内；预选了哪些权限、repo 权限的用途放在链接的悬停提示里
      help.innerHTML =
        `没有 Token？<a href="#" data-internal="1" data-help="token" title="已预选 repo、read:user、notifications（建议用 classic）。repo 用来看你的私有仓库、Star 和在讨论里发言；只想看公开内容，可以在 GitHub 页面上改勾 public_repo">在 GitHub 新建一个</a>（已预选所需权限）。` +
        `Token 加密存在本机，只发给 GitHub · <a href="${MochiGit.PRIVACY_URL}">隐私政策</a>`;
    }
  }

  // 接在错误后面：能做什么。连不上 GitHub：检查网络 / 改连接方式；用的是记住的账号，还可以先不联网打开
  function errorHelp() {
    const e = state.error;
    const link = (kind, text, title) => {
      const a = document.createElement('a');
      a.href = '#';
      a.dataset.internal = '1';
      a.dataset.err = kind;
      a.textContent = text;
      if (title) a.title = title;
      return a;
    };
    const out = [];
    const open = e.offline ? link('offline', '先不联网打开', `${MochiGit.isMobile ? '' : '本地收藏、'}笔记照常能用，星标看上次的列表，连上以后自动恢复`) : null;
    if (e.net && MochiGit.isMobile) out.push('请检查手机的网络。');
    else if (e.net && e.switchTo) out.push(link('switch-net', MochiGit.switchLabel(e.switchTo), `系统代理：${e.switchTo.proxy}`), open ? '，或者' : '');
    else if (e.net) out.push('请检查网络，或者看看', link('net-settings', '连接方式'), '。');
    if (open) out.push(open);
    return out;
  }

  function renderSubmitLabel() {
    if (state.busy) return;
    // 能确定会登录哪个账号时写出来：gh 方式且 gh 正登录着它，或者用这个账号保存的 Token（没有粘贴新的）
    const s = state.sel;
    const known = !!s && (state.mode === 'gh' ? isGhLogin(s.login) : !!s.hasToken && !$('#token').value.trim());
    $('#btn-login .label').textContent = known ? `以 ${s.login} 登录` : '登录';
  }

  // ---------- 账号列表 ----------
  function itemHtml(a, opts) {
    const when = a.lastLoginAt ? `上次登录 ${esc(MochiGit.relTime(a.lastLoginAt))}` : opts.sub || '';
    const active = state.sel && lower(state.sel.login) === lower(a.login) ? ' active' : '';
    return `<div class="acct-item${active}" role="option" data-login="${esc(a.login)}" data-kind="${opts.kind}" tabindex="0">
      ${MochiGit.avatar(a.avatar_url || ghAvatar(a.login), a.login, 'sm')}
      <div class="ai-mid">
        <div class="ai-name">${esc(a.login)}${a.name ? ` <span class="ai-real">${esc(a.name)}</span>` : ''}</div>
        <div class="ai-sub">${sourceTag(a, false)}<span>${when}</span></div>
      </div>
      ${opts.kind === 'saved' ? `<button class="ai-del" data-del="${esc(a.login)}" title="从这台电脑上删除这个记住的账号">${ic.trash}</button>` : ''}
    </div>`;
  }

  function renderMenu() {
    const menu = $('#acct-menu');
    let html = state.accounts.map((a) => itemHtml(a, { kind: 'saved' })).join('');
    const g = ghCandidate();
    if (g) html += `<div class="acct-label">本机 GitHub CLI 检测到</div>` + itemHtml(g, { kind: 'gh', sub: 'gh 当前登录的账号' });
    if (!html) html = '<div class="acct-empty">还没有记住的账号</div>';
    html += `<div class="acct-item other" data-kind="new" role="option" tabindex="0"><span class="avatar sm plus">${ic.plus}</span><div class="ai-mid"><div class="ai-name">使用其他账号</div></div></div>`;
    menu.innerHTML = html;
    // 窗口很小：列表从账号卡片下面开始，最多伸到窗口底部，再多就滚动
    const top = $('#acct').getBoundingClientRect().bottom + 4;
    menu.style.maxHeight = Math.max(120, window.innerHeight - top - 10) + 'px';
  }

  function openMenu() {
    if (state.busy) return;
    closePop();
    renderMenu();
    $('#acct-menu').classList.remove('hidden');
    $('#acct-btn').setAttribute('aria-expanded', 'true');
    $('#acct').classList.add('open');
    $('#backdrop').classList.remove('hidden');
  }
  function closeMenu() {
    $('#acct-menu').classList.add('hidden');
    $('#acct-btn').setAttribute('aria-expanded', 'false');
    $('#acct').classList.remove('open');
    if ($('#settings-pop').classList.contains('hidden')) $('#backdrop').classList.add('hidden');
  }

  async function removeSaved(login) {
    closeMenu();
    const ok = await MochiGit.confirmDialog({
      title: '删除记住的账号',
      message: `从这台电脑上删除「${login}」？\n保存的 Token、上次的星标列表也会一起删除（GitHub 上的 Token 和星标不受影响）。这个账号的笔记和 AI 记录留在本机，下次用它登录还在。`,
      okText: '删除',
      danger: true,
    });
    if (!ok) return;
    try {
      const r = await api('removeAccount', login);
      state.accounts = r.accounts || [];
      if (state.sel && lower(state.sel.login) === lower(login)) select(defaultSelection(null));
      else render();
      MochiGit.toast('已删除 ' + login);
    } catch (err) {
      showError(MochiGit.errorText(err));
    }
  }

  // ---------- 设置弹层 ----------
  function togglePop() {
    const pop = $('#settings-pop');
    if (!pop.classList.contains('hidden')) return closePop();
    closeMenu();
    pop.classList.remove('hidden');
    $('#backdrop').classList.remove('hidden');
  }
  function closePop() {
    $('#settings-pop').classList.add('hidden');
    if ($('#acct-menu').classList.contains('hidden')) $('#backdrop').classList.add('hidden');
  }

  // ---------- 错误：写在输入框下面 ----------
  // field：是不是这个输入框本身的问题（Token 无效 / 格式不对）——是的话输入框描红
  const FIELD_CODES = new Set(['auth', 'input']);
  const { TEMPORARY } = MochiGit; // 现在连不上，不是账号有问题（network.js）
  // switchTo：换一种连接方式也许就行 { mode, proxy }。login：这次用的是哪个记住的账号
  function showError(message, code, { switchTo = null, login = '' } = {}) {
    state.error = {
      message: String(message || '出错了'),
      field: FIELD_CODES.has(code),
      warn: TEMPORARY.has(code) || code === 'notice',
      net: code === 'network',
      switchTo,
      offline: TEMPORARY.has(code) ? login : '',
    };
    renderFieldText();
  }
  // 启动时自动登录没成功的原因
  const showNotice = (n) => showError(n.message || '自动登录失败，请重新登录。', TEMPORARY.has(n.code) ? n.code : 'notice', n);
  function clearError() {
    if (!state.error) return;
    state.error = null;
    renderFieldText();
  }

  // ---------- 登录 ----------
  function setBusy(on, label) {
    state.busy = on;
    const btn = $('#btn-login');
    btn.disabled = on;
    btn.classList.toggle('is-loading', on);
    if (label || on) btn.querySelector('.label').textContent = label || '正在登录…';
    else renderSubmitLabel();
    document.querySelectorAll('#token, #eye, #cb-auto, #cb-remember, #methods button, #acct-btn').forEach((el) => (el.disabled = on));
  }

  async function doLogin() {
    if (state.busy) return;
    clearError();
    const opts = { remember: $('#cb-remember').checked, autoLogin: $('#cb-auto').checked };
    let call;
    if (state.mode === 'gh') {
      // 上次检测时没装 / 版本太旧：先重新检测一次（可能刚装好 / 刚升级），还不行就不去调 gh 了
      if (state.gh && (!state.gh.installed || state.gh.problem === 'old')) {
        setBusy(true, '正在检测本机 gh…');
        await detectGh();
        setBusy(false);
        if (!state.gh.installed) return showError('没有找到 gh 命令：先安装 GitHub CLI，或者改用 Token。', 'input');
        if (state.gh.problem === 'old') return showError('gh 版本太旧，没有 gh auth token 命令：请升级 GitHub CLI，或者改用 Token。', 'input');
      }
      const s = state.sel;
      call = s && s.remembered && s.source === 'gh' ? ['loginSaved', s.login, opts] : ['loginWithGh', opts];
    } else {
      const t = $('#token').value.trim();
      if (t) call = ['loginWithToken', t, opts];
      else if (state.sel && state.sel.hasToken) call = ['loginSaved', state.sel.login, opts];
      else {
        $('#token').focus();
        return showError('请先粘贴 Token。', 'input');
      }
    }
    setBusy(true);
    try {
      const r = await api(...call);
      // 主进程马上会关掉这个窗口、打开主面板
      setBusy(true, `欢迎，${r.user.login}`);
      $('#token').value = '';
    } catch (err) {
      setBusy(false);
      showError(err.message || String(err), err.code, { switchTo: err.switchTo, login: call[0] === 'loginSaved' ? call[1] : '' });
      if (state.mode === 'token' && FIELD_CODES.has(err.code)) $('#token').focus();
    }
  }

  async function openOffline(login) {
    if (state.busy) return;
    setBusy(true, '正在打开…');
    try {
      await api('openOffline', login); // 主进程马上会关掉这个窗口、打开主面板
    } catch (err) {
      setBusy(false);
      showError(err.message || String(err), err.code);
    }
  }

  // 启动时主进程还在自动登录（验证得慢才会先打开登录窗口）
  function showAutoLogin(login) {
    state.auto = { login };
    const acc = remembered(login);
    if (acc) select(asSel(acc));
    setBusy(true, `正在自动登录 ${login}…`);
    $('#signup-line').classList.add('hidden');
    $('#cancel-auto').classList.remove('hidden');
  }
  function endAutoLogin() {
    state.auto = null;
    $('#cancel-auto').classList.add('hidden');
    $('#signup-line').classList.remove('hidden');
    setBusy(false);
  }

  function setMode(mode) {
    if (state.busy || mode === state.mode) return;
    state.mode = mode;
    clearError();
    // 用 gh 登录时，账号就是 gh 当前登录的那个
    if (mode === 'gh' && state.gh && state.gh.login && !(state.sel && isGhLogin(state.sel.login))) {
      const r = remembered(state.gh.login);
      return select(r ? asSel(r) : ghCandidate(), { keepMode: true });
    }
    render();
    if (mode === 'token') $('#token').focus();
  }

  // ---------- 本机 gh 检测 ----------
  // 主进程跑 gh auth status（有超时上限，最多十来秒）。同一时间只跑一次；
  // 窗口重新获得焦点时（用户可能刚去终端装好 gh / 登录 / 切换账号）再测一次。
  let ghDetecting = null;
  let ghDetectedAt = 0;
  function detectGh() {
    if (ghDetecting) return ghDetecting;
    ghDetecting = (async () => {
      try {
        state.gh = await api('detectGhAccount');
      } catch {
        state.gh = { installed: false, login: null };
      }
      ghDetectedAt = Date.now();
      ghDetecting = null;
    })();
    return ghDetecting;
  }

  // 刷新 gh 状态，不清掉输入框下面已有的错误
  function renderGh() {
    renderAcctCard();
    renderMode();
    renderFieldText();
    renderSubmitLabel();
  }

  async function redetectGh(manual) {
    if (state.busy || (!manual && Date.now() - ghDetectedAt < 3000)) return;
    if (manual) {
      state.gh = null; // 显示「正在检测」
      clearError();
      renderGh();
    }
    await detectGh();
    if (state.busy) return;
    // 选着的是上次检测到、还没记住的 gh 账号，gh 现在已经不是它了：换成新的 gh 账号（或新账号）
    const s = state.sel;
    if (s && !s.remembered && s.source === 'gh' && !isGhLogin(s.login)) {
      const g = state.gh.login ? remembered(state.gh.login) : null;
      return select(g ? asSel(g) : ghCandidate(), { keepMode: true });
    }
    // gh 方式下还没选账号：选上 gh 当前登录的账号
    if (state.mode === 'gh' && !state.sel && state.gh.login) {
      const r = remembered(state.gh.login);
      return select(r ? asSel(r) : ghCandidate(), { keepMode: true });
    }
    renderGh();
  }

  // ---------- 初始化 ----------
  async function init() {
    $('#btn-settings').innerHTML = ic.gear;
    $('#btn-min').innerHTML = ic.minus;
    $('#btn-close').innerHTML = ic.close;
    $('#acct-chev').innerHTML = ic.chevron;
    $('#m-ic-gh').innerHTML = ic.terminal;
    $('#m-ic-token').innerHTML = ic.key;
    $('#token-ic').innerHTML = ic.key;
    $('#eye').innerHTML = ic.eye;
    $('#fe-ic').innerHTML = ic.alertCircle;

    $('#btn-close').addEventListener('click', () => api('closeLoginWindow').catch(() => window.close()));
    $('#btn-min').addEventListener('click', () => api('minimizeLoginWindow').catch(() => {}));
    $('#btn-settings').addEventListener('click', togglePop);
    $('#backdrop').addEventListener('mousedown', () => {
      closeMenu();
      closePop();
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !document.querySelector('.modal-mask')) {
        closeMenu();
        closePop();
      }
    });
    window.addEventListener('blur', () => {
      closeMenu();
      closePop();
    });

    $('#acct-btn').addEventListener('click', () => ($('#acct-menu').classList.contains('hidden') ? openMenu() : closeMenu()));
    $('#acct-menu').addEventListener('click', (e) => {
      const del = e.target.closest('[data-del]');
      if (del) {
        e.stopPropagation();
        return removeSaved(del.dataset.del);
      }
      const it = e.target.closest('.acct-item');
      if (!it) return;
      closeMenu();
      if (it.dataset.kind === 'new') return select(null);
      if (it.dataset.kind === 'gh') return select(ghCandidate());
      select(asSel(remembered(it.dataset.login)));
    });
    $('#acct-menu').addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && e.target.classList.contains('acct-item')) e.target.click();
    });

    // 登录方式卡片：点击切换；方向键在两张卡片之间移动（单选组）
    $('#methods').addEventListener('click', (e) => {
      const b = e.target.closest('[data-mode]');
      if (b) setMode(b.dataset.mode);
    });
    $('#methods').addEventListener('keydown', (e) => {
      if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return;
      e.preventDefault();
      setMode(state.mode === 'gh' ? 'token' : 'gh');
      const on = $('#methods .method.on');
      if (on && state.mode === 'gh') on.focus();
    });

    $('#eye').addEventListener('click', () => {
      state.showToken = !state.showToken;
      $('#token').type = state.showToken ? 'text' : 'password';
      $('#eye').innerHTML = state.showToken ? ic.eyeOff : ic.eye;
      $('#eye').title = state.showToken ? '隐藏 Token' : '显示 Token';
    });
    $('#token').addEventListener('input', () => {
      clearError();
      renderSubmitLabel();
    });
    $('#token').addEventListener('keydown', (e) => e.key === 'Enter' && doLogin());
    $('#btn-login').addEventListener('click', doLogin);

    $('#cb-auto').addEventListener('change', (e) => e.target.checked && ($('#cb-remember').checked = true));
    $('#cb-remember').addEventListener('change', (e) => !e.target.checked && ($('#cb-auto').checked = false));

    $('#field-help').addEventListener('click', (e) => {
      const a = e.target.closest('[data-help]');
      if (!a) return;
      e.preventDefault();
      const kind = a.dataset.help;
      if (kind === 'redetect') return redetectGh(true);
      if (kind === 'use-token') return setMode('token');
      if (kind === 'use-gh' && state.gh && state.gh.login) {
        const r = remembered(state.gh.login);
        return select(r ? asSel(r) : ghCandidate(), { keepMode: true });
      }
      MochiGit.openExternal(kind === 'gh' ? GH_URL : TOKEN_URL);
    });
    $('#field-error').addEventListener('click', async (e) => {
      const a = e.target.closest('[data-err]');
      if (!a) return;
      e.preventDefault();
      if (a.dataset.err === 'net-settings') {
        if ($('#settings-pop').classList.contains('hidden')) togglePop();
        return $('#net-section').scrollIntoView({ block: 'nearest' });
      }
      if (a.dataset.err === 'offline') return openOffline(state.error.offline);
      try {
        await MochiGit.switchNetwork(state.error.switchTo.mode);
      } catch (err) {
        return showError(MochiGit.errorText(err));
      }
      doLogin();
    });
    $('#signup').addEventListener('click', (e) => {
      e.preventDefault();
      api('openSignup').catch((err) => MochiGit.toast(MochiGit.errorText(err), true));
    });
    $('#cancel-auto').addEventListener('click', async (e) => {
      e.preventDefault();
      await api('cancelAutoLogin').catch(() => {});
      endAutoLogin();
    });

    // 外观：主题卡片（萌猫 / 看板娘 / 经典简约）+ 深浅色 + 减少动画；登录前就能换，按全局保存
    $('#appearance-box').appendChild(MochiGit.themePicker({ compact: true }));
    // 萌猫主题：品牌区下边探出头、看着右边表单的焦糖丁（偶尔眨眼、瞟一眼）
    $('#side-cat').innerHTML = MochiGit.mascotSlot('peek', { idle: 'blink look' });
    if (MochiGit.isMobile) $('#net-section').remove();
    else $('#net-section').appendChild(MochiGit.networkBox({ compact: true, onChange: clearError })); // 换了连接方式，刚才的「连不上」就过时了

    let failed = null; // 自动登录失败的消息比下面 listAccounts 的回复先到：以它为准，不再显示「正在自动登录」
    window.mochigit.onLoginStatus((m) => {
      if (m && m.type === 'auto-failed') {
        failed = m;
        endAutoLogin();
        showNotice(m);
      }
    });

    MochiGit.markMockMode();
    render();

    // 记住的账号（快）和本机 gh（要跑一次 gh 命令，慢一点）分开加载
    let current = null;
    try {
      const r = await api('listAccounts');
      state.accounts = r.accounts || [];
      current = r.current;
      select(defaultSelection(current));
      if (r.autoLogin && !failed) showAutoLogin(r.autoLogin.login);
      if (r.notice || failed) showNotice(r.notice || failed); // select() 会清掉已经显示的原因
    } catch (err) {
      showError(MochiGit.errorText(err));
    }
    await detectGh();
    // 没有记住任何账号时，默认选上本机 gh 的账号
    if (!state.sel && !state.auto && !state.busy && !$('#token').value && ghCandidate()) select(ghCandidate());
    else renderGh(); // 不清掉启动时带过来的错误，只刷新 gh 状态
    window.addEventListener('focus', () => redetectGh(false));
  }

  init();
})();
