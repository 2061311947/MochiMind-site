// MochiGit · Author: LiuZeen
// 仓库窗口下边的下载条：在下什么、下了多少、下好了在哪。只有电脑版（手机上点文件还是交给浏览器下）。
(function () {
  'use strict';
  const MochiGit = window.MochiGit;
  const { esc, icons, api } = MochiGit;

  MochiGit.canDownload = !MochiGit.isMobile && typeof window.mochigit.startDownload === 'function';

  MochiGit.mountDownloads = function (host) {
    if (!MochiGit.canDownload) return;
    const box = document.createElement('div');
    box.className = 'dls hidden';
    box.setAttribute('role', 'status');
    host.append(box);
    const items = new Map();

    function row(d) {
      const pct = d.size ? Math.min(100, Math.round((d.got / d.size) * 100)) : 0;
      const left = d.state === 'run' && d.speed && d.size > d.got ? Math.ceil((d.size - d.got) / d.speed) : 0;
      const how =
        d.state === 'run'
          ? `${MochiGit.fmtSize(d.got)}${d.size ? ` / ${MochiGit.fmtSize(d.size)}` : ''} · ${MochiGit.fmtSize(d.speed)}/秒${left ? ` · 还要 ${left < 60 ? `${left} 秒` : `${Math.ceil(left / 60)} 分钟`}` : ''}`
          : d.state === 'done'
            ? `下好了，在「下载」文件夹里${d.checked === 'ok' ? ' · 和 GitHub 登记的一致' : ''}`
            : d.state === 'stopped' ? '已停止' : d.error;
      return `<div class="dl-ic">${d.state === 'done' ? icons.check : icons.download}</div><div class="dl-mid"><div class="dl-name" title="${esc(d.name)}">${esc(d.name)}</div><div class="dl-how">${esc(how)}</div>${d.state === 'run' ? `<div class="dl-bar ${d.size ? '' : 'wait'}"><i style="width:${pct}%"></i></div>` : ''}</div>
        ${d.state === 'done' ? `<button class="btn small" data-dl="reveal">${MochiGit.isMac ? '在访达中显示' : '打开所在文件夹'}</button>` : ''}<button class="icon-btn" data-dl="${d.state === 'run' ? 'stop' : 'clear'}" title="${d.state === 'run' ? '停止下载' : '从这里去掉（文件不动）'}">${icons.close}</button>`;
    }
    function put(d) {
      items.set(d.id, d);
      let el = box.querySelector(`[data-id="${d.id}"]`);
      if (!el) {
        el = document.createElement('div');
        el.dataset.id = d.id;
        box.prepend(el);
      }
      el.className = 'dlr ' + d.state;
      // 进度一秒来好几次：正按着按钮的时候不重画，免得点不着
      if (!el.matches(':active') || d.state !== 'run') el.innerHTML = row(d);
      box.classList.remove('hidden');
    }
    window.mochigit.onDownload(put);
    api('listDownloads').then((l) => l.forEach(put), () => {});
    box.addEventListener('click', async (e) => {
      const b = e.target.closest('[data-dl]');
      if (!b) return;
      const el = b.closest('.dlr');
      const id = Number(el.dataset.id);
      try {
        if (b.dataset.dl === 'reveal') return void (await api('revealDownload', id));
        if (b.dataset.dl === 'stop') return void (await api('stopDownload', id));
        await api('clearDownload', id);
        el.remove();
        items.delete(id);
        box.classList.toggle('hidden', !items.size);
      } catch (err) {
        MochiGit.toast(MochiGit.errorText(err), true);
      }
    });
    MochiGit.startDownload = (a) => api('startDownload', a).then(put, (err) => MochiGit.toast(MochiGit.errorText(err), true));
  };

  // 发布里的文件：适合这台电脑的排第一，太多的先收着
  const SHOW = 6;
  // src：这个版本的源码 { name, url }，排在最后
  MochiGit.assetsHtml = function (assets, pick, src) {
    const code = src ? `<button class="asset src" data-src="${esc(src.url)}" data-name="${esc(src.name)}" title="下载这个版本的全部源码">${icons.fileCode}<span class="an">源码（zip）</span></button>` : '';
    if (!assets.length) return code && `<div class="assets">${code}</div>`;
    const list = assets.map((a, i) => ({ ...a, i }));
    if (pick > 0) list.unshift(...list.splice(pick, 1));
    const total = assets.reduce((n, a) => n + (a.downloads || 0), 0);
    const one = (a, k) => `<button class="asset ${a.i === pick ? 'best' : ''} ${k >= SHOW ? 'more hidden' : ''}" data-asset="${a.i}" title="${esc(a.name)}${MochiGit.canDownload ? '\n点一下下载到「下载」文件夹' : ''}">${icons.download}<span class="an">${esc(a.name)}</span>${a.i === pick ? `<span class="fit">适合这台${MochiGit.isMac ? ' Mac' : '电脑'}</span>` : ''}<span class="as">${MochiGit.fmtSize(a.size)}${a.downloads ? ` · ${MochiGit.fmtNum(a.downloads)} 次下载` : ''}</span></button>`;
    return `<div class="assets"><div class="assets-t">文件 ${assets.length} 个${total ? ` · 一共下载过 ${MochiGit.fmtNum(total)} 次` : ''}</div>${list.map(one).join('')}${list.length > SHOW ? `<button class="asset-all" data-asset-all>显示全部 ${list.length} 个</button>` : ''}${code}</div>`;
  };
})();
