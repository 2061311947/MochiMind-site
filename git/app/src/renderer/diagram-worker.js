// MochiGit · Author: LiuZeen
// 后台线程：把用 Mermaid 写的图变成 SVG。只收「原文 + 配色」，只回「图」或「哪里不对」；碰不到页面，也不上网。由 diagram.js 开和关。
// vendor/mermaid/mermaid.min.js 是 npm 上 mermaid 13.0.0 里的原文件（MIT，许可证在旁边）。
'use strict';
importScripts('vendor/mermaid/mermaid.min.js');
const mermaid = self.mermaid;
for (const k of ['fetch', 'XMLHttpRequest', 'WebSocket', 'EventSource', 'WebTransport', 'importScripts']) self[k] = undefined; // 图是别人写的，画图用不着这些

const FONT = '"Segoe UI", "PingFang SC", "Microsoft YaHei", system-ui, sans-serif';
mermaid.initialize({ startOnLoad: false, securityLevel: 'stricter', fontFamily: FONT, output: { cssVariables: false }, limits: { maxSourceLength: 50000 } });

// 方框加箭头的这些用软件自己的配色；饼图、思维导图这类靠颜色分清谁是谁的，用它自带的一套颜色
const PLAIN = /^(flowchart|graph|sequence|class|state|er\b|entity|requirement|block|c4|architecture|usecase|packet|swimlane)/i;
function styleOf(text, c) {
  let type = '';
  try {
    type = mermaid.detectType(text);
  } catch {
    /* 不认识的，交给 render 去说 */
  }
  if (!PLAIN.test(type)) return { theme: c.dark ? 'dark' : 'default' };
  const box = (n, fill, line) => ({ [n + 'Color']: fill, [n + 'TextColor']: c.text, [n + 'BorderColor']: line });
  return {
    theme: 'base',
    darkMode: c.dark,
    themeVariables: {
      background: c.surface,
      ...box('primary', c.soft, c.brand),
      ...box('secondary', c.muted, c.line),
      ...box('tertiary', c.muted, c.line),
      lineColor: c.dim,
      textColor: c.text,
      edgeLabelBackground: c.surface,
      clusterBkg: c.muted,
      clusterBorder: c.line,
      noteBkgColor: c.note,
      noteTextColor: c.text,
      noteBorderColor: c.line,
    },
  };
}

self.onmessage = async ({ data: { id, text, look } }) => {
  try {
    const r = await mermaid.render('d' + id, text, { config: styleOf(text, look) });
    const [w, h] = [Math.ceil(r.width), Math.ceil(r.height)];
    self.postMessage({ id, svg: r.svg.replace(/(<svg\b[^>]*?) width="100%"/, `$1 width="${w}" height="${h}"`), w, h, type: String(r.diagramType || '') });
  } catch (e) {
    self.postMessage({ id, err: String((e && e.code) || 'ERROR'), line: Number(e && e.line) || 0, msg: String((e && (e.shortMessage || e.message)) || e).split('\n')[0].slice(0, 300) });
  }
};
