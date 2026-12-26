// MochiGit · Author: LiuZeen
// 设置页的「系统通知」「开机启动」：默认都关。打开系统通知时主进程马上弹一条试试，弹不出来就说清楚去哪里允许。
// 只有电脑版有；系统做不到的（can 是 false，比如商店版的开机启动）不显示。
(function () {
  'use strict';
  const MochiGit = window.MochiGit;
  const { api } = MochiGit;

  const SWITCH = {
    notify: { api: 'setSysNotify', on: '打开了，刚刚弹了一条试试。没看到的话，检查系统的通知设置和勿扰模式', off: '已关掉系统通知' },
    login: { api: 'setLoginItem', on: '打开了，下次开机自动启动', off: '已关掉开机启动' },
  };

  function html(s) {
    const box = (key, label) => `<label class="inline"><input type="checkbox" data-bg="${key}" ${s[key].on ? 'checked' : ''}> ${label}</label>`;
    let out = '';
    if (s.notify.can) {
      out += `<div class="divider"></div><h4>系统通知</h4>
        ${box('notify', 'GitHub 来了新通知时，弹一条系统通知')}
        <div class="help">${MochiGit.isMac ? '主面板开着（最小化也算）' : 'MochiGit 开着（收在托盘里也算）'}的时候，每 3 分钟看一次。正在用 MochiGit 时不弹，开了免打扰的仓库也不弹。通知上会显示仓库名和标题，点一下就翻到通知页。用 fine-grained token 登录的看不了 GitHub 通知，也就不会弹。</div>`;
    }
    if (s.login.can) {
      const where = MochiGit.isMac ? '「系统设置 → 通用 → 登录项」' : '任务管理器的「启动」';
      out += `<div class="divider"></div><h4>开机启动</h4>
        ${box('login', '开机登录后，自动打开 MochiGit')}
        <div class="help">${s.login.approve ? `<b>还差一步：到${where}里允许 MochiGit。</b>` : ''}打开后不弹窗口，${MochiGit.isMac ? '点程序坞里的图标' : '收在托盘里，点一下图标'}就出来；没开自动登录或者登录失效了，才会打开登录窗口。在${where}里关掉的，这里也会变成关的。</div>`;
    }
    return out;
  }

  // el：放在设置页里的空位置
  MochiGit.mountBackground = async function (el) {
    let s;
    const render = (next) => {
      s = next;
      const at = el.contains(document.activeElement) ? document.activeElement.dataset.bg : '';
      el.innerHTML = html(s);
      if (at) el.querySelector(`[data-bg="${at}"]`).focus(); // 用键盘切换的，焦点还在开关上
    };
    el.addEventListener('change', async (e) => {
      const key = e.target.dataset.bg;
      if (!key) return;
      const on = e.target.checked;
      try {
        const next = await api(SWITCH[key].api, on);
        if (el.isConnected) render(next);
        MochiGit.toast(next[key].approve ? '还差一步：要在系统设置里允许 MochiGit' : on ? SWITCH[key].on : SWITCH[key].off);
      } catch (err) {
        if (el.isConnected) render(s); // 没改成：开关退回原来的样子
        MochiGit.toast(MochiGit.errorText(err), true);
      }
    });
    try {
      render(await api('getBackground'));
    } catch {
      /* 读不出来就不显示这一节 */
    }
  };
})();
