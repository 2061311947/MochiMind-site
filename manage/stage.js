/* MochiManage 介绍页右边的 3D 舞台：一团麻薯帮手机搬家。
   左边每一节文字对应一幕，页面脚本滚到哪节就调 mochiStage.show(第几幕)。
   没有 WebGL、或者系统开了「减少动画」时不启动，页面上的静态图照样看得懂。 */
(() => {
'use strict';
const host = document.querySelector('#stage'), canvas = host && host.querySelector('canvas'), calm = matchMedia('(prefers-reduced-motion: reduce)');
if (!canvas || !window.THREE) return;
if (calm.matches) calm.addEventListener('change', start, { once: true }); else start();

function start() {
let R;
try { R = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' }); } catch (e) { return; }
R.outputEncoding = THREE.sRGBEncoding;
R.shadowMap.enabled = true; R.shadowMap.type = THREE.PCFSoftShadowMap;

/* ---------- 小工具 ---------- */
const FLOOR = -3, TAU = Math.PI * 2;
const V = (x, y, z) => new THREE.Vector3(x, y, z);
const C = hex => new THREE.Color(hex).convertSRGBToLinear();
const cl = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const mix = (a, b, k) => a + (b - a) * k;
const ease = k => { k = cl(k); return k * k * (3 - 2 * k); };
const pop = k => { k = cl(k) - 1; return 1 + 2.7 * k * k * k + 1.7 * k * k; }; // 冒出来时稍微过头一点再弹回
const frac = x => x - Math.floor(x);
let seed = 7; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647;

const mats = {};
const clay = (hex, rough = 0.55) => mats[hex + rough] || (mats[hex + rough] = new THREE.MeshStandardMaterial({ color: C(hex), roughness: rough, metalness: 0 }));
function add(parent, geo, mat, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = m.receiveShadow = true; parent.add(m); return m;
}
// 圆角盒子：把细分立方体的八个角推成球面，法线也顺便算好
const geos = {};
function rbox(w, h, d, r, s = 5) {
  const key = [w, h, d, r, s].join(); if (geos[key]) return geos[key];
  r = Math.min(r, w / 2, h / 2, d / 2);
  const n = s * 2 + 1, g = new THREE.BoxGeometry(1, 1, 1, n, n, n).toNonIndexed(), p = g.attributes.position, q = g.attributes.normal, half = 0.5 / n, v = V(0, 0, 0);
  const bx = w / 2 - r, by = h / 2 - r, bz = d / 2 - r;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), sx = Math.sign(x), sy = Math.sign(y), sz = Math.sign(z);
    v.set(x - sx * half, y - sy * half, z - sz * half).normalize();
    p.setXYZ(i, bx * sx + v.x * r, by * sy + v.y * r, bz * sz + v.z * r); q.setXYZ(i, v.x, v.y, v.z);
  }
  g.deleteAttribute('uv'); return (geos[key] = g);
}
// 挤出来的、随机鼓包的形状：位置相同、朝向接近的顶点共用法线，曲面上就看不见棱
function smooth(g, deg = 55) {
  if (g.index) g = g.toNonIndexed();
  const p = g.attributes.position, n = p.count, lim = Math.cos(deg * Math.PI / 180), F = [], at = {}, a = V(0, 0, 0), b = V(0, 0, 0), c = V(0, 0, 0), N = new Float32Array(n * 3);
  const id = i => [p.getX(i), p.getY(i), p.getZ(i)].map(v => Math.round(v * 1e3)).join();
  for (let i = 0; i < n; i += 3) { a.fromBufferAttribute(p, i); b.fromBufferAttribute(p, i + 1).sub(a); c.fromBufferAttribute(p, i + 2).sub(a); const f = b.clone().cross(c); F.push([f, f.clone().normalize()]); }
  for (let i = 0; i < n; i++) (at[id(i)] = at[id(i)] || []).push(Math.floor(i / 3));
  for (let i = 0; i < n; i++) { const me = F[Math.floor(i / 3)][1]; c.set(0, 0, 0); for (const j of at[id(i)]) if (F[j][1].dot(me) > lim) c.add(F[j][0]); c.normalize().toArray(N, i * 3); }
  g.setAttribute('normal', new THREE.BufferAttribute(N, 3)); return g;
}
const ball = (r, s = 28) => geos['b' + r + s] || (geos['b' + r + s] = new THREE.SphereGeometry(r, s, Math.round(s * 0.7)));

/* ---------- 画在画布上的东西：图标、屏幕、牌子 ---------- */
const FONT = '"HarmonyOS Sans SC","MiSans","PingFang SC","Microsoft YaHei UI","Microsoft YaHei",sans-serif';
function rr(x, X, Y, W, H, r) { x.beginPath(); x.moveTo(X + r, Y); x.arcTo(X + W, Y, X + W, Y + H, r); x.arcTo(X + W, Y + H, X, Y + H, r); x.arcTo(X, Y + H, X, Y, r); x.arcTo(X, Y, X + W, Y, r); x.closePath(); }
function paint(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const t = new THREE.CanvasTexture(c); t.encoding = THREE.sRGBEncoding; t.anisotropy = 8;
  t.redraw = f => { const x = c.getContext('2d'); x.clearRect(0, 0, w, h); f(x, w, h); t.needsUpdate = true; };
  t.redraw(draw); return t;
}
function decal(parent, tex, w, h, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false }));
  m.position.set(x, y, z); parent.add(m); return m;
}
const icon = draw => paint(128, 128, (x, w) => { x.fillStyle = x.strokeStyle = '#fff'; x.lineJoin = x.lineCap = 'round'; draw(x, w); });
const KIND = {
  photo: { c: '#4aaefc', t: icon(x => { x.beginPath(); x.arc(40, 40, 13, 0, TAU); x.fill(); x.beginPath(); x.moveTo(14, 102); x.lineTo(50, 60); x.lineTo(70, 82); x.lineTo(86, 64); x.lineTo(114, 102); x.closePath(); x.lineWidth = 8; x.stroke(); x.fill(); }) },
  video: { c: '#8d7bf4', t: icon(x => { x.beginPath(); x.moveTo(46, 34); x.lineTo(96, 64); x.lineTo(46, 94); x.closePath(); x.lineWidth = 14; x.stroke(); x.fill(); }) },
  chat: { c: '#37c491', t: icon(x => { rr(x, 18, 26, 92, 62, 26); x.fill(); x.beginPath(); x.moveTo(36, 80); x.lineTo(32, 108); x.lineTo(62, 84); x.fill(); x.fillStyle = '#37c491'; for (const i of [42, 64, 86]) { x.beginPath(); x.arc(i, 57, 7, 0, TAU); x.fill(); } }) },
  voice: { c: '#ffb23f', t: icon(x => { [[24, 22], [44, 46], [64, 72], [84, 46], [104, 22]].forEach(([X, H]) => { rr(x, X - 6, 64 - H / 2, 12, H, 6); x.fill(); }); }) }
};
const KINDS = Object.keys(KIND);
function tile(kind, s = 0.8) {
  const g = new THREE.Group(), k = KIND[kind];
  add(g, rbox(s, s, s * 0.44, s * 0.19), clay(k.c, 0.45));
  decal(g, k.t, s * 0.66, s * 0.66, 0, 0, s * 0.22 + 0.012); decal(g, k.t, s * 0.66, s * 0.66, 0, 0, -s * 0.22 - 0.012).rotation.y = Math.PI;
  return g;
}
// 会换字的牌子；文字在圆角底板上
function pill(parent, text, { bg = '#ffffff', fg = '#0d3d4c', h = 0.62, w } = {}) {
  const g = new THREE.Group(), probe = document.createElement('canvas').getContext('2d'); probe.font = `700 60px ${FONT}`;
  const wide = w || probe.measureText(text).width / 60 * h * 0.54 + h * 0.95, W = Math.round(wide / h * 128);
  const draw = s => x => { x.font = `700 70px ${FONT}`; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillStyle = fg; x.fillText(s, W / 2, 68); };
  const board = add(g, rbox(wide, h, 1, h * 0.49, 7), clay(bg, 0.5)); board.scale.z = 0.16;
  const tex = paint(W, 128, draw(text)); decal(g, tex, wide, h, 0, 0, 0.09);
  g.say = s => { if (s !== g.said) { g.said = s; tex.redraw(draw(s)); } };
  parent.add(g); return g;
}

/* ---------- 麻薯 ---------- */
const INK = '#3b2621';
const doughGeo = (() => {
  const g = new THREE.SphereGeometry(1, 72, 54); g.rotateY(-Math.PI / 2);
  const p = g.attributes.position, col = [], a = C('#ffdccb'), b = C('#fffdfa'), c = new THREE.Color();
  for (let i = 0; i < p.count; i++) {
    let x = p.getX(i), y = p.getY(i), z = p.getZ(i); const low = Math.max(0, -y);
    x *= 1.2 + 0.1 * low; z *= 1.02 + 0.1 * low; y = (y < -0.42 ? -0.42 + (y + 0.42) * 0.34 : y) * 0.93 + 0.574; // 底下压平、往外摊开一点
    p.setXYZ(i, x, y, z); c.copy(a).lerp(b, ease(y / 0.7)); col.push(c.r, c.g, c.b);
  }
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.computeVertexNormals(); return g;
})();
const dough = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0 });
const ray = new THREE.Raycaster();
function mochi({ mood = 'happy', cap = false } = {}) {
  const g = new THREE.Group(), body = add(g, doughGeo, dough), ink = clay(INK, 0.35); body.updateMatrixWorld();
  const stick = (geo, mat, x, y, out = 0.01) => { // 贴在脸上：从正前方打一条射线找到表面
    ray.set(V(x, y, 6), V(0, 0, -1)); const hit = ray.intersectObject(body)[0], m = new THREE.Mesh(geo, mat);
    m.position.copy(hit.point).addScaledVector(hit.face.normal, out); m.quaternion.setFromUnitVectors(V(0, 0, 1), hit.face.normal); g.add(m); return m;
  };
  const arc = (r, tube) => new THREE.TorusGeometry(r, tube, 12, 30, Math.PI);
  for (const s of [-1, 1]) {
    if (mood === 'oh') {
      const e = stick(ball(0.1), ink, s * 0.36, 0.86); e.scale.set(0.95, 1.25, 0.4);
      stick(ball(0.034, 14), clay('#ffffff', 0.3), s * 0.36 - 0.035, 0.91, 0.045);
    } else stick(arc(0.115, 0.03), ink, s * 0.38, 0.84);
    stick(ball(0.15), clay('#ff9fb6', 0.9), s * 0.7, 0.66, -0.01).scale.set(1.15, 0.72, 0.22);
  }
  if (mood === 'oh') stick(ball(0.075), clay('#8f3d4d', 0.6), 0, 0.64, 0).scale.set(0.85, 1.1, 0.35);
  else for (const s of [-1, 1]) stick(arc(0.058, 0.021), ink, s * 0.057, 0.71).rotateZ(Math.PI);
  g.arms = [-1, 1].map(s => { const a = add(g, ball(0.24), clay('#fff4ec', 0.5), s * 1.14, 0.5, 0.42); a.scale.set(1.05, 0.82, 0.9); return a; });
  if (cap) {
    const h = new THREE.Group(); h.position.set(0.05, 1.33, 0.1); h.rotation.set(-0.16, 0, -0.1); g.add(h);
    const blue = clay('#2f8fe0', 0.6);
    add(h, new THREE.SphereGeometry(0.62, 36, 20, 0, TAU, 0, Math.PI / 2), blue).scale.set(1, 0.72, 0.95);
    add(h, rbox(1.3, 0.14, 1.24, 0.07), clay('#ffffff', 0.6), 0, 0.02, 0); const brim = add(h, ball(0.44), blue, 0, 0, 0.56); brim.scale.set(1.15, 0.13, 0.85);
    add(h, ball(0.09, 16), clay('#ffc94d', 0.4), 0, 0.28, 0.54);
  }
  return g;
}
// 跳：k 走 0→1 是一次起跳落地，落地时压扁一下
function hopPose(m, k, height, size = 1) {
  const air = Math.sin(cl(k) * Math.PI), squash = k < 0.12 ? 1 - k / 0.12 : k > 0.88 ? (k - 0.88) / 0.12 : 0;
  m.scale.set(size * (1 + 0.12 * squash - 0.04 * air), size * (1 - 0.16 * squash + 0.06 * air), size * (1 + 0.12 * squash - 0.04 * air));
  return air * height;
}

/* ---------- 手机、电脑、云 ---------- */
const blush = (() => { const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0 }); return m; })();
function phone(draw, w = 3, h = 5.7) {
  const g = new THREE.Group(), geo = rbox(w, h, 1, 0.42, 8).clone(), p = geo.attributes.position, a = C('#ff6b90'), b = C('#ff9fb8'), c = new THREE.Color(), col = [];
  for (let i = 0; i < p.count; i++) { c.copy(a).lerp(b, ease(p.getY(i) / h + 0.5)); col.push(c.r, c.g, c.b); }
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  add(g, geo, blush).scale.z = 0.5;
  const slab = add(g, rbox(w - 0.2, h - 0.2, 1, 0.34, 7), clay('#123f4d', 0.3), 0, 0, 0.23); slab.scale.z = 0.09;
  const H = Math.round(640 * (h - 0.3) / (w - 0.3));
  g.tex = paint(640, H, (x, W, HH) => { rr(x, 0, 0, W, HH, 0.3 / (w - 0.3) * 640); x.clip(); draw(x, W, HH); });
  decal(g, g.tex, w - 0.3, h - 0.3, 0, 0, 0.282);
  return g;
}
const text = (x, s, X, Y, size, color, align = 'left', weight = 700) => { x.font = `${weight} ${size}px ${FONT}`; x.fillStyle = color; x.textAlign = align; x.textBaseline = 'alphabetic'; x.fillText(s, X, Y); };
function gauge(x, W, y, parts, h = 34) { // 存储条
  rr(x, 56, y, W - 112, h, h / 2); x.save(); x.fillStyle = 'rgba(13,61,76,.14)'; x.fill(); x.clip(); let X = 56;
  for (const [c, k] of parts) { x.fillStyle = c; x.fillRect(X, y, (W - 112) * k - 3, h); X += (W - 112) * k; } x.restore();
}
const FULL = [['#4aaefc', 0.36], ['#8d7bf4', 0.3], ['#37c491', 0.14], ['#ffb23f', 0.06], ['#a7b9bf', 0.13]];
function drawFull(x, W, H) {
  x.fillStyle = '#fff2f5'; x.fillRect(0, 0, W, H);
  text(x, '手机存储', 56, 150, 40, '#7b4a57', 'left', 600);
  text(x, '99%', 50, 330, 180, '#d3365d'); gauge(x, W, 380, FULL);
  x.fillStyle = '#d3365d'; rr(x, 56, 462, W - 112, 92, 46); x.fill(); text(x, '空间不足', W / 2, 522, 42, '#fff', 'center');
  // 下半屏是塞满的相册
  const s = (W - 112 - 36) / 4, cs = ['#4aaefc', '#8d7bf4', '#8fd0ff', '#37c491', '#ffb23f', '#b7aaff', '#4aaefc', '#7fdcb9', '#ffd08a', '#8d7bf4', '#4aaefc', '#37c491', '#8fd0ff', '#ffb23f', '#8d7bf4', '#4aaefc'];
  cs.forEach((c, i) => { x.fillStyle = c; rr(x, 56 + (i % 4) * (s + 12), 600 + Math.floor(i / 4) * (s + 12), s, s, 22); x.fill(); });
}
function drawLight(x, W, H) {
  const bg = x.createLinearGradient(0, 0, 0, H); bg.addColorStop(0, '#f2fdff'); bg.addColorStop(1, '#c9f1f8'); x.fillStyle = bg; x.fillRect(0, 0, W, H);
  x.lineWidth = 46; x.lineCap = 'round'; x.strokeStyle = 'rgba(13,61,76,.12)'; x.beginPath(); x.arc(W / 2, 470, 176, 0, TAU); x.stroke();
  x.strokeStyle = '#2bb9d1'; x.beginPath(); x.arc(W / 2, 470, 176, -Math.PI / 2, -Math.PI / 2 + TAU * 0.34); x.stroke();
  text(x, '34%', W / 2, 500, 104, '#0d3d4c', 'center'); text(x, '已用', W / 2, 556, 38, '#4d7682', 'center', 600);
  x.fillStyle = '#1f9d74'; rr(x, 110, 770, W - 220, 100, 50); x.fill(); text(x, '又能拍照了', W / 2, 836, 46, '#fff', 'center');
}
function computer(draw, w = 4.3, h = 2.8) {
  const g = new THREE.Group(); // 原点在底座底面
  add(g, rbox(1.9, 0.16, 1.2, 0.08), clay('#dff0f4'), 0, 0.08, 0); add(g, new THREE.CylinderGeometry(0.2, 0.28, 0.9, 28), clay('#cfe6ec'), 0, 0.55, -0.1);
  const s = new THREE.Group(); s.position.set(0, 0.86 + h / 2, 0); g.add(s);
  add(s, rbox(w, h, 1, 0.26, 7), clay('#f7fdfe', 0.4)).scale.z = 0.26;
  g.tex = paint(960, Math.round(960 * (h - 0.28) / (w - 0.28)), (x, W, H) => { rr(x, 0, 0, W, H, 34); x.clip(); draw(x, W, H); });
  decal(s, g.tex, w - 0.28, h - 0.28, 0, 0, 0.145); g.screen = s; return g;
}
function drawFolders(x, W, H) {
  x.fillStyle = '#e8f8fb'; x.fillRect(0, 0, W, H); x.fillStyle = '#bfe7ef'; x.fillRect(0, 0, W, 76);
  ['#ff8ea9', '#ffc94d', '#37c491'].forEach((c, i) => { x.fillStyle = c; x.beginPath(); x.arc(44 + i * 40, 38, 12, 0, TAU); x.fill(); });
  text(x, '手机备份', W / 2, 52, 34, '#0d3d4c', 'center');
  [['照片', '#4aaefc'], ['视频', '#8d7bf4'], ['聊天文件', '#37c491'], ['录音', '#ffb23f']].forEach(([n, c], i) => {
    const X = 70 + i * 212, Y = 190; x.fillStyle = c; rr(x, X, Y - 22, 78, 44, 14); x.fill(); rr(x, X, Y, 176, 128, 20); x.fill();
    x.fillStyle = 'rgba(255,255,255,.35)'; rr(x, X, Y + 26, 176, 102, 20); x.fill(); text(x, n, X + 88, Y + 188, 34, '#0d3d4c', 'center', 600);
  });
}
const puff = (() => { // 云：几个圆拼出轮廓，整块挤成枕头一样软的一团
  const ring = [[0, 0.42, 1.2], [-1.2, 0, 0.92], [1.25, 0.06, 0.98], [-2.1, -0.34, 0.6], [2.2, -0.32, 0.64]], rs = [], N = 180;
  for (let i = 0; i < N; i++) { const a = i / N * TAU, dx = Math.cos(a), dy = Math.sin(a); let far = 0.5; for (const [x, y, r] of ring) { const b = dx * x + dy * y, q = b * b - x * x - y * y + r * r; if (q > 0) far = Math.max(far, b + Math.sqrt(q)); } rs.push(dy < 0 ? Math.min(far, 0.86 / -dy) : far); }
  const pts = rs.map((_, i) => { let s = 0; for (let k = -3; k <= 3; k++) s += rs[(i + k + N) % N]; const a = i / N * TAU; return new THREE.Vector2(Math.cos(a) * s / 7, Math.sin(a) * s / 7); });
  const g = new THREE.ExtrudeGeometry(new THREE.Shape(pts), { depth: 0.5, bevelEnabled: true, bevelThickness: 0.62, bevelSize: 0.5, bevelOffset: -0.5, bevelSegments: 10 }); g.translate(0, 0, -0.25); return smooth(g, 70);
})();
function cloud() {
  const g = new THREE.Group(), m = new THREE.MeshStandardMaterial({ color: C('#ffffff'), roughness: 0.55 }), ink = clay(INK, 0.4), white = C('#ffffff'), pink = C('#ffb3c5'); add(g, puff, m);
  g.face = [-1, 1].map(s => {
    const e = new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.042, 12, 28, Math.PI), ink); e.position.set(s * 0.52, 0.1, 0.89); g.add(e);
    const b = new THREE.Mesh(ball(0.2), clay('#ff9fb6', 0.9)); b.position.set(s * 0.98, -0.14, 0.86); b.scale.set(1.15, 0.7, 0.2); g.add(b); return e;
  });
  for (const s of [-1, 1]) { const q = new THREE.Mesh(new THREE.TorusGeometry(0.08, 0.03, 12, 24, Math.PI), ink); q.position.set(s * 0.08, -0.08, 0.89); q.rotation.z = Math.PI; g.add(q); }
  g.tint = k => m.color.copy(white).lerp(pink, k); return g;
}
// 灰尘精灵：缓存
const fuzz = (() => { // 一颗球扎满短绒毛
  const pos = [], nor = [], put = (g, m) => { const q = g.index ? g.toNonIndexed() : g; q.applyMatrix4(m); pos.push(...q.attributes.position.array); nor.push(...q.attributes.normal.array); };
  put(new THREE.SphereGeometry(0.84, 22, 16), new THREE.Matrix4()); const up = V(0, 1, 0), N = 150;
  for (let i = 0; i < N; i++) {
    const y = 1 - 2 * (i + 0.5) / N, a = i * 2.39996, q = Math.sqrt(1 - y * y), d = V(Math.cos(a) * q + (rnd() - 0.5) * 0.3, y + (rnd() - 0.5) * 0.3, Math.sin(a) * q + (rnd() - 0.5) * 0.3).normalize();
    put(new THREE.ConeGeometry(0.12, 0.42 + rnd() * 0.16, 6, 1, true), new THREE.Matrix4().compose(d.clone().multiplyScalar(0.94), new THREE.Quaternion().setFromUnitVectors(up, d), V(1, 1, 1)));
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); return g;
})();
function dust(s = 0.34) {
  const g = new THREE.Group(); add(g, fuzz, clay('#76878f', 1)).scale.setScalar(s);
  for (const k of [-1, 1]) { const e = new THREE.Mesh(ball(0.1, 16), clay('#ffffff', 0.4)); e.position.set(k * s * 0.4, s * 0.18, s * 0.98); e.scale.setScalar(s * 3); g.add(e); const d = new THREE.Mesh(ball(0.05, 12), clay(INK, 0.4)); d.position.set(k * s * 0.35, s * 0.15, s * 1.25); d.scale.setScalar(s * 2.9); g.add(d); }
  return g;
}
function tick(parent, ok = true) { // 圆牌子上的对勾 / 叉
  const g = new THREE.Group(); const c = add(g, new THREE.CylinderGeometry(0.46, 0.46, 0.2, 48), clay(ok ? '#1fa97b' : '#e2486c', 0.45)); c.rotation.x = Math.PI / 2;
  const bar = (w, x, y, r) => { const b = add(g, rbox(w, 0.12, 0.12, 0.06), clay('#ffffff', 0.5), x, y, 0.12); b.rotation.z = r; };
  if (ok) { bar(0.26, -0.13, -0.06, -0.8); bar(0.46, 0.08, 0.02, 0.86); } else { bar(0.5, 0, 0, 0.785); bar(0.5, 0, 0, -0.785); }
  parent.add(g); return g;
}

/* ---------- 七幕 ---------- */
// 每一幕：g 是整组东西；view = [看向 x, y, 画面要装下的宽, 高, 左右转, 上下抬]；tick(t, dt)
const acts = [
  function full() { // 开场：手机撑满了，文件往外蹦
    const g = new THREE.Group(), ph = phone(drawFull); ph.position.set(0.75, 0.05, 0); g.add(ph);
    [[-1.5, 1.3, 'photo', 0.3], [2.9, 0.9, 'video', -0.5], [3.3, 1.9, 'chat', 0.9], [-0.3, 2.2, 'voice', -0.3], [1.6, 2.5, 'photo', 0.5], [-3.5, -0.2, 'video', 0.2], [2.4, 2.6, 'photo', -0.9]].forEach(([x, z, k, r], i) => {
      const m = tile(k, 0.86); m.position.set(x, FLOOR + (i % 3 ? 0.2 : 0.42), z); m.rotation.set(i % 3 ? -Math.PI / 2 : -0.12, 0, i % 3 ? r : 0); if (!(i % 3)) m.rotation.y = r; g.add(m);
    });
    const fly = []; for (let i = 0; i < 11; i++) { const m = tile(KINDS[i % 4], 0.8); g.add(m); fly.push({ m, o: i / 11, s: i % 2 ? 1 : -1, far: 1.6 + rnd() * 2.1, z: 0.1 + rnd() * 1.6 }); }
    const mo = mochi({ mood: 'oh' }); mo.position.set(-2.35, FLOOR, 1.7); mo.rotation.y = 0.5; g.add(mo);
    const drop = add(mo, ball(0.1, 18), clay('#58c4ff', 0.25), 0.78, 1.36, 0.35); drop.scale.set(0.8, 1.25, 0.8);
    return { g, view: [0.1, 0.35, 9.4, 9.2, -0.06, 0.16], tick(t) {
      ph.rotation.set(0, -0.36, 0.04 + Math.sin(t * 19) * 0.008); ph.scale.set(1 + Math.sin(t * 5) * 0.012, 1 + Math.sin(t * 5 + 1) * 0.006, 1);
      fly.forEach(f => {
        const p = frac(t * 0.26 + f.o), y = 2.75 + 8.6 * p - 15.6 * p * p, land = FLOOR + 0.22;
        f.m.position.set(0.75 + f.s * (0.25 + f.far * p * 1.25), Math.max(land, y), f.z * ease(p * 2));
        f.m.rotation.set(y > land ? p * 5 * f.s : -Math.PI / 2, p * 3, y > land ? p * 4 : 0.4 * f.s); f.m.scale.setScalar(ease(p / 0.08) * (1 - ease((p - 0.93) / 0.07)));
      });
      mo.position.y = FLOOR + hopPose(mo, frac(t * 1.5), 0.2, 1.12); drop.position.y = 1.4 - frac(t * 0.8) * 0.45; drop.scale.setScalar(1 - frac(t * 0.8) * 0.7);
    } };
  },

  function pick() { // 挑：各归各类
    const g = new THREE.Group(), ph = phone((x, W, H) => {
      x.fillStyle = '#f3fcfe'; x.fillRect(0, 0, W, H); text(x, '2026 年 12 月', 50, 130, 44, '#0d3d4c');
      const s = (W - 100 - 24) / 3; for (let i = 0; i < 18; i++) { const c = [KIND.photo.c, '#8fd0ff', KIND.video.c, KIND.chat.c, '#b7aaff', KIND.voice.c, '#7fdcb9'][(i * 5) % 7]; x.fillStyle = c; rr(x, 50 + (i % 3) * (s + 12), 180 + Math.floor(i / 3) * (s + 12), s, s, 20); x.fill(); }
    }, 2.5, 4.7); ph.position.set(0, 1.9, -1.4); g.add(ph);
    const NAMES = ['照片', '视频', '聊天文件', '录音'], LIGHT = ['#bfe2ff', '#d6cffc', '#bdf0dc', '#ffe3b0'], X = i => -3.3 + i * 2.2;
    const bins = KINDS.map((k, i) => {
      const b = new THREE.Group(), m = clay(LIGHT[i], 0.6); b.position.set(X(i), FLOOR, 1.3); g.add(b);
      add(b, rbox(1.95, 0.16, 1.6, 0.08), m, 0, 0.08, 0); for (const s of [-1, 1]) { add(b, rbox(1.95, 1.3, 0.16, 0.08), m, 0, 0.65, s * 0.72); add(b, rbox(0.16, 1.3, 1.6, 0.08), m, s * 0.9, 0.65, 0); }
      const tag = pill(b, NAMES[i], { h: 0.5, w: 1.62 }); tag.position.set(0, 0.62, 0.83);
      const heap = [[-0.42, 0.1], [0.42, -0.1], [0, 0.25]].map(([x, z], n) => { const t = tile(k, 0.78); t.position.set(x, 0.9, z); t.rotation.set(-0.5, x, 0.4 * (n - 1)); b.add(t); return t; });
      return { b, heap, hit: 0 };
    });
    const fly = []; for (let i = 0; i < 8; i++) { const k = i % 4, m = tile(KINDS[k], 0.78); g.add(m); fly.push({ m, k, o: i / 8 }); }
    const mo = mochi(); mo.position.set(-2.95, FLOOR, -0.7); mo.rotation.y = 0.3; g.add(mo);
    return { g, view: [0, 0.5, 9.4, 9.2, 0.05, 0.24], tick(t) {
      ph.rotation.set(-0.06, Math.sin(t * 0.9) * 0.12, Math.sin(t * 1.3) * 0.03); ph.position.y = 1.9 + Math.sin(t * 1.6) * 0.08;
      bins.forEach(b => { b.hit = 0; });
      fly.forEach(f => {
        const p = frac(t * 0.3 + f.o), k = ease(p / 0.8), b = bins[f.k];
        f.m.position.set(mix((f.k - 1.5) * 0.4, X(f.k), k), mix(2.2, FLOOR + 1.2, k) + Math.sin(k * Math.PI) * 1.7, mix(-0.9, 1.3, k));
        f.m.rotation.set(-k * 1.2, k * TAU * (f.k < 2 ? -1 : 1), 0); f.m.scale.setScalar(ease(p / 0.1) * (1 - ease((p - 0.78) / 0.08)));
        if (p > 0.76) b.hit = Math.max(b.hit, Math.sin(cl((p - 0.76) / 0.2) * Math.PI));
      });
      bins.forEach((b, i) => { b.b.scale.set(1 + b.hit * 0.07, 1 - b.hit * 0.09, 1 + b.hit * 0.07); b.heap.forEach((m, n) => { m.position.y = 0.92 + (n === 2 ? 0.22 : 0) + b.hit * 0.12; }); });
      mo.position.y = FLOOR + hopPose(mo, frac(t * 0.9), 1.15, 1); mo.arms.forEach(a => { a.position.y = 0.7 + Math.sin(t * 7) * 0.1; });
    } };
  },

  function move() { // 搬：几路一起，大视频切成四段
    const g = new THREE.Group(), ph = phone(drawFull, 2.3, 4.4); ph.position.set(-3.1, 0.2, -0.4); ph.rotation.y = 0.5; g.add(ph);
    const pc = computer(drawFolders, 4.1, 2.7); pc.position.set(2.75, FLOOR, -0.8); pc.rotation.y = -0.32; g.add(pc);
    const path = lane => k => V(mix(-2.6, 2.4, k), mix(0.6 + lane * 0.5, -0.55 + lane * 0.2, k) + Math.sin(k * Math.PI) * (1.9 + lane * 0.62), mix(0.3, 0.2, k) + Math.sin(k * Math.PI) * (1.1 - lane * 0.5));
    const lanes = [-1, 0, 1].map(path), fly = [];
    for (let i = 0; i < 12; i++) { const m = tile(KINDS[(i * 3 + (i >> 2)) % 4], 0.68); g.add(m); fly.push({ m, lane: i % 3, o: (i >> 0) / 12 }); }
    const big = path(1.75), seg = [0, 1, 2, 3].map(() => add(g, rbox(0.42, 1.25, 0.6, 0.14), clay(KIND.video.c, 0.45))), play = decal(g, KIND.video.t, 1, 1);
    const mo = mochi(), box = new THREE.Group(); mo.add(box); box.position.set(0, 1.62, 0.35); g.add(mo);
    add(box, rbox(1.25, 0.8, 1, 0.1), clay('#e9b98a', 0.8)); add(box, rbox(0.26, 0.82, 1.02, 0.02), clay('#f7dfc0', 0.7));
    const sign = pill(g, '4 路同时传', { bg: '#0d3d4c', fg: '#ffffff', h: 0.62 }); sign.position.set(-3.0, 3.3, 0.3);
    return { g, view: [0, 0.45, 10.2, 9, 0, 0.17], tick(t) {
      fly.forEach(f => {
        const p = frac(t * 0.24 + f.o), k = ease(p / 0.94); f.m.position.copy(lanes[f.lane](k)); f.m.rotation.set(0.2, 0.5 - k, Math.sin(k * 9) * 0.22); f.m.scale.setScalar(ease(p / 0.08) * (1 - ease((p - 0.86) / 0.08)));
      });
      const p = frac(t * 0.15), k = ease(p / 0.92), open = ease((k - 0.16) / 0.2) * (1 - ease((k - 0.72) / 0.16)), at = big(k), s = ease(p / 0.07) * (1 - ease((p - 0.84) / 0.08));
      seg.forEach((m, i) => { m.position.copy(at); m.position.x += (i - 1.5) * (0.4 + open * 0.34); m.position.y += Math.sin(t * 5 + i) * 0.08 * open; m.rotation.y = 0.15; m.scale.setScalar(Math.max(0.001, s)); });
      play.position.set(at.x, at.y, at.z + 0.34); play.rotation.y = 0.15; play.scale.setScalar(Math.max(0.001, s * (1 - open)));
      const w = frac(t * 0.085), go = w < 0.5, q = go ? w / 0.5 : (w - 0.5) / 0.5, e = cl(q * 1.12 - 0.06); // 麻薯扛着箱子来回跑
      mo.position.set(go ? mix(-2.6, 1.6, e) : mix(1.6, -2.6, e), FLOOR + hopPose(mo, frac(q * 7), 0.3, 0.92), 2.1); mo.rotation.y += ((go ? 0.75 : -0.75) - mo.rotation.y) * 0.12;
      box.scale.setScalar(Math.max(0.001, go ? pop(q / 0.12) : 1 - ease(q / 0.1))); mo.arms.forEach((a, i) => { a.position.y = go ? 1.12 : 0.5; a.position.x = (i ? 1 : -1) * (go ? 0.82 : 1.14); });
    } };
  },

  function check() { // 对：对得上才删手机里的
    const g = new THREE.Group(), ROWS = [['photo', 1], ['video', 1], ['chat', 0]], Y = i => 2.75 - i * 1.85;
    const left = pill(g, '手机里的', { bg: '#ff9db3', fg: '#3b0f1c', h: 0.62 }), right = pill(g, '备份', { bg: '#8fdbe9', h: 0.62, w: 1.7 }); left.position.set(-2.7, 4.15, 0); right.position.set(2.7, 4.15, 0);
    const rows = ROWS.map(([k, ok], i) => {
      const a = tile(k, 1.18), b = tile(k, 1.18), y = Y(i); a.position.set(-2.7, y, 0); b.position.set(2.7, y, 0); g.add(a, b);
      if (!ok) { b.children[0].material = clay('#9fb6ad', 0.7); const c = add(b, rbox(0.5, 0.5, 0.62, 0.1), clay('#e8f6f9', 0.6), 0.5, 0.46, 0); c.rotation.z = 0.5; } // 这份备份坏了一角
      const line = add(g, rbox(3.2, 0.09, 0.09, 0.045), clay(ok ? '#1fa97b' : '#e2486c', 0.6), 0, y, -0.1), badge = tick(g, ok); badge.position.set(0, y, 0.15);
      const note = pill(g, ok ? '已删，腾出空间' : '不一样，留着', { bg: ok ? '#e9f7f1' : '#ffe3ea', fg: ok ? '#136b4e' : '#a3234a', h: 0.52 }); note.position.set(-2.55, y, 0.5);
      return { a, b, line, badge, note, ok, y };
    });
    const lens = new THREE.Group(); g.add(lens); // 放大镜
    add(lens, new THREE.TorusGeometry(0.78, 0.1, 18, 56), clay('#0d3d4c', 0.35)); const h = add(lens, rbox(0.24, 1.2, 0.24, 0.11), clay('#ff8ea9', 0.5), 0.86, -1.02, 0); h.rotation.z = 0.7;
    const glass = new THREE.Mesh(new THREE.CircleGeometry(0.76, 48), new THREE.MeshBasicMaterial({ color: 0xbdf1fb, transparent: true, opacity: 0.28, depthWrite: false })); lens.add(glass);
    const mo = mochi(); mo.position.set(0, FLOOR, 1.2); g.add(mo);
    return { g, view: [0, 0.72, 9.2, 9.2, 0.04, 0.08], tick(t) {
      const c = t % 10.5; let lx = -2.7, ly = 5.6, on = 0;
      rows.forEach((r, i) => {
        const d = c - 0.5 - i * 2.7, out = 1 - ease((c - 9.9) / 0.4), scan = cl(d / 1.3);
        if (d > -0.35 && d < 1.75) { on = ease((d + 0.35) / 0.3) * (1 - ease((d - 1.35) / 0.35)); lx = mix(-2.7, 2.7, ease(scan)); ly = r.y; }
        const done = ease((d - 1.45) / 0.3) * out; r.line.scale.set(Math.max(0.001, ease((d - 0.1) / 1.2) * out), 1, 1); r.badge.scale.setScalar(Math.max(0.001, pop((d - 1.4) / 0.35) * (d > 1.4 ? 1 : 0) * out));
        const gone = r.ok ? ease((d - 1.9) / 0.35) : 0; r.a.scale.setScalar(Math.max(0.001, c > 9.9 ? ease((c - 10.05) / 0.4) : 1 - gone)); r.a.rotation.set(0, Math.sin(t * 1.4 + i) * 0.2, r.ok ? 0 : Math.sin(Math.max(0, d - 1.5) * 22) * 0.16 * cl(2.2 - d));
        r.b.rotation.y = Math.sin(t * 1.4 + i + 1) * 0.2; r.b.position.y = r.y + (r.ok ? done * 0.0 : 0);
        const say = d > (r.ok ? 2.15 : 2.0) && c < 9.9; r.note.scale.setScalar(Math.max(0.001, say ? pop((d - (r.ok ? 2.15 : 2.0)) / 0.35) : 0)); r.note.position.y = r.ok ? r.y : r.y - 0.9;
      });
      lens.position.set(lx, ly, 1.15); lens.scale.setScalar(Math.max(0.001, on)); lens.rotation.set(0, -lx * 0.06, Math.sin(t * 3) * 0.06);
      mo.position.y = FLOOR + hopPose(mo, frac(t * 0.95), 0.12, 0.92); mo.rotation.y = lx * 0.16 * on;
    } };
  },

  function send() { // 传：被限流就歇一会儿
    const g = new THREE.Group(), cl0 = cloud(); cl0.position.set(0.1, 3.1, -0.3); cl0.scale.setScalar(1.1); g.add(cl0);
    const pc = computer(drawFolders, 3.9, 2.5); pc.position.set(-0.2, FLOOR, -0.4); g.add(pc);
    const fly = []; for (let i = 0; i < 9; i++) { const m = tile(KINDS[(i * 3) % 4], 0.66); g.add(m); fly.push({ m, o: i / 9, x: [-1.5, 0.05, 1.6][i % 3] }); }
    const wait = pill(g, '限流，歇 9 秒', { bg: '#ffe9a8', fg: '#5a3b00', h: 0.66, w: 3.5 }); wait.position.set(0.1, 1.15, 1.6);
    const good = pill(g, '接着传', { bg: '#1fa97b', fg: '#ffffff', h: 0.6 }); good.position.set(0.1, 1.15, 1.6);
    const mo = mochi({ cap: true }); mo.position.set(2.7, FLOOR, 1.3); mo.rotation.y = -0.4; g.add(mo);
    const zzz = [0, 1, 2].map(i => { const z = decal(g, paint(96, 96, x => text(x, 'z', 48, 76, 92, '#2f7f92', 'center')), 0.5, 0.5); return z; });
    let flow = 0;
    return { g, view: [0.15, 0.6, 9.4, 9.4, -0.04, 0.1], enter() { flow = 0; }, tick(t, dt) {
      const c = t % 10, hold = c > 3.4 && c < 7.4, k = ease((c - 3.2) / 0.4) * (1 - ease((c - 7.2) / 0.4)); if (!hold) flow += dt * (1 - k);
      cl0.tint(k); cl0.position.x = 0.1 + Math.sin(t * 0.7) * 0.16; cl0.rotation.z = Math.sin(t * 34) * 0.018 * k; cl0.face.forEach(e => { e.scale.y = mix(1, -0.45, k); });
      fly.forEach(f => {
        const p = frac(flow * 0.22 + f.o), y = mix(-0.6, 2.7, p); f.m.position.set(f.x * mix(0.9, 0.62, p) + Math.sin(t * 2 + f.o * 20) * 0.05, y + Math.sin(t * 2.4 + f.o * 9) * 0.07 * k, 0.55 - p * 0.5);
        f.m.rotation.set(0, Math.sin(flow * 1.5 + f.o * 12) * 0.5, Math.sin(t * 1.5 + f.o * 8) * 0.08); f.m.scale.setScalar(ease(p / 0.1) * (1 - ease((p - 0.82) / 0.12)));
      });
      wait.say(`限流，歇 ${Math.max(1, Math.ceil((7.4 - c) * 2.3))} 秒`); wait.scale.setScalar(Math.max(0.001, hold ? pop((c - 3.4) / 0.4) : 1 - ease((c - 7.4) / 0.15) > 0 && c < 7.6 && c > 7.3 ? 1 - ease((c - 7.4) / 0.15) : 0.001));
      good.scale.setScalar(Math.max(0.001, c > 7.7 ? pop((c - 7.7) / 0.35) * (1 - ease((c - 9.1) / 0.3)) : 0));
      const nap = k; mo.position.y = FLOOR + (1 - nap) * hopPose(mo, frac(t * 1.2), 0.3, 0.98); if (nap > 0.5) { const b = Math.sin(t * 1.8) * 0.03; mo.scale.set(1.02 + b, 0.92 - b, 1.02 + b); }
      zzz.forEach((z, i) => { const p = frac(t * 0.4 + i / 3); z.position.set(3.15 + p * 0.65, FLOOR + 1.95 + p * 1.5, 1.5); z.scale.setScalar(Math.max(0.001, nap * (0.5 + p * 0.8) * (1 - ease((p - 0.75) / 0.25)))); });
    } };
  },

  function clean() { // 清：踩一下「清理缓存」，灰尘精灵就跑了
    const APPS = [['微', '#22b573'], ['Q', '#3a9df2'], ['红', '#f0525f'], ['盘', '#5b7cf0'], ['抖', '#1d3038'], ['书', '#e6475a']];
    const at = i => [i % 2 ? 0.92 : -0.92, 1.95 - Math.floor(i / 2) * 2.1];
    const g = new THREE.Group(), ph = phone((x, W, H) => { const bg = x.createLinearGradient(0, 0, W, H); bg.addColorStop(0, '#fff4f7'); bg.addColorStop(1, '#ffdbe4'); x.fillStyle = bg; x.fillRect(0, 0, W, H); }, 4.2, 7.1); ph.position.set(0, 0.6, 0); g.add(ph);
    const apps = APPS.map(([ch, c], i) => {
      const [x, y] = at(i), a = new THREE.Group(); a.position.set(x, y + 0.5, 0.34); ph.add(a); add(a, rbox(1.2, 1.2, 1, 0.34, 7), clay(c, 0.45)).scale.z = 0.26;
      decal(a, paint(128, 128, X => { X.font = `700 76px ${FONT}`; X.fillStyle = '#fff'; X.textAlign = 'center'; X.textBaseline = 'middle'; X.fillText(ch, 64, 70); }), 1.1, 1.1, 0, 0, 0.15);
      const bits = [0, 1, 2].map(n => { const d = dust(0.25 + n * 0.05); d.home = V(x + (i % 2 ? 1 : -1) * (0.55 + n * 0.36), y + 0.95 - n * 0.42 + (n === 1 ? 0.3 : 0), 0.75 + n * 0.1); ph.add(d); return d; });
      return { a, x, y, bits };
    });
    const btn = new THREE.Group(), face = add(btn, rbox(2.1, 0.66, 1, 0.32, 7), clay('#ff8ea9', 0.4)); face.scale.z = 0.34; ph.add(btn);
    const lab = decal(btn, paint(420, 132, x => text(x, '清理缓存', 210, 92, 80, '#3b0f1c', 'center')), 2.1, 0.66, 0, 0, 0.18);
    const mo = mochi(); ph.add(mo); const S = 0.56, T = 2.1, N = APPS.length;
    return { g, view: [0, 0.6, 8.2, 8.6, -0.16, 0.06], tick(t) {
      const c = t % (N * T + 1.6), i = Math.min(N - 1, Math.floor(c / T)), live = c < N * T, p = live ? frac(c / T) : 1, a = apps[i], from = i ? apps[i - 1] : { x: -2.9, y: -2.3 };
      const by = a.y - 0.45, down = live && p > 0.46 && p < 0.64 ? Math.sin((p - 0.46) / 0.18 * Math.PI) : 0, k = ease(p / 0.46);
      btn.position.set(a.x, by, 0.62); btn.scale.setScalar(Math.max(0.001, live ? pop(p / 0.2) * (1 - ease((p - 0.86) / 0.1)) : 0)); face.scale.z = 0.34 * (1 - down * 0.4); lab.position.z = 0.18 - down * 0.06;
      const top = y => y - 0.02; mo.position.set(mix(from.x, a.x, k), mix(top(from.y), top(a.y), k) + Math.sin(k * Math.PI) * 1.15 - down * 0.08 + (live ? 0 : Math.abs(Math.sin(t * 5)) * 0.25), 1.0);
      mo.scale.set(S * (1 + down * 0.16), S * (1 - down * 0.22), S * (1 + down * 0.16)); mo.rotation.y = (a.x - from.x) * 0.14 * (1 - k);
      apps.forEach((o, n) => {
        const left = n > i || (n === i && live), away = n === i && live ? cl((p - 0.52) / 0.36) : left ? 0 : 1, hit = n === i ? down : 0; o.a.scale.set(1 + hit * 0.05, 1 - hit * 0.07, 1);
        const back = live ? 1 : ease((c - N * T - 1.2) / 0.4);
        o.bits.forEach((d, q) => { const e = ease(away), s = live ? 1 - ease((away - 0.35) / 0.6) : back; d.position.set(d.home.x + Math.sign(d.home.x) * e * (live ? 1.5 : 0) + Math.sin(t * 2 + q + n) * 0.04, d.home.y + (live ? e * (0.9 + q * 0.5) : 0) + Math.sin(t * 2.6 + q * 2) * 0.05, d.home.z + (live ? e * 0.7 : 0)); d.rotation.z = Math.sin(t * 3 + q) * 0.15 + (live ? e * 2 : 0); d.scale.setScalar(Math.max(0.001, s)); });
      });
    } };
  },

  function done() { // 收工：抱着轻下来的手机
    const g = new THREE.Group(), ph = phone(drawLight, 2.7, 5.1); g.add(ph); const mo = mochi(); mo.scale.setScalar(1.7); g.add(mo);
    const hand = [[-1.36, -0.95], [-1.3, -0.05]].map(([x, y]) => { const h = add(ph, ball(0.36), clay('#fff4ec', 0.5), x, y, 0.3); h.scale.set(1.05, 0.8, 0.8); return h; }); mo.arms.forEach(a => { a.visible = false; });
    const crate = (x, y, z, s, r, label) => { const b = new THREE.Group(); b.position.set(x, y, z); b.rotation.y = r; add(b, rbox(2 * s, 1.35 * s, 1.6 * s, 0.1), clay('#e9b98a', 0.85)); add(b, rbox(0.42 * s, 1.37 * s, 1.62 * s, 0.03), clay('#f7dfc0', 0.75)); if (label) { const l = pill(b, label, { h: 0.42 * s }); l.position.set(0, -0.16 * s, 0.84 * s); } g.add(b); return b; };
    crate(3.45, FLOOR + 0.68, -1.4, 1, -0.3, '照片'); crate(3.3, FLOOR + 1.93, -1.45, 0.86, -0.05, '视频'); crate(-3.75, FLOOR + 0.61, -1.8, 0.9, 0.35);
    const hs = new THREE.Shape(); hs.moveTo(0, -0.5); hs.bezierCurveTo(-0.75, 0.02, -0.5, 0.55, 0, 0.22); hs.bezierCurveTo(0.5, 0.55, 0.75, 0.02, 0, -0.5);
    const hg = new THREE.ExtrudeGeometry(hs, { depth: 0.12, bevelEnabled: true, bevelSize: 0.09, bevelThickness: 0.09, bevelSegments: 5, curveSegments: 18 }); hg.center();
    const hearts = [0, 1, 2, 3].map(i => ({ m: add(g, hg, clay(i % 2 ? '#ffb1c2' : '#ff7d9c', 0.45)), o: i / 4, x: [-0.7, 0.9, -1.9, 1.9][i] }));
    return { g, view: [0.05, 0.1, 9.2, 8.8, 0, 0.12], tick(t) {
      const k = frac(t * 0.8), up = hopPose(mo, k, 0.3, 1.7); mo.position.set(-1.0, FLOOR + up, 0); mo.rotation.set(0, 0.18, 0);
      ph.position.set(1.25, FLOOR + 2.72 + up * 0.9, 0.75); ph.rotation.set(0, -0.28, -0.13 + Math.sin(t * 1.6) * 0.03);
      hearts.forEach(h => { const p = frac(t * 0.28 + h.o); h.m.position.set(h.x + Math.sin(t * 1.4 + h.o * 9) * 0.22, mix(0.6, 4.4, p), 0.6); h.m.rotation.y = Math.sin(t * 1.5 + h.o * 8) * 0.5; h.m.scale.setScalar(Math.max(0.001, 0.62 * ease(p / 0.15) * (1 - ease((p - 0.75) / 0.25)))); });
    } };
  }
];

/* ---------- 灯光、地面 ---------- */
const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(26, 1, 1, 120), root = new THREE.Group(); scene.add(root);
{
  const env = new THREE.Scene(), sky = paint(8, 256, (x, w, h) => { const l = x.createLinearGradient(0, 0, 0, h); l.addColorStop(0, '#ffffff'); l.addColorStop(0.45, '#e3f6fa'); l.addColorStop(0.62, '#f4e6ea'); l.addColorStop(1, '#b9d9e1'); x.fillStyle = l; x.fillRect(0, 0, w, h); });
  env.add(new THREE.Mesh(new THREE.SphereGeometry(30, 32, 24), new THREE.MeshBasicMaterial({ map: sky, color: 0xc4c4c4, side: THREE.BackSide })));
  const lamp = (x, y, z, w, h) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide })); m.material.color.multiplyScalar(1.9); m.position.set(x, y, z); m.lookAt(0, 0, 0); env.add(m); };
  lamp(-9, 10, 9, 8, 8); lamp(12, 6, 4, 4, 10);
  const pm = new THREE.PMREMGenerator(R); scene.environment = pm.fromScene(env, 0.03).texture; pm.dispose();
}
const key = new THREE.DirectionalLight(0xfff4ea, 0.92); key.position.set(-5, 11, 9); key.castShadow = true; key.shadow.mapSize.set(1536, 1536);
Object.assign(key.shadow.camera, { left: -8, right: 8, top: 8, bottom: -8, near: 1, far: 34 }); key.shadow.bias = -0.0004; key.shadow.normalBias = 0.035; scene.add(key);
const rim = new THREE.DirectionalLight(0xffa9c0, 0.45); rim.position.set(8, 4, -6); scene.add(rim);
const ground = new THREE.Mesh(new THREE.PlaneGeometry(60, 60), new THREE.ShadowMaterial({ color: 0x0d3d4c, opacity: 0.16 })); ground.rotation.x = -Math.PI / 2; ground.position.y = FLOOR; ground.receiveShadow = true; scene.add(ground);

/* ---------- 换幕、渲染 ---------- */
const made = []; // 用到才搭，搭好就留着
const act = i => made[i] || (made[i] = (() => { const a = acts[i](); a.g.visible = false; root.add(a.g); return a; })());
const mouse = { x: 0, y: 0, sx: 0, sy: 0 };
let cur = -1, want = +host.dataset.scene || 0, swap = 1, t = 0, last = 0, raf = 0, seen = true, held = false, aspect = 1, dpr = Math.min(window.devicePixelRatio || 1, 2), slow = 0, count = 0;
function look(a) {
  const [x, y, w, h, yaw, pitch] = a.view, T = 2 * Math.tan(cam.fov * Math.PI / 360), d = Math.max(h / T, w / (T * aspect)), A = yaw + mouse.sx * 0.1, B = pitch - mouse.sy * 0.05;
  cam.position.set(x + Math.sin(A) * Math.cos(B) * d, y + Math.sin(B) * d, Math.cos(A) * Math.cos(B) * d); cam.lookAt(x, y, 0);
}
function enter(i) { if (made[cur]) made[cur].g.visible = false; cur = i; t = 0; const a = act(i); a.g.visible = true; if (a.enter) a.enter(); host.dataset.scene = i; }
function frame(now) {
  raf = 0; if (!seen || document.hidden || (held && want === cur && swap >= 1)) return; // 按了暂停也照样换幕，换完再停
  const gap = now - last, dt = cl(gap / 1000, 0, 0.1); if (gap > 30 && gap < 75) slow++; last = now; // 间隔更长的多半是浏览器自己在限速，不算
  if (++count === 90) { if (slow > 45 && dpr > 1) { dpr = Math.max(1, dpr * 0.7); size(); } else if (slow > 60) { R.shadowMap.enabled = false; key.castShadow = false; } slow = count = 0; } // 慢的电脑：先降清晰度，再关影子
  if (want !== cur && swap >= 1) swap = cur < 0 ? 0.42 : 0; // 换幕：先缩下去，换人，再弹出来
  if (swap < 1) { const was = swap; swap = Math.min(1, swap + dt / 0.75); if (was < 0.34 && swap >= 0.34 && want !== cur) enter(want); if (cur < 0) enter(want); }
  t += dt; mouse.sx += (mouse.x - mouse.sx) * 0.06; mouse.sy += (mouse.y - mouse.sy) * 0.06;
  const k = swap < 0.34 ? 1 - ease(swap / 0.34) : pop((swap - 0.34) / 0.66); root.scale.setScalar(Math.max(0.001, k)); root.position.y = FLOOR * (1 - k);
  act(cur).tick(t, dt); look(act(cur)); R.render(scene, cam);
  if (!host.classList.contains('on')) host.classList.add('on');
  raf = requestAnimationFrame(frame);
}
// 定格在某一幕的某个时刻：用来导出静态图（assets/stage/*.webp）
const STILL = [1.55, 2.3, 4.2, 6.1, 5.2, 5.4, 1.2];
function still(i, at = STILL[i]) { enter(i); root.scale.setScalar(1); root.position.y = 0; const a = act(i); for (let s = 0; s < at; s += 0.05) a.tick(s, 0.05); mouse.sx = mouse.sy = 0; look(a); R.render(scene, cam); host.classList.add('on'); }
function run() { if (!raf && seen && !document.hidden && !(held && want === cur && swap >= 1)) { raf = requestAnimationFrame(n => { last = n; frame(n); }); } }
function size() {
  const w = host.clientWidth, h = host.clientHeight; if (!w || !h) return;
  aspect = w / h; cam.aspect = aspect; cam.updateProjectionMatrix(); R.setPixelRatio(dpr); R.setSize(w, h, false);
}
new ResizeObserver(size).observe(host); size();
new IntersectionObserver(([e]) => { seen = e.isIntersecting; run(); }).observe(host);
document.addEventListener('visibilitychange', run);
addEventListener('pointermove', e => { mouse.x = e.clientX / innerWidth * 2 - 1; mouse.y = e.clientY / innerHeight * 2 - 1; }, { passive: true });
canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); host.classList.remove('on'); });

calm.addEventListener('change', () => window.mochiStage.hold(calm.matches)); // 中途打开「减少动画」：停在当前这一幕
window.mochiStage = { hold(on) { held = !!on; run(); }, show(i) { want = cl(i | 0, 0, acts.length - 1); run(); const n = want + 1; if (n < acts.length && !made[n]) (window.requestIdleCallback || setTimeout)(() => act(n)); }, still };
run();
}
})();
