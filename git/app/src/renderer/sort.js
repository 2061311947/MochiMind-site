// MochiGit · Author: LiuZeen
// 星标列表的排序。主面板「星标」标签每次渲染都会调用 MochiGit.sortRepos(repos, prefs)。
//
// 规则（照聊天软件的会话列表来）：
//   1. 置顶的在最前面，最近置顶的排第一（prefs.pinned 按置顶先后追加，所以倒着取）；
//   2. 其余按最近活跃排：最近一次推送和 star 的时间里取较晚的那个（刚 star 的排在上面，像刚加的联系人），两个都没有的沉到最后；
//   3. 开了「消息免打扰」的（muted）放在非置顶的最后面，它们之间同样按活跃时间排；
//   4. 时间一样时按 full_name 排，保证每次刷新顺序稳定。
// 未读数不影响位置：有新提交的仓库 pushed_at 本来就新，会自己浮上来（和聊天软件一样，靠时间而不是靠红点排）。
// 置顶的仓库就算开了免打扰也还在置顶区里（用户明确要它在最上面）。
// 返回新数组，不改动传进来的 repos。
(function () {
  'use strict';
  const MochiGit = (window.MochiGit = window.MochiGit || {});

  const time = (s) => {
    const t = s ? Date.parse(s) : NaN;
    return Number.isFinite(t) ? t : -Infinity;
  };
  const activity = (r) => Math.max(time(r.pushed_at), time(r.starred_at));

  function sortRepos(repos, prefs) {
    const pinned = (prefs && Array.isArray(prefs.pinned) ? prefs.pinned : []).map(String);
    // 置顶顺序：越晚置顶，下标越大，排名越靠前
    const pinRank = new Map(pinned.map((id, i) => [id, i]));
    const byActivity = (a, b) => activity(b) - activity(a) || String(a.full_name).localeCompare(String(b.full_name));
    return repos.slice().sort((a, b) => {
      const pa = pinRank.has(String(a.id)), pb = pinRank.has(String(b.id));
      if (pa !== pb) return pa ? -1 : 1;
      if (pa) return pinRank.get(String(b.id)) - pinRank.get(String(a.id));
      if (!!a.muted !== !!b.muted) return a.muted ? 1 : -1;
      return byActivity(a, b);
    });
  }

  MochiGit.sortRepos = sortRepos;
})();
