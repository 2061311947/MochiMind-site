// MochiGit · Author: LiuZeen
// 「稍后看」的按钮和选时间的菜单。主面板、仓库窗口都用；列表在主面板的「通知」里（panel.js）。
(function () {
  'use strict';
  const MochiGit = window.MochiGit;
  const { api } = MochiGit;

  // 几个常用的时间。已经过了的不列
  function times(now = new Date()) {
    const at = (days, h) => {
      const d = new Date(now);
      d.setDate(d.getDate() + days);
      d.setHours(h, 0, 0, 0);
      return d;
    };
    const hm = (d) => `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`;
    const hour = new Date(now.getTime() + 3600e3);
    const tonight = at(0, 20);
    const monday = at(((8 - now.getDay()) % 7) || 7, 9);
    return [
      ['一小时后', hour, hm(hour)],
      tonight - now > 90 * 60e3 && ['今晚', tonight, '20:00'],
      ['明天早上', at(1, 9), '9:00'],
      monday - at(1, 9) > 0 && ['下周一', monday, '9:00'],
    ].filter(Boolean);
  }
  MochiGit.laterTimes = times;

  // item：{ full, tab, title }
  async function save(item, when) {
    try {
      await api('addLater', { ...item, remindAt: when ? when.toISOString() : '' });
      MochiGit.toast(when ? `${MochiGit.chatTime(when.toISOString())}提醒你${MochiGit.isMobile ? '（手机上要打开 MochiGit 才看得到）' : ''}` : '放进「稍后看」了，在主面板的通知里');
    } catch (err) {
      MochiGit.toast(MochiGit.errorText(err), true);
    }
  }
  // 弹出菜单：放进去，或者定个时间提醒
  MochiGit.laterMenu = function (x, y, item, anchor) {
    MochiGit.contextMenu(x, y, [{ label: '放进「稍后看」', action: () => save(item) }, 'sep', ...times().map(([name, d, t]) => ({ label: `${name}提醒我（${t}）`, action: () => save(item, d) }))], anchor);
  };
  MochiGit.saveLater = save;
})();
