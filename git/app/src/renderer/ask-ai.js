// MochiGit · Author: LiuZeen
// 「问 AI」：把正在看的那条讨论、改动、文件、发布说明整理成一段文字，连问题一起交给右边的 AI 助手。
// 只有点了才发给用户自己配的 AI；记录里只留问题和标题，不留这段文字。
(function () {
  'use strict';
  const MochiGit = window.MochiGit;
  const MAX = 58000; // 后台最多给 AI 6 万字
  const STATE = { open: '未关闭', closed: '已关闭', merged: '已合并', draft: '草稿' };

  // 太长时留开头，再从最近的往前留：开头是问题本身，结论多半在最后
  function fit(head, parts, max = MAX) {
    let left = max - head.length;
    const keep = [];
    for (let i = parts.length - 1; i >= 0; i--) {
      if (parts[i].length + 2 > left) break;
      left -= parts[i].length + 2;
      keep.unshift(parts[i]);
    }
    const lost = parts.length - keep.length;
    return [head.slice(0, max), lost ? `（中间有 ${lost} 条太长，没放进来）` : '', ...keep].filter(Boolean).join('\n\n');
  }
  const patches = (files) =>
    files.map((f) => `--- ${f.path}${f.from ? `（原来是 ${f.from}）` : ''} +${f.additions} −${f.deletions}\n${f.patch || (f.why === 'none' ? '（二进制文件，或者只改了名字）' : '（改动太大，没带过来）')}`);
  // 改动按文件从小到大放：先放得下的多放几个，巨大的锁文件排在最后
  function fitPatches(head, files, max = MAX) {
    const list = patches(files).sort((a, b) => a.length - b.length);
    let left = max - head.length;
    const keep = [];
    for (const p of list) {
      if (p.length + 2 > left) break;
      left -= p.length + 2;
      keep.push(p);
    }
    const lost = list.length - keep.length;
    return [head.slice(0, max), ...keep, lost ? `（还有 ${lost} 个文件的改动太大，没放进来：${files.filter((f) => !keep.some((k) => k.startsWith(`--- ${f.path}`))).map((f) => f.path).slice(0, 40).join('、')}）` : ''].filter(Boolean).join('\n\n');
  }

  // d：getThread 的结果；files：PR 的改动（可以没有）
  function thread(d, files) {
    const word = d.kind === 'pr' ? 'PR' : 'Issue';
    const pr = d.pr;
    const head = [
      `${word} #${d.number}：${d.title}`,
      `状态：${STATE[d.state] || d.state}${d.reason ? `（${d.reason}）` : ''}；发起人：${d.user.login}；时间：${d.time}${d.labels.length ? `；标签：${d.labels.map((l) => l.name).join('、')}` : ''}`,
      pr ? `从 ${pr.head} 合到 ${pr.base}，${pr.commits} 个提交，${pr.files} 个文件，+${pr.additions} −${pr.deletions}${pr.conflict ? '，有冲突' : ''}${pr.checks && pr.checks.failedCount ? `，${pr.checks.failedCount} 项检查没过` : ''}` : '',
      '',
      d.body || '（没有写正文）',
    ].filter((x, i) => x || i === 3).join('\n');
    const rows = [...d.items, ...d.side].sort((a, b) => (a.time < b.time ? -1 : a.time > b.time ? 1 : 0)).map((m) =>
      m.type === 'event' ? `〔${m.user.login} ${m.text}，${m.time}〕` : `【${m.user.login}，${m.time}${m.type === 'review' ? `，评审：${m.text}` : ''}${m.type === 'code' ? `，在 ${m.path}${m.line ? ` 第 ${m.line} 行` : ''}` : ''}】\n${m.type === 'code' && m.hunk ? m.hunk + '\n\n' : ''}${m.body}`.trim()
    );
    const talk = fit(head, rows, files && files.length ? MAX * 0.4 : MAX) + (d.next ? `\n\n（评论一共 ${d.total} 条，这里只有前 ${d.items.length} 条）` : '');
    return { title: `${word} #${d.number} ${d.title}`.slice(0, 160), text: files && files.length ? fitPatches(`${talk}\n\n下面是改动：`, files) : talk };
  }
  const commit = (d) => ({ title: `提交 ${d.sha.slice(0, 7)} ${d.title}`.slice(0, 160), text: fitPatches(`提交 ${d.sha}\n作者：${d.user.login}；时间：${d.time}\n${d.title}${d.body ? `\n\n${d.body}` : ''}\n\n改了 ${d.files.length} 个文件，+${d.additions} −${d.deletions}：`, d.files) });
  const cmp = (d) => ({ title: `${d.base} → ${d.head}`, text: fitPatches(`比较 ${d.base} 和 ${d.head}：多了 ${d.ahead} 个提交，+${d.additions} −${d.deletions}\n\n提交：\n${d.commits.slice(0, 200).map((c) => `- ${c.title}（${c.user.login}）`).join('\n')}\n\n改动：`, d.files) });
  const file = (path, text) => ({ title: path.slice(-160), text: `文件 ${path}：\n${text}` });
  const release = (r) => ({ title: `发布 ${r.name}`.slice(0, 160), text: `版本 ${r.tag}（${r.name}），${r.time} 发布${r.prerelease ? '，预发布' : ''}\n\n${r.body || '（没有写发布说明）'}` });

  const ASK = {
    issue: [
      ['总结这条讨论', '总结这条讨论：问题是什么、讨论到哪一步、有没有结论或解决办法。列要点，关键的地方写明是谁说的。'],
      ['有没有解决办法', '从这条讨论里找出能用的解决办法或者绕过去的办法，按靠谱程度排，写清楚具体怎么做。没有就直说没有。'],
      ['用大白话讲讲', '用大白话讲讲这条讨论在说什么，涉及的专有名词顺便解释一下。'],
    ],
    pr: [
      ['讲讲改了什么', '讲讲这个 PR 改了什么、为什么这样改。按重要程度说，别逐行念代码。', true],
      ['有没有要注意的', '看看这个 PR 的改动：有没有可能的错误、不兼容的地方、漏掉的情况？只说有把握的，指出在哪个文件。', true],
      ['总结讨论', '总结这个 PR 的讨论：大家的意见是什么、还差什么没解决。'],
    ],
    commit: [
      ['讲讲改了什么', '讲讲这条提交改了什么、为什么这样改。按重要程度说，别逐行念代码。'],
      ['有没有要注意的', '看看这条提交的改动：有没有可能的错误、不兼容的地方？只说有把握的，指出在哪个文件。'],
    ],
    cmp: [
      ['讲讲改了什么', '这两个版本之间改了什么？按「新功能、修复、不兼容的改动、别的」分开讲，挑重要的说。'],
      ['升级要注意什么', '从旧的升到新的要注意什么？有没有不兼容的改动、要改的配置或者用法？只说看得出来的。'],
    ],
    file: [
      ['讲讲这个文件', '讲讲这个文件是做什么的、主要分成哪几块、从哪里开始看。'],
      ['怎么用', '这个文件里对外提供了什么？举一两个最短的用法例子。'],
    ],
    release: [
      ['讲讲更新了什么', '这次更新说了什么？挑重要的讲：新功能、修了什么、有没有不兼容的改动，值不值得升级。'],
    ],
  };
  // 点按钮弹出几个现成的问法；只有一个的直接问。run(问题, 要不要带上改动)
  const menu = (btn, kind, run, extra = []) => pick(btn, [...extra, ...ASK[kind]], run);
  function pick(btn, items, run) {
    if (items.length === 1) return run(items[0][1], !!items[0][2]);
    const r = btn.getBoundingClientRect();
    MochiGit.contextMenu(r.left, r.bottom + 4, items.map(([label, q, files]) => ({ label, action: () => run(q, !!files) })), btn);
  }

  MochiGit.askAi = { thread, commit, cmp, file, release, menu, pick };
})();
