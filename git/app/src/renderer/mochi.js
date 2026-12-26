// MochiGit · Author: LiuZeen
// 「Mochi 账号」窗口：自愿登录（不登录也能用全部功能），Mochi 系列通用，和 GitHub 账号分开。
// 页面只拿到邮箱和注册日期；凭证在主进程（手机版在页面内后台）里加密保存，页面碰不到；密码不保存。
(function () {
  'use strict';
  const MochiGit = window.MochiGit;
  const { api, icons } = MochiGit;
  const $ = (s) => document.querySelector(s);

  // 同一张表单的三种状态。call：提交时调哪个接口；purpose：发验证码的用途（登录不用验证码）
  const MODES = {
    login: {
      title: '登录 Mochi 账号',
      lead: '一个账号，Mochi 系列通用。不登录也能用全部功能。',
      submit: '登录',
      call: 'mochiLogin',
      passLabel: '密码',
      autocomplete: 'current-password',
    },
    register: {
      title: '注册 Mochi 账号',
      lead: '一个账号，Mochi 系列通用。不登录也能用全部功能。',
      submit: '注册并登录',
      call: 'mochiRegister',
      purpose: 'register',
      passLabel: '密码',
      autocomplete: 'new-password',
    },
    reset: {
      title: '重设 Mochi 账号密码',
      lead: '用邮箱收到的验证码设一个新密码。重设以后，这个账号在其他设备上的登录会失效。',
      submit: '重设密码并登录',
      call: 'mochiReset',
      purpose: 'reset',
      passLabel: '新密码',
      autocomplete: 'new-password',
    },
  };
  const MIN_PASSWORD = 8;
  const EMAIL_RE = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@.]{1,63}$/;

  const svg = (d) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
  const ic = {
    minus: svg('<path d="M5 12h14"/>'),
    close: icons.close,
    mail: svg('<rect width="20" height="16" x="2" y="4" rx="2"/><path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7"/>'),
    key: svg('<rect width="18" height="11" x="3" y="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>'),
    eye: svg('<path d="M2.06 12.35a1 1 0 0 1 0-.7 10.75 10.75 0 0 1 19.88 0 1 1 0 0 1 0 .7 10.75 10.75 0 0 1-19.88 0"/><circle cx="12" cy="12" r="3"/>'),
    eyeOff: svg('<path d="M10.73 5.08A10.43 10.43 0 0 1 12 5c4.4 0 8.2 2.7 9.94 6.65a1 1 0 0 1 0 .7 10.8 10.8 0 0 1-1.44 2.49"/><path d="M14.08 14.16a3 3 0 0 1-4.24-4.24"/><path d="M17.48 17.5A10.75 10.75 0 0 1 2.06 12.35a1 1 0 0 1 0-.7 10.7 10.7 0 0 1 4.44-5.15"/><path d="m2 2 20 20"/>'),
    code: svg('<path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"/><path d="m9 12 2 2 4-4"/>'),
    alert: svg('<circle cx="12" cy="12" r="10"/><path d="M12 8v4.5M12 16h.01"/>'),
    ok: svg('<circle cx="12" cy="12" r="10"/><path d="m8.5 12.5 2.5 2.5 4.5-5"/>'),
  };

  let mode = 'login';
  let busy = false;
  let showPw = false;
  // 倒计时：「用途|邮箱」→ 到什么时候才能再发。跟着邮箱走：填错邮箱改过来以后，不用等上一个的倒计时
  const cooldown = new Map();

  // ---------- 显示 ----------
  function fmtDate(iso) {
    const d = new Date(iso);
    if (!iso || isNaN(d)) return '';
    return `${d.getFullYear()} 年 ${d.getMonth() + 1} 月 ${d.getDate()} 日`;
  }

  function setMessage(boxSel, textSel, msg) {
    const box = $(boxSel);
    $(textSel).textContent = msg || '';
    box.hidden = !msg;
  }
  // field：出错的是哪一栏（email / code / pass）；服务器给的原因按里面提到的词来认
  const fieldOf = (msg) => (/验证码/.test(msg) ? 'code' : /邮箱或密码/.test(msg) ? 'both' : /邮箱/.test(msg) ? 'email' : /密码/.test(msg) ? 'pass' : '');
  const showError = (msg, field) => {
    const f = !msg ? '' : field === undefined ? fieldOf(msg) : field;
    setMessage('#m-error', '#m-error-text', msg);
    $('#email-box').classList.toggle('invalid', f === 'email' || f === 'both');
    $('#code-box').classList.toggle('invalid', f === 'code');
    $('#pass-box').classList.toggle('invalid', f === 'pass' || f === 'both');
    return f;
  };
  const showNote = (msg) => setMessage('#m-note', '#m-note-text', msg);

  function render(st, extra) {
    const inside = !!(st && st.loggedIn);
    $('#m-out').classList.toggle('hidden', inside);
    $('#m-in').classList.toggle('hidden', !inside);
    document.title = inside ? 'Mochi 账号' : MODES[mode].title;
    if (inside) {
      $('#m-who').textContent = st.email;
      const since = fmtDate(st.createdAt);
      $('#m-since').textContent = since ? `${since}注册` : '';
      const why = st.code === 'network' ? '暂时连不上 Mochi 账号服务器。' : st.message || '';
      showNote(st.offline ? `${why}先显示这台设备上记着的账号。` : '');
    } else if (extra && extra.expired) {
      setMode('login');
      showError('Mochi 账号的登录已失效，请重新登录。');
    }
  }

  function setBusy(btn, on) {
    busy = on;
    btn.classList.toggle('is-loading', on);
    document.querySelectorAll('#m-form input, #m-form button, #m-logout').forEach((el) => (el.disabled = on));
    if (!on) renderSend(); // 倒计时还没完的话，「发送验证码」要接着禁用
  }

  // ---------- 三种状态来回切：邮箱留着，验证码和密码清掉 ----------
  function setMode(next, focus) {
    mode = next;
    const m = MODES[mode];
    document.querySelectorAll('#m-out [data-in]').forEach((el) => el.classList.toggle('hidden', !el.dataset.in.split(' ').includes(mode)));
    $('#m-title').textContent = m.title;
    $('#m-lead').textContent = m.lead;
    $('#m-submit-text').textContent = m.submit;
    $('#m-pass-label').textContent = m.passLabel;
    $('#m-pass').autocomplete = m.autocomplete;
    $('#m-pass').placeholder = m.purpose ? `至少 ${MIN_PASSWORD} 位` : '';
    $('#m-code').value = '';
    $('#m-pass').value = '';
    showSent('');
    showError('');
    renderSend();
    document.title = m.title;
    if (focus) (emailValue() ? $(m.purpose ? '#m-send' : '#m-pass') : $('#m-email')).focus();
  }

  // ---------- 发送验证码 ----------
  const emailValue = () => $('#m-email').value.trim();
  const coolKey = () => `${MODES[mode].purpose}|${emailValue().toLowerCase()}`;
  const secondsLeft = () => Math.max(0, Math.ceil(((cooldown.get(coolKey()) || 0) - Date.now()) / 1000));
  const sentBefore = new Set(); // 给哪些「用途|邮箱」发过：按钮改叫「重新发送」

  function renderSend() {
    if (!MODES[mode].purpose) return;
    const left = secondsLeft();
    // 一般是 60 秒；当天次数用完时服务器会让等到明天，就按小时、分钟说
    const wait = left > 5400 ? `${Math.ceil(left / 3600)} 小时后重发` : left > 120 ? `${Math.ceil(left / 60)} 分钟后重发` : `${left} 秒后重发`;
    $('#m-send-text').textContent = left ? wait : sentBefore.has(coolKey()) ? '重新发送' : '发送验证码';
    if (!busy) $('#m-send').disabled = left > 0;
  }
  setInterval(renderSend, 500); // 按时间点算剩几秒，窗口在后台被放慢也不会走偏

  function showSent(email, expiresIn) {
    const el = $('#m-sent');
    el.hidden = !email;
    el.textContent = '';
    if (!email) return;
    const b = document.createElement('b');
    b.textContent = email;
    el.append('验证码已发到 ', b, `，${Math.max(1, Math.round(expiresIn / 60))} 分钟内有效。没收到请看看垃圾邮件。`);
  }

  const checkEmail = (email) => (!email ? '请填写邮箱。' : email.length > 254 || !EMAIL_RE.test(email) ? '邮箱格式不对，检查一下。' : '');

  async function send() {
    if (busy || secondsLeft()) return;
    const email = emailValue();
    const wrong = checkEmail(email);
    if (wrong) {
      showError(wrong);
      return $('#m-email').focus();
    }
    const key = coolKey();
    let focusNext = '#m-code';
    showError('');
    setBusy($('#m-send'), true);
    try {
      const r = await api('mochiSendCode', email, MODES[mode].purpose);
      sentBefore.add(key);
      cooldown.set(key, Date.now() + r.resendAfter * 1000);
      showSent(email, r.expiresIn);
    } catch (err) {
      if (err && err.resetAt) cooldown.set(key, err.resetAt); // 发得太频繁：按服务器说的时间倒计时
      // 「验证码发得太频繁」说的不是填错了，不标红；邮箱不能用（注册过了、格式不对）才标邮箱那一栏
      const msg = (err && err.message) || String(err);
      if (showError(msg, err && err.code !== 'rate' && /邮箱/.test(msg) ? 'email' : '') === 'email') focusNext = '#m-email';
    } finally {
      setBusy($('#m-send'), false);
      $(focusNext).focus();
    }
  }

  // 验证码框：只留数字，全角的换成半角；粘贴「123 456」「验证码：123456」都行。输入法正在拼的时候不动它
  function cleanCode(e) {
    if (e && e.isComposing) return;
    const el = $('#m-code');
    const v = el.value.normalize('NFKC').replace(/\D/g, '').slice(0, 6);
    if (v !== el.value) el.value = v;
  }

  // ---------- 登录 / 注册 / 重设密码 ----------
  async function submit() {
    if (busy) return;
    const m = MODES[mode];
    const email = emailValue();
    const code = $('#m-code').value;
    const pw = $('#m-pass').value;
    // 明显没填、填错的在本机就提示，不发请求（其余以服务器说的为准）
    let wrong = checkEmail(email);
    let at = '#m-email';
    if (!wrong && m.purpose) {
      wrong = !code ? '请填写验证码。' : !/^\d{6}$/.test(code) ? '验证码是 6 位数字。' : '';
      at = '#m-code';
    }
    if (!wrong) {
      wrong = !pw ? '请填写密码。' : m.purpose && pw.length < MIN_PASSWORD ? `密码至少 ${MIN_PASSWORD} 位。` : '';
      at = '#m-pass';
    }
    if (wrong) {
      showError(wrong);
      return $(at).focus();
    }
    showError('');
    const btn = $('#m-submit');
    let focusNext = '#m-pass';
    setBusy(btn, true);
    try {
      const st = await (m.purpose ? api(m.call, email, code, pw) : api(m.call, email, pw));
      setMode('login'); // 密码、验证码不留在页面里；以后退出了，看到的是登录
      render(st);
      focusNext = '#m-done';
    } catch (err) {
      // 服务器给的原因原样显示；邮箱、验证码都留着，方便改了再试
      const f = showError((err && err.message) || String(err));
      if (f === 'code') focusNext = '#m-code';
      else if (f === 'email') focusNext = '#m-email';
    } finally {
      setBusy(btn, false);
      $(focusNext).focus(); // 忙的时候输入框是禁用的，恢复以后才能把光标放回去
    }
  }

  async function logout() {
    if (busy) return;
    const btn = $('#m-logout');
    setBusy(btn, true);
    try {
      const st = await api('mochiLogout');
      $('#m-email').value = ''; // 退出后不把邮箱留在页面上
      setMode('login');
      render(st);
    } catch (err) {
      showNote((err && err.message) || String(err));
    } finally {
      setBusy(btn, false);
      if (!$('#m-out').classList.contains('hidden')) $('#m-email').focus();
    }
  }

  const closeWindow = () => api('closeMochiWindow').catch(() => window.close());

  // Esc、手机的返回键：在注册 / 重设密码里先退回登录；返回 false 表示已经在最外面了
  window.mochiPageBack = function () {
    if (busy) return true;
    if ($('#m-out').classList.contains('hidden') || mode === 'login') return false;
    setMode('login', true);
    return true;
  };

  // ---------- 初始化 ----------
  function init() {
    $('#btn-min').innerHTML = ic.minus;
    $('#btn-close').innerHTML = ic.close;
    $('#ic-mail').innerHTML = ic.mail;
    $('#ic-key').innerHTML = ic.key;
    $('#ic-code').innerHTML = ic.code;
    $('#m-eye').innerHTML = ic.eye;
    $('#m-error-ic').innerHTML = ic.alert;
    $('#m-note-ic').innerHTML = ic.alert;
    $('#ic-ok').innerHTML = ic.ok;
    $('#btn-min').addEventListener('click', () => api('minimizeMochiWindow').catch(() => {}));
    $('#btn-close').addEventListener('click', closeWindow);
    $('#m-skip').addEventListener('click', closeWindow);
    $('#m-done').addEventListener('click', closeWindow);
    $('#m-form').addEventListener('submit', (e) => {
      e.preventDefault();
      submit(); // 回车 = 当前状态的主按钮
    });
    $('#m-register').addEventListener('click', () => setMode('register', true));
    $('#m-forgot').addEventListener('click', () => setMode('reset', true));
    $('#m-to-login').addEventListener('click', () => setMode('login', true));
    $('#m-send').addEventListener('click', send);
    $('#m-code').addEventListener('input', cleanCode);
    $('#m-code').addEventListener('compositionend', () => cleanCode());
    $('#m-email').addEventListener('input', renderSend); // 换了邮箱，倒计时跟着换
    $('#m-logout').addEventListener('click', logout);
    $('#m-eye').addEventListener('click', () => {
      showPw = !showPw;
      $('#m-pass').type = showPw ? 'text' : 'password';
      $('#m-eye').innerHTML = showPw ? ic.eyeOff : ic.eye;
      $('#m-eye').title = showPw ? '隐藏密码' : '显示密码';
      $('#m-eye').setAttribute('aria-label', $('#m-eye').title);
      $('#m-pass').focus();
    });
    ['#m-email', '#m-code', '#m-pass'].forEach((s) => $(s).addEventListener('input', () => $('#m-error').hidden || showError('')));
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !window.mochiPageBack()) closeWindow();
    });
    if (window.mochigit && window.mochigit.onMochiAccount) window.mochigit.onMochiAccount((st) => !busy && render(st));

    MochiGit.markMockMode && MochiGit.markMockMode();
    setMode('login');
    // 先按本机记着的显示（不联网），登录了再问一次服务器凭证还有效吗
    api('mochiStatus')
      .then((st) => {
        render(st);
        if (!st.loggedIn) return $('#m-email').focus();
        return api('mochiRefresh').then((r) => render(r, r));
      })
      .catch((err) => showError((err && err.message) || String(err)));
  }

  init();
})();
