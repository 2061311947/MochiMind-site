// MochiGit · Author: LiuZeen
// 两段文字逐行比，得出和 GitHub 一样格式的改动（改文件时先看看改了什么）。
(function () {
  'use strict';
  const MochiGit = window.MochiGit;
  const MAX_D = 1200; // 改得太多就不细比，当成整段换掉

  // Myers：最少删几行、加几行能从 a 变成 b。返回 [[' ' | '-' | '+', 行]]
  function script(a, b) {
    const n = a.length;
    const m = b.length;
    if (!n || !m) return [...a.map((x) => ['-', x]), ...b.map((x) => ['+', x])];
    const max = Math.min(MAX_D, n + m);
    const off = max + 1;
    let v = new Int32Array(2 * max + 3);
    const trace = [];
    for (let d = 0; d <= max; d++) {
      trace.push(v.slice());
      for (let k = -d; k <= d; k += 2) {
        let x = k === -d || (k !== d && v[off + k - 1] < v[off + k + 1]) ? v[off + k + 1] : v[off + k - 1] + 1;
        let y = x - k;
        while (x < n && y < m && a[x] === b[y]) {
          x++;
          y++;
        }
        v[off + k] = x;
        if (x >= n && y >= m) return walk(trace, a, b, d, off);
      }
    }
    return [...a.map((x) => ['-', x]), ...b.map((x) => ['+', x])];
  }
  function walk(trace, a, b, d0, off) {
    const out = [];
    let x = a.length;
    let y = b.length;
    for (let d = d0; d >= 0; d--) {
      const v = trace[d];
      const k = x - y;
      const pk = k === -d || (k !== d && v[off + k - 1] < v[off + k + 1]) ? k + 1 : k - 1;
      const px = d ? v[off + pk] : 0;
      const py = d ? px - pk : 0;
      while (x > px && y > py) {
        out.push([' ', a[--x]]);
        y--;
      }
      if (d) out.push(pk === k + 1 ? ['+', b[--y]] : ['-', a[--x]]);
    }
    return out.reverse();
  }

  // 返回 { patch, additions, deletions }；一样就是空的
  MochiGit.linePatch = function (from, to, context = 3) {
    if (from === to) return { patch: '', additions: 0, deletions: 0 };
    const cut = (t) => (t === '' ? [] : t.replace(/\n$/, '').split('\n'));
    const [a, b] = [cut(from), cut(to)];
    let head = 0;
    while (head < a.length && head < b.length && a[head] === b[head]) head++;
    let tail = 0;
    while (tail < a.length - head && tail < b.length - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail++;
    const ops = [...a.slice(0, head).map((x) => [' ', x]), ...script(a.slice(head, a.length - tail), b.slice(head, b.length - tail)), ...a.slice(a.length - tail).map((x) => [' ', x])];
    const changed = ops.map(([t], i) => (t === ' ' ? -1 : i)).filter((i) => i >= 0);
    const count = (t) => ops.filter((o) => o[0] === t).length;
    const lines = [];
    let [la, lb] = [1, 1];
    let at = 0;
    for (let c = 0; c < changed.length; ) {
      const from1 = Math.max(0, changed[c] - context);
      let end = changed[c];
      while (c < changed.length && changed[c] - end <= context * 2) end = changed[c++];
      const to1 = Math.min(ops.length, end + context + 1);
      for (; at < from1; at++) (la++, lb++); // 中间没改的都是两边一样的
      const part = ops.slice(from1, to1);
      const na = part.filter((o) => o[0] !== '+').length;
      const nb = part.filter((o) => o[0] !== '-').length;
      lines.push(`@@ -${na ? la : la - 1},${na} +${nb ? lb : lb - 1},${nb} @@`, ...part.map(([t, x]) => t + x));
      la += na;
      lb += nb;
      at = to1;
    }
    const [ea, eb] = [from.endsWith('\n') || !from, to.endsWith('\n') || !to];
    if (ea !== eb) lines.push('\\ No newline at end of file');
    return { patch: lines.join('\n'), additions: count('+'), deletions: count('-') };
  };
})();
