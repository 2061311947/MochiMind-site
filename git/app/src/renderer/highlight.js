// MochiGit · Author: LiuZeen
// 代码上色：不求像编辑器那么准，注释、字符串、关键字、数字、函数名分得清就行。没有外部依赖，一次扫完整个文件。
// MochiGit.highlightLines(文字, 文件名) → 每行一段 HTML（已经转义）；认不出是什么语言时返回 null
(function () {
  'use strict';
  const MochiGit = window.MochiGit;
  const { esc } = MochiGit;
  const MAX = 600 * 1024;

  const words = (s) => new Set(s.trim().split(/\s+/));
  const C_COMMON = 'if else for while do switch case default break continue return goto struct enum union const static void true false null new delete try catch finally throw this super class public private protected import export package interface extends implements abstract final';
  const KEY = {
    js: words(`${C_COMMON} let var function async await yield of in instanceof typeof from as get set type namespace declare readonly keyof infer satisfies undefined NaN debugger with is`),
    c: words(`${C_COMMON} int char float double long short unsigned signed bool auto register extern inline volatile sizeof typedef template typename namespace using virtual override nullptr constexpr noexcept operator friend explicit mutable size_t uint8_t uint16_t uint32_t uint64_t int8_t int16_t int32_t int64_t`),
    java: words(`${C_COMMON} int long double float boolean byte char short throws synchronized transient volatile instanceof var record sealed permits fun val when object companion data override open internal suspend lateinit by is as in out reified inline string decimal foreach using namespace get set async await readonly ref params partial virtual delegate event lock out where select`),
    go: words('break case chan const continue default defer else fallthrough for func go goto if import interface map package range return select struct switch type var true false nil iota string int int8 int16 int32 int64 uint uint8 uint16 uint32 uint64 float32 float64 bool byte rune error any make len cap append copy delete new panic recover'),
    rust: words('as async await break const continue crate dyn else enum extern false fn for if impl in let loop match mod move mut pub ref return self Self static struct super trait true type unsafe use where while i8 i16 i32 i64 i128 isize u8 u16 u32 u64 u128 usize f32 f64 bool char str String Vec Option Result Some None Ok Err Box macro_rules'),
    swift: words(`${C_COMMON} func let var guard defer in is as nil init deinit self Self extension protocol where mutating override weak unowned some any async await throws rethrows inout typealias associatedtype fileprivate open repeat`),
    py: words('and as assert async await break class continue def del elif else except finally for from global if import in is lambda nonlocal not or pass raise return try while with yield True False None self match case print'),
    rb: words('alias and begin break case class def defined? do else elsif end ensure false for if in module next nil not or redo rescue retry return self super then true undef unless until when while yield require require_relative attr_accessor attr_reader attr_writer puts'),
    sh: words('if then else elif fi for while until do done case esac function return in select time export local readonly declare set unset source alias echo cd exit shift trap eval exec true false param begin process end foreach switch try catch finally throw'),
    php: words(`${C_COMMON} function echo print array as fn foreach endforeach endif namespace use trait yield match elseif include require require_once include_once global isset unset empty instanceof insteadof self parent int string bool float mixed`),
    lua: words('and break do else elseif end false for function goto if in local nil not or repeat return then true until while'),
    sql: words('select from where and or not in is null insert into values update set delete create table drop alter add column index view primary key foreign references unique default check constraint join left right inner outer full on group by order having limit offset distinct as union all exists between like case when then else end begin commit rollback with recursive int integer text varchar char boolean date timestamp numeric real serial bigint'),
    conf: words('true false yes no on off null'),
    docker: words('FROM RUN CMD LABEL MAINTAINER EXPOSE ENV ADD COPY ENTRYPOINT VOLUME USER WORKDIR ARG ONBUILD STOPSIGNAL HEALTHCHECK SHELL AS'),
  };

  // 每种语言：注释和字符串长什么样。多行的（/* */、反引号、三引号）也在这里
  const S2 = '"(?:\\\\[\\s\\S]|[^"\\\\\\n])*"?';
  const S1 = "'(?:\\\\[\\s\\S]|[^'\\\\\\n])*'?";
  const BT = '`(?:\\\\[\\s\\S]|[^`\\\\])*`?';
  const SLASH = '\\/\\/[^\\n]*|\\/\\*[\\s\\S]*?(?:\\*\\/|(?![\\s\\S]))';
  const HASH = '(?<![\\w$&"\'])#[^\\n]*';
  const L = {
    js: { c: SLASH, s: `${BT}|${S2}|${S1}`, k: 'js' },
    c: { c: SLASH, s: `${S2}|${S1}`, k: 'c', pre: /^[ \t]*#\s*\w+[^\n]*/ },
    java: { c: SLASH, s: `"""[\\s\\S]*?(?:"""|(?![\\s\\S]))|${S2}|${S1}`, k: 'java', at: true },
    go: { c: SLASH, s: `\`[^\`]*\`?|${S2}|${S1}`, k: 'go' },
    rust: { c: SLASH, s: `r#*"[\\s\\S]*?"#*|${S2}|'(?:\\\\.|[^'\\\\\\n])'`, k: 'rust' },
    swift: { c: SLASH, s: `"""[\\s\\S]*?(?:"""|(?![\\s\\S]))|${S2}`, k: 'swift', at: true },
    php: { c: `${SLASH}|${HASH}`, s: `${S2}|${S1}`, k: 'php', vars: true },
    py: { c: HASH, s: `(?:[rbfuRBFU]{0,2})(?:"""[\\s\\S]*?(?:"""|(?![\\s\\S]))|'''[\\s\\S]*?(?:'''|(?![\\s\\S]))|${S2}|${S1})`, k: 'py', at: true },
    rb: { c: HASH, s: `${S2}|${S1}`, k: 'rb' },
    sh: { c: `<#[\\s\\S]*?(?:#>|(?![\\s\\S]))|${HASH}`, s: `${S2}|'[^']*'?`, k: 'sh', vars: true },
    lua: { c: '--\\[\\[[\\s\\S]*?(?:\\]\\]|(?![\\s\\S]))|--[^\\n]*', s: `\\[\\[[\\s\\S]*?(?:\\]\\]|(?![\\s\\S]))|${S2}|${S1}`, k: 'lua' },
    sql: { c: `--[^\\n]*|\\/\\*[\\s\\S]*?(?:\\*\\/|(?![\\s\\S]))`, s: `${S1}|${S2}`, k: 'sql', nocase: true },
    conf: { c: `${HASH}|^[ \\t]*;[^\\n]*`, s: `${S2}|${S1}`, k: 'conf', prop: /[A-Za-z_][\w.\-/]*(?=\s*[:=])/ },
    docker: { c: HASH, s: `${S2}|${S1}`, k: 'docker', vars: true },
    json: { c: SLASH, s: S2, k: 'conf', json: true },
    css: { c: '\\/\\*[\\s\\S]*?(?:\\*\\/|(?![\\s\\S]))|(?<!:)\\/\\/[^\\n]*', s: `${S2}|${S1}`, k: 'conf', css: true },
    xml: { xml: true },
    md: { md: true },
  };
  const EXT = {
    js: 'js mjs cjs jsx ts tsx mts cts', c: 'c h cc cpp cxx hpp hh m mm ino cu cuh glsl hlsl metal zig', java: 'java kt kts cs scala groovy gradle dart', go: 'go', rust: 'rs', swift: 'swift', php: 'php', py: 'py pyi pyx ipynb', rb: 'rb rake gemspec',
    sh: 'sh bash zsh fish ps1 psm1 bat cmd', lua: 'lua', sql: 'sql', conf: 'yaml yml toml ini cfg conf env properties editorconfig gitattributes gitignore lock tf hcl r jl pl cmake nix', json: 'json jsonc json5 webmanifest geojson', css: 'css scss less sass', xml: 'html htm xml svg vue svelte xaml plist csproj props targets xhtml jsp ejs', md: 'md markdown mdx rst',
  };
  const BY_EXT = {};
  for (const [lang, list] of Object.entries(EXT)) for (const e of list.split(' ')) BY_EXT[e] = lang;
  const BY_NAME = [[/^dockerfile/i, 'docker'], [/^(gnu)?makefile$/i, 'sh'], [/^cmakelists\.txt$/i, 'conf'], [/^\.(bash|zsh)?(rc|profile)$/i, 'sh'], [/^(gemfile|rakefile|podfile)$/i, 'rb'], [/^\.(git|npm|eslint|prettier|docker)?ignore$/i, 'conf'], [/^\.env/i, 'conf']];

  MochiGit.langOf = function (name) {
    const base = String(name || '').split('/').pop();
    const hit = BY_NAME.find(([re]) => re.test(base));
    return hit ? hit[1] : BY_EXT[(/\.([^.]+)$/.exec(base) || [])[1] ? /\.([^.]+)$/.exec(base)[1].toLowerCase() : ''] || '';
  };

  // 把一个个带颜色的片段拼成一行一行：跨行的片段在每行各自包一次
  function writer() {
    const lines = [''];
    return {
      lines,
      put(text, cls) {
        const parts = text.split('\n');
        parts.forEach((p, i) => {
          if (i) lines.push('');
          if (p) lines[lines.length - 1] += cls ? `<b class="h-${cls}">${esc(p)}</b>` : esc(p);
        });
      },
    };
  }

  const cached = {};
  function scanner(lang) {
    if (cached[lang]) return cached[lang];
    const g = L[lang];
    const parts = [`(?<com>${g.c})`, `(?<str>${g.s})`];
    if (g.pre) parts.push(`(?<pre>${g.pre.source})`);
    if (g.css) parts.push('(?<hex>#[0-9a-fA-F]{3,8}\\b)', '(?<rule>@[\\w-]+)', '(?<prop>--?[A-Za-z][\\w-]*|[A-Za-z-]+(?=\\s*:[^:]))');
    if (g.prop) parts.push(`(?<prop>${g.prop.source})`);
    if (g.at) parts.push('(?<rule>@[A-Za-z_][\\w.]*)');
    if (g.vars) parts.push('(?<vari>\\$(?:\\{[^}\\n]*\\}|[A-Za-z_]\\w*|[?@#*!$0-9-]))');
    parts.push('(?<num>\\b(?:0[xXbBoO][\\da-fA-F_]+|\\d[\\d_]*(?:\\.\\d+)?(?:[eE][+-]?\\d+)?)[A-Za-z%]*\\b)', '(?<word>[A-Za-z_$][\\w$]*[?!]?)');
    return (cached[lang] = new RegExp(parts.join('|'), 'gm'));
  }

  function general(text, lang) {
    const g = L[lang];
    const keys = KEY[g.k];
    const re = scanner(lang);
    const w = writer();
    let at = 0;
    re.lastIndex = 0;
    for (let m = re.exec(text); m; m = re.exec(text)) {
      if (m[0] === '') {
        re.lastIndex++;
        continue;
      }
      if (m.index > at) w.put(text.slice(at, m.index));
      at = m.index + m[0].length;
      const t = m.groups;
      if (t.com !== undefined) w.put(m[0], 'com');
      else if (t.str !== undefined) w.put(m[0], g.json && /^\s*:/.test(text.slice(at, at + 40)) ? 'prop' : 'str');
      else if (t.pre !== undefined || t.rule !== undefined) w.put(m[0], 'key');
      else if (t.hex !== undefined || t.num !== undefined) w.put(m[0], 'num');
      else if (t.prop !== undefined) w.put(m[0], 'prop');
      else if (t.vari !== undefined) w.put(m[0], 'prop');
      else {
        const word = m[0];
        if (keys.has(g.nocase ? word.toLowerCase() : word)) w.put(word, 'key');
        else if (!g.css && text[at] === '(' && lang !== 'conf' && lang !== 'json') w.put(word, 'fn');
        else if (/^[A-Z][A-Za-z0-9]*[a-z][A-Za-z0-9]*$/.test(word) && lang !== 'conf' && lang !== 'json') w.put(word, 'typ');
        else w.put(word);
      }
    }
    w.put(text.slice(at));
    return w.lines;
  }

  // HTML / XML：标签、属性、注释；<script> 和 <style> 里面的按各自的语言
  function xml(text) {
    const w = writer();
    const re = /(<!--[\s\S]*?(?:-->|$))|(<\/?)([A-Za-z][\w:.-]*)|(\/?>)|([\w:@.#-]+)(\s*=\s*)("[^"]*"?|'[^']*'?|[^\s>"']+)?/g;
    let at = 0;
    let inTag = '';
    const plain = (s) => w.put(s);
    for (let m = re.exec(text); m; m = re.exec(text)) {
      if (!inTag && !m[1] && !m[2]) continue; // 标签外面的文字
      if (m.index > at) plain(text.slice(at, m.index));
      at = re.lastIndex;
      if (m[1]) w.put(m[0], 'com');
      else if (m[2]) {
        w.put(m[2]);
        w.put(m[3], 'key');
        inTag = (m[2] === '</' ? '/' : '') + m[3].toLowerCase();
      } else if (m[4]) {
        w.put(m[4]);
        const inner = m[4] === '>' && (inTag === 'script' || inTag === 'style') ? inTag : '';
        inTag = '';
        if (inner) {
          const end = text.toLowerCase().indexOf(`</${inner}`, at);
          const body = text.slice(at, end < 0 ? text.length : end);
          general(body, inner === 'script' ? 'js' : 'css').forEach((html, i) => {
            if (i) w.lines.push('');
            w.lines[w.lines.length - 1] += html;
          });
          at = re.lastIndex = end < 0 ? text.length : end;
        }
      } else {
        w.put(m[5], 'prop');
        w.put(m[6]);
        if (m[7]) w.put(m[7], 'str');
      }
    }
    w.put(text.slice(at));
    return w.lines;
  }

  function markdown(text) {
    let fence = '';
    return text.split('\n').map((line) => {
      const f = /^\s*(```+|~~~+)/.exec(line);
      if (f && (!fence || line.trim().startsWith(fence))) {
        fence = fence ? '' : f[1];
        return `<b class="h-com">${esc(line)}</b>`;
      }
      if (fence) return `<b class="h-str">${esc(line)}</b>`;
      if (/^#{1,6}\s/.test(line)) return `<b class="h-key">${esc(line)}</b>`;
      if (/^\s*>/.test(line)) return `<b class="h-com">${esc(line)}</b>`;
      return esc(line).replace(/(`+[^`]+`+)/g, '<b class="h-str">$1</b>').replace(/(\[[^\]]*\])(\([^)]*\))/g, '<b class="h-fn">$1</b><b class="h-com">$2</b>');
    });
  }

  MochiGit.highlightLines = function (text, name) {
    const lang = MochiGit.langOf(name);
    if (!lang || text.length > MAX) return null;
    try {
      const g = L[lang];
      const lines = g.xml ? xml(text) : g.md ? markdown(text) : general(text, lang);
      return lines.length === text.split('\n').length ? lines : null; // 行数对不上宁可不上色
    } catch {
      return null;
    }
  };
})();
