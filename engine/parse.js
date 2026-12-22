// Parsers. Pure functions with no dependencies, shared by the web app and the command-line scanner.

const SKIP = /(^|\/)(node_modules|\.git|\.terraform|dist|build|coverage|__pycache__|\.venv|venv|vendor)\/|\.min\.js$|(^|\/)(package-lock\.json|yarn\.lock|pnpm-lock\.yaml)$/;
const TEXT = /\.(json|tf|tfvars|tfstate|hcl|tftpl|tpl|js|mjs|cjs|jsx|ts|tsx|py|html?|vue|svelte|log|txt|csv|ndjson|jsonl|md|ya?ml|toml|mmd|mermaid|puml|plantuml|drawio|env|svg)$/i;
export const isIgnored = p => SKIP.test(p);
export const isReadable = p => TEXT.test(p) || /(^|\/)\.env(\.|$)/.test(p);
export const isTest = p => /(^|\/)(tests?|__tests__|spec|e2e|fixtures)\/|\.(test|spec)\.[a-z]+$|(^|\/)test_[^/]+\.py$/i.test(p);

export function lineAt(text, index) {
  let n = 1;
  for (let i = text.indexOf('\n'); i !== -1 && i < index; i = text.indexOf('\n', i + 1)) n++;
  return n;
}

// Blank out comments but keep every offset, so line numbers stay correct.
export function stripComments(text, lang) {
  const out = text.split('');
  const blank = (a, b) => { for (let i = a; i < b; i++) if (out[i] !== '\n') out[i] = ' '; };
  let i = 0;
  while (i < text.length) {
    const c = text[i], two = text.substr(i, 2);
    if (lang === 'py' && (text.substr(i, 3) === '"""' || text.substr(i, 3) === "'''")) {
      const q = text.substr(i, 3), e = text.indexOf(q, i + 3), end = e < 0 ? text.length : e + 3;
      // Only docstrings (statement position) are comments; assigned strings stay.
      if (/(^|\n)[ \t]*$/.test(text.slice(Math.max(0, i - 80), i))) blank(i, end);
      i = end; continue;
    }
    if (c === '"' || c === "'" || (c === '`' && lang === 'js')) {
      let j = i + 1;
      while (j < text.length && text[j] !== c) {
        if (text[j] === '\\') j++;
        else if (text[j] === '\n' && c !== '`') break;
        j++;
      }
      i = j + 1; continue;
    }
    if ((lang !== 'js' && c === '#') || (lang !== 'py' && two === '//')) {
      let e = text.indexOf('\n', i); if (e < 0) e = text.length;
      blank(i, e); i = e; continue;
    }
    if (lang !== 'py' && two === '/*') {
      const e = text.indexOf('*/', i + 2), end = e < 0 ? text.length : e + 2;
      blank(i, end); i = end; continue;
    }
    i++;
  }
  return out.join('');
}

/* ---------- Terraform (HCL) ---------- */
export function parseHcl(src) {
  const t = stripComments(src, 'hcl');
  let i = 0;
  const ws = () => { while (i < t.length && /[\s,]/.test(t[i])) i++; };
  const skipString = () => {
    i++;
    while (i < t.length && t[i] !== '"') {
      if (t[i] === '\\') i += 2;
      else if (t[i] === '$' && t[i + 1] === '{') { i += 2; let d = 1; while (i < t.length && d) { if (t[i] === '"') { skipString(); continue; } if (t[i] === '{') d++; if (t[i] === '}') d--; i++; } }
      else i++;
    }
    i++;
  };
  const value = () => {
    const s = i; let d = 0;
    while (i < t.length) {
      const c = t[i];
      if (c === '"') { skipString(); continue; }
      if (c === '<' && /^<<-?[A-Za-z_]+/.test(t.slice(i, i + 40))) {
        const tag = t.slice(i).match(/^<<-?([A-Za-z_]+)/)[1];
        const m = new RegExp('\\n[ \\t]*' + tag + '[ \\t]*(?=\\n|$)').exec(t.slice(i));
        i = m ? i + m.index + m[0].length : t.length; continue;
      }
      if ('{[('.includes(c)) d++;
      if ('}])'.includes(c)) { if (!d) break; d--; }
      if (c === '\n' && !d) break;
      i++;
    }
    return t.slice(s, i).trim();
  };
  const body = top => {
    const node = { attrs: {}, blocks: [], attrLines: {} };
    while (i < t.length) {
      ws();
      if (i >= t.length) break;
      if (t[i] === '}') { i++; if (!top) break; continue; }
      const at = i, m = /^[A-Za-z_][\w-]*|^"[^"\n]*"/.exec(t.slice(i, i + 200));
      if (!m) { i++; continue; }
      const name = m[0].replace(/"/g, ''); i += m[0].length;
      const labels = [];
      for (;;) {
        while (t[i] === ' ' || t[i] === '\t') i++;
        const l = /^"([^"\n]*)"|^[A-Za-z_][\w-]*/.exec(t.slice(i, i + 200));
        if (!l) break;
        labels.push(l[1] ?? l[0]); i += l[0].length;
      }
      if (t[i] === '=' && t[i + 1] !== '=') { i++; while (t[i] === ' ' || t[i] === '\t') i++; node.attrs[name] = value(); node.attrLines[name] = lineAt(t, at); }
      else if (t[i] === '{') { i++; const b = body(false); let type = name, ls = labels; if (name === 'dynamic') { type = labels[0]; ls = []; const c = b.blocks.find(x => x.type === 'content'); if (c) { Object.assign(b.attrs, c.attrs); b.blocks.push(...c.blocks); } } node.blocks.push({ type, labels: ls, line: lineAt(t, at), start: at, end: i, ...b }); }
      else i++;
    }
    return node;
  };
  return body(true).blocks;
}
export const unquote = v => v == null ? v : v.replace(/^"([\s\S]*)"$/, '$1');
export const sub = (b, ...path) => path.reduce((n, p) => n && n.blocks.find(x => x.type === p), b);

/* ---------- Contact flows ---------- */
export function parseFlow(path, text) {
  let j, templated = false;
  try { j = JSON.parse(text); } catch {
    if (!/"Actions"\s*:/.test(text)) return null;
    try { j = JSON.parse(text.replace(/([:[,]\s*)\$\{[^}]*\}/g, '$1"0"').replace(/%\{[^}]*\}/g, '')); templated = true; }
    catch (e) { return { path, text, broken: String(e.message) }; }
  }
  let name = null, type = null;
  const cf = j && (j.ContactFlow || j.ContactFlowModule);
  if (cf && typeof cf.Content === 'string') { name = cf.Name; type = cf.Type || (j.ContactFlowModule ? 'MODULE' : null); try { j = JSON.parse(cf.Content); } catch (e) { return { path, text, broken: String(e.message) }; } }
  if (!j || !Array.isArray(j.Actions)) return null;
  const meta = j.Metadata || {};
  name = name || meta.name || path.split('/').pop().replace(/(\.json)?(\.tftpl|\.tpl)?$/, '');
  type = type || meta.type || (/module/i.test(path) ? 'MODULE' : 'contactFlow');
  const nodes = new Map(), am = meta.ActionMetadata || {};
  for (const a of j.Actions) {
    if (!a || !a.Identifier) continue;
    const tr = a.Transitions || {}, edges = [];
    if (tr.NextAction) edges.push({ to: tr.NextAction, kind: 'next', label: '' });
    for (const c of tr.Conditions || []) edges.push({ to: c.NextAction, kind: 'condition', label: ((c.Condition || {}).Operands || []).join(', ') });
    for (const e of tr.Errors || []) edges.push({ to: e.NextAction, kind: 'error', label: e.ErrorType });
    const at = text.search(new RegExp('\\\\?"Identifier\\\\?"\\s*:\\s*\\\\?"' + a.Identifier.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\\\?"'));
    nodes.set(a.Identifier, {
      id: a.Identifier, type: a.Type || '', params: a.Parameters || {}, edges,
      errors: (tr.Errors || []).map(e => e.ErrorType), conditions: tr.Conditions || [], next: tr.NextAction,
      label: (am[a.Identifier] || {}).friendlyName || (/^[0-9a-f-]{30,}$/i.test(a.Identifier) ? '' : a.Identifier),
      line: at < 0 ? 1 : lineAt(text, at),
    });
  }
  return { path, text, name, type, version: j.Version, start: j.StartAction, nodes, templated, isModule: /module/i.test(type) };
}
export const reach = (flow, from, stop = () => false) => {
  const seen = new Set(), q = [].concat(from);
  while (q.length) {
    const id = q.pop(); if (seen.has(id) || !flow.nodes.has(id)) continue;
    seen.add(id); const n = flow.nodes.get(id);
    for (const e of n.edges) if (!stop(n, e)) q.push(e.to);
  }
  return seen;
};
// Strongly connected components with more than one node (or a self-loop): the cycles in a flow.
export function cycles(flow) {
  const idx = new Map(), low = new Map(), on = new Set(), st = [], out = []; let c = 0;
  const go = id => {
    idx.set(id, c); low.set(id, c++); st.push(id); on.add(id);
    for (const e of flow.nodes.get(id).edges) {
      if (!flow.nodes.has(e.to)) continue;
      if (!idx.has(e.to)) { go(e.to); low.set(id, Math.min(low.get(id), low.get(e.to))); }
      else if (on.has(e.to)) low.set(id, Math.min(low.get(id), idx.get(e.to)));
    }
    if (low.get(id) === idx.get(id)) {
      const s = []; let x; do { x = st.pop(); on.delete(x); s.push(x); } while (x !== id);
      if (s.length > 1 || flow.nodes.get(id).edges.some(e => e.to === id)) out.push(s);
    }
  };
  for (const id of flow.nodes.keys()) if (!idx.has(id)) go(id);
  return out;
}

/* ---------- Logs ---------- */
export function parseLogs(path, text) {
  const flow = [], reports = [], lines = text.split('\n');
  lines.forEach((l, i) => {
    const r = /REPORT RequestId:\s*(\S+)\s+Duration:\s*([\d.]+) ms.*?Memory Size:\s*(\d+) MB\s+Max Memory Used:\s*(\d+) MB(?:.*?Init Duration:\s*([\d.]+) ms)?/.exec(l);
    if (r) { reports.push({ line: i + 1, ms: +r[2], mem: +r[3], used: +r[4], init: r[5] ? +r[5] : 0 }); return; }
    const b = l.indexOf('{');
    if (b >= 0 && l.includes('ContactFlowModuleType')) { try { const o = JSON.parse(l.slice(b, l.lastIndexOf('}') + 1)); flow.push({ line: i + 1, ...o }); } catch { /* partial line */ } }
  });
  return { path, text, lines, flow, reports };
}

/* ---------- Classification ---------- */
export function buildContext(files, config) {
  const ctx = { config, files: [], flows: [], tf: [], lambdas: [], web: [], logs: [], diagrams: [], packages: [], docs: [], brokenFlows: [], ignored: 0, tests: [], unreadable: [] };
  for (const f of files) {
    if (isIgnored(f.path)) { ctx.ignored++; continue; }
    if (!isReadable(f.path) || f.text == null) { ctx.unreadable.push(f.path); continue; }
    const p = f.path, text = f.text.replace(/\r\n/g, '\n').replace(/^\uFEFF/, ''), file = { path: p, text, kind: 'other' };
    ctx.files.push(file);
    if (isTest(p)) { file.kind = 'test'; ctx.tests.push(file); continue; }
    if (/\.(json|tftpl|tpl)$/i.test(p) && /Actions/.test(text) && /StartAction|ContactFlow/.test(text)) {
      const fl = parseFlow(p, text);
      if (fl) { file.kind = 'flow'; (fl.broken ? ctx.brokenFlows : ctx.flows).push(fl); continue; }
    }
    if (/(^|\/)package\.json$/.test(p)) { file.kind = 'package'; try { ctx.packages.push({ ...file, json: JSON.parse(text) }); } catch { /* reported nowhere: not our concern */ } continue; }
    if (/\.tf$/.test(p)) { file.kind = 'terraform'; file.code = stripComments(text, 'hcl'); ctx.tf.push({ ...file, blocks: parseHcl(text) }); continue; }
    if (/\.(mmd|mermaid|puml|plantuml|drawio)$/i.test(p) || (/\.(svg|xml)$/i.test(p) && /arch|diagram/i.test(p))) { file.kind = 'diagram'; ctx.diagrams.push(file); continue; }
    if (/\.(log|ndjson|jsonl)$/i.test(p) || (/\.(txt|csv|json)$/i.test(p) && /REPORT RequestId|ContactFlowModuleType/.test(text))) { file.kind = 'log'; ctx.logs.push(parseLogs(p, text)); continue; }
    if (/\.(js|mjs|cjs|jsx|ts|tsx|py|html?|vue|svelte)$/i.test(p)) {
      const lang = /\.py$/i.test(p) ? 'py' : /\.html?$/i.test(p) ? 'html' : 'js';
      file.lang = lang;
      file.code = lang === 'html' ? text.replace(/<!--[\s\S]*?-->/g, m => m.replace(/[^\n]/g, ' ')) : stripComments(text, lang);
      const handler = /exports\.\w*[hH]andler\s*=|export\s+(const|async function|function)\s+\w*[hH]andler\b|def\s+\w*handler\s*\(/.test(file.code);
      const browser = lang === 'html' || /\.(jsx|tsx|vue|svelte)$/i.test(p) || /\b(document|window|localStorage|sessionStorage)\s*\.|amazon_connect\s*\(|initCCP|connect\.ChatSession/.test(file.code);
      if (handler || (lang === 'py' && /boto3/.test(text)) || (!browser && /@aws-sdk|aws-sdk/.test(text))) { file.kind = 'lambda'; file.handler = handler; ctx.lambdas.push(file); }
      else if (browser) { file.kind = 'web'; ctx.web.push(file); }
      continue;
    }
    if (/\.md$/i.test(p)) { file.kind = 'doc'; ctx.docs.push(file); }
  }
  ctx.blocks = ctx.tf.flatMap(f => f.blocks.map(b => ({ ...b, file: f })));
  ctx.res = (...types) => ctx.blocks.filter(b => b.type === 'resource' && types.includes(b.labels[0]));
  return ctx;
}
