// MochiGit · Author: LiuZeen
// 二维码：把一个网址变成黑白格子（字节模式，纠错 M 级，最多 180 个字节）。不联网，不靠别的库。
(function () {
  'use strict';
  const MochiGit = window.MochiGit;
  const ECC = [0, 10, 16, 26, 18, 24, 16, 18, 22, 22]; // 每块几个纠错字节
  const BLOCKS = [0, 1, 1, 1, 2, 2, 4, 4, 4, 5];
  const USE = [1, 2, 3, 4, 5, 9]; // 只用这几种大小：用读码软件（OpenCV）核对过能读出来的。6 到 8 那个软件读不了，没法核对，长一点的网址直接用 9

  const raw = (v) => {
    let n = (16 * v + 128) * v + 64;
    if (v >= 2) {
      const a = Math.floor(v / 7) + 2;
      n -= (25 * a - 10) * a - 55;
      if (v >= 7) n -= 36;
    }
    return n;
  };
  const room = (v) => Math.floor(raw(v) / 8) - ECC[v] * BLOCKS[v];

  function mul(x, y) {
    let z = 0;
    for (let i = 7; i >= 0; i--) {
      z = (z << 1) ^ ((z >>> 7) * 0x11d);
      z ^= ((y >>> i) & 1) * x;
    }
    return z;
  }
  function divisor(n) {
    const r = Array(n).fill(0);
    r[n - 1] = 1;
    let root = 1;
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < n; j++) {
        r[j] = mul(r[j], root);
        if (j + 1 < n) r[j] ^= r[j + 1];
      }
      root = mul(root, 2);
    }
    return r;
  }
  function remainder(data, div) {
    const r = div.map(() => 0);
    for (const b of data) {
      const f = b ^ r.shift();
      r.push(0);
      div.forEach((c, i) => (r[i] ^= mul(c, f)));
    }
    return r;
  }

  // 文字 → { size, dark(x, y) }
  MochiGit.qr = function (text) {
    const bytes = [...new TextEncoder().encode(text)];
    const v = USE.find((x) => 12 + bytes.length * 8 <= room(x) * 8);
    if (!v) throw new Error('网址太长，做不成二维码。');
    const size = v * 4 + 17;

    // 数据：模式、长度、内容、补齐
    const bits = [];
    const put = (val, len) => {
      for (let i = len - 1; i >= 0; i--) bits.push((val >>> i) & 1);
    };
    put(4, 4);
    put(bytes.length, 8);
    bytes.forEach((b) => put(b, 8));
    put(0, Math.min(4, room(v) * 8 - bits.length));
    put(0, (8 - (bits.length % 8)) % 8);
    for (let p = 0xec; bits.length < room(v) * 8; p ^= 0xec ^ 0x11) put(p, 8);
    const data = Array.from({ length: bits.length / 8 }, (_x, i) => bits.slice(i * 8, i * 8 + 8).reduce((n, b) => (n << 1) | b, 0));

    // 分块、加纠错、交错排
    const total = Math.floor(raw(v) / 8);
    const short = BLOCKS[v] - (total % BLOCKS[v]);
    const len = Math.floor(total / BLOCKS[v]);
    const div = divisor(ECC[v]);
    const blocks = [];
    for (let i = 0, k = 0; i < BLOCKS[v]; i++) {
      const d = data.slice(k, k + len - ECC[v] + (i < short ? 0 : 1));
      k += d.length;
      const e = remainder(d, div);
      if (i < short) d.push(null);
      blocks.push([...d, ...e]);
    }
    const words = [];
    for (let i = 0; i < blocks[0].length; i++) for (const b of blocks) if (b[i] !== null) words.push(b[i]);

    const grid = Array.from({ length: size }, () => Array(size).fill(false));
    const fixed = Array.from({ length: size }, () => Array(size).fill(false));
    const set = (x, y, on) => {
      if (x < 0 || y < 0 || x >= size || y >= size) return;
      grid[y][x] = !!on;
      fixed[y][x] = true;
    };
    for (let i = 0; i < size; i++) {
      set(6, i, i % 2 === 0);
      set(i, 6, i % 2 === 0);
    }
    for (const [cx, cy] of [[3, 3], [size - 4, 3], [3, size - 4]]) for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
      const d = Math.max(Math.abs(dx), Math.abs(dy));
      set(cx + dx, cy + dy, d !== 2 && d !== 4);
    }
    const pos = [];
    if (v > 1) {
      const n = Math.floor(v / 7) + 2;
      const step = Math.ceil((size - 13) / (n * 2 - 2)) * 2;
      for (let p = size - 7; pos.length < n - 1; p -= step) pos.unshift(p);
      pos.unshift(6);
    }
    pos.forEach((cx, i) => pos.forEach((cy, j) => {
      const last = pos.length - 1;
      if ((i === 0 && j === 0) || (i === 0 && j === last) || (i === last && j === 0)) return;
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) set(cx + dx, cy + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
    }));
    const format = (mask) => {
      let r = mask;
      for (let i = 0; i < 10; i++) r = (r << 1) ^ ((r >>> 9) * 0x537);
      const b = ((mask << 10) | r) ^ 0x5412;
      const bit = (i) => (b >>> i) & 1;
      for (let i = 0; i <= 5; i++) set(8, i, bit(i));
      set(8, 7, bit(6));
      set(8, 8, bit(7));
      set(7, 8, bit(8));
      for (let i = 9; i < 15; i++) set(14 - i, 8, bit(i));
      for (let i = 0; i < 8; i++) set(size - 1 - i, 8, bit(i));
      for (let i = 8; i < 15; i++) set(8, size - 15 + i, bit(i));
      set(8, size - 8, 1);
    };
    format(0);
    if (v >= 7) {
      let r = v;
      for (let i = 0; i < 12; i++) r = (r << 1) ^ ((r >>> 11) * 0x1f25);
      const b = (v << 12) | r;
      for (let i = 0; i < 18; i++) {
        const [x, y] = [size - 11 + (i % 3), Math.floor(i / 3)];
        set(x, y, (b >>> i) & 1);
        set(y, x, (b >>> i) & 1);
      }
    }
    let i = 0;
    for (let right = size - 1; right >= 1; right -= 2) {
      if (right === 6) right = 5;
      for (let vert = 0; vert < size; vert++) for (let j = 0; j < 2; j++) {
        const x = right - j;
        const y = ((right + 1) & 2) === 0 ? size - 1 - vert : vert;
        if (fixed[y][x] || i >= words.length * 8) continue;
        grid[y][x] = ((words[i >>> 3] >>> (7 - (i & 7))) & 1) === 1;
        i++;
      }
    }
    // 八种掩码里挑一个最不容易看错的
    const MASK = [(x, y) => (x + y) % 2, (_x, y) => y % 2, (x) => x % 3, (x, y) => (x + y) % 3, (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2, (x, y) => ((x * y) % 2) + ((x * y) % 3), (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2, (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2];
    const flip = (m) => {
      for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (!fixed[y][x] && MASK[m](x, y) === 0) grid[y][x] = !grid[y][x];
    };
    const ugly = () => {
      let n = 0;
      let dark = 0;
      for (const line of [grid, grid[0].map((_c, x) => grid.map((row) => row[x]))]) for (const row of line) {
        const s = row.map((b) => (b ? '1' : '0')).join('');
        for (const m of s.matchAll(/0{5,}|1{5,}/g)) n += m[0].length - 2;
        n += 40 * ((s.match(/(?=00001011101)/g) || []).length + (s.match(/(?=10111010000)/g) || []).length);
      }
      for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
        if (grid[y][x]) dark++;
        if (y && x && grid[y][x] === grid[y - 1][x] && grid[y][x] === grid[y][x - 1] && grid[y][x] === grid[y - 1][x - 1]) n += 3;
      }
      return n + Math.floor(Math.abs(dark / (size * size) - 0.5) * 20) * 10;
    };
    let best = [Infinity, 0];
    for (let m = 0; m < 8; m++) {
      flip(m);
      format(m);
      const u = ugly();
      if (u < best[0]) best = [u, m];
      flip(m);
    }
    flip(best[1]);
    format(best[1]);
    return { size, version: v, dark: (x, y) => !!(grid[y] && grid[y][x]) };
  };
})();
