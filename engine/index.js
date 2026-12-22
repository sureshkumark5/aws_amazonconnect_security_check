// The scan engine. Same code in the browser and in CI, so both give the same answer.
import { buildContext, isTest } from './parse.js';
import { DATA_AS_OF, REVIEW } from './data.js';
import flow from './rules-flow.js';
import code from './rules-code.js';
import infra from './rules-infra.js';

export const VERSION = '1.0.0';
export const SEV = ['critical', 'high', 'medium', 'low'];
export const WEIGHT = { critical: 10, high: 5, medium: 2, low: 1 };
export const DIMS = {
  security: 'Security', fallback: 'Fallback and default routing', errors: 'Exception handling', stability: 'Stability',
  performance: 'Performance', code: 'Code standards', naming: 'Naming and tags', latest: 'Current AWS approach',
};
export const BASIS = { aws: 'AWS documentation', industry: 'Industry standard', team: 'Team standard', community: 'Community source', secondary: 'Secondary source' };

export const DEFAULTS = {
  acgr: true,
  namePattern: '^[a-z0-9]+(-[a-z0-9]+){3,}$',
  nameExample: '{lob}-{channel}-{purpose}-{env}',
  requiredTags: ['app', 'lob', 'env', 'owner', 'data-classification'],
  phiWords: ['ssn', 'social', 'dob', 'birth', 'member_?id', 'member_?name', 'subscriber', 'mrn', 'diagnos', 'medical', 'first_?name', 'last_?name', 'full_?name', 'email', 'phone', 'address', 'card_?num', 'policy_?num'],
  maxFlowBlocks: 150, lambdaChainSeconds: 20, lambdaP95Ms: 2000,
  disabled: [], accepted: [],
};
export const CONFIG_FILE = 'connect-check.config.json';

const area = id => ({ CF: 'Contact flows', LMB: 'Lambda', TF: 'Terraform', WID: 'Chat widget', DEP: 'End of support', NEW: 'Newer approaches', LOG: 'Logs', NAM: 'Naming', ARC: 'Architecture diagram' }[id.split('-')[0]]);
export const RULES = [...flow, ...code, ...infra].map(([id, dim, sev, basis, title, why, fix, src, check, example]) => ({ id, dim, sev, basis, title, why, fix, src, check, example, area: area(id) }));
export const ruleById = Object.fromEntries(RULES.map(r => [r.id, r]));

// Never let a secret or an identifier travel from the scanned code into a report.
export const mask = s => s
  .replace(/\b(AKIA|ASIA)[A-Z0-9]{16}\b/g, '$1••••••••')
  .replace(/\b\d{3}-\d{2}-\d{4}\b/g, '•••-••-••••')
  .replace(/[\w.+-]+@[\w-]+\.\w{2,}/g, '•••@•••')
  .replace(/\+\d{10,14}\b/g, '+••••••••••')
  .replace(/("(?:ssn|dob|dateOfBirth|memberId|memberName|diagnosis)"\s*:\s*")[^"]+/gi, '$1••••')
  .replace(/((?:secret|passw(?:or)?d|api_?key|private_?key|signing_?key|security_?key)\w*["']?\s*[:=]\s*["'`])[^"'`\s]{6,}/gi, '$1••••••••');

const hash = s => { let h = 5381; for (let i = 0; i < s.length; i++) h = (h * 33 ^ s.charCodeAt(i)) >>> 0; return h.toString(36); };

export function readConfig(files) {
  const f = files.find(f => f.path.split('/').pop() === CONFIG_FILE);
  if (!f) return null;
  try { const j = JSON.parse(f.text); return j && typeof j === 'object' ? j : null; } catch { return null; }
}
export function cleanConfig(c) {
  const out = { ...DEFAULTS };
  for (const k of Object.keys(DEFAULTS)) if (c && c[k] !== undefined && typeof c[k] === typeof DEFAULTS[k] && Array.isArray(c[k]) === Array.isArray(DEFAULTS[k])) out[k] = c[k];
  return out;
}

export function scan(files, config = {}, today = new Date().toISOString().slice(0, 10)) {
  const cfg = { ...cleanConfig(config), today };
  const ctx = buildContext(files.filter(f => f.path.split('/').pop() !== CONFIG_FILE), cfg);
  try { ctx.phi = new RegExp('(' + cfg.phiWords.join('|') + ')', 'i'); } catch { ctx.phi = new RegExp('(' + DEFAULTS.phiWords.join('|') + ')', 'i'); }
  const text = new Map(ctx.files.map(f => [f.path, f.text.split('\n')]));
  const results = [], findings = [], used = new Map();
  for (const rule of RULES) {
    const res = { id: rule.id, seen: 0, open: 0, accepted: 0, status: 'none', error: null };
    if (cfg.disabled.includes(rule.id)) { res.status = 'off'; results.push(res); continue; }
    const got = new Set();
    try {
      rule.check(ctx, {
        seen: (n = 1) => { res.seen += n; },
        hit: (file, line, msg, extra = {}) => {
          const ln = Math.max(1, line || 1), key = `${rule.id}|${file.path}|${ln}|${msg}`;
          if (got.has(key)) return; got.add(key);
          const src = text.get(file.path) || [], from = Math.max(0, ln - 2);
          // The id leaves out the line number, so an accepted finding survives edits above it.
          const base = hash(`${rule.id}|${file.path}|${msg}`), n = used.get(base) || 0; used.set(base, n + 1);
          findings.push({ id: `${rule.id}-${base}${n ? '-' + n : ''}`, rule: rule.id, sev: rule.sev, dim: rule.dim, path: file.path, line: ln, msg: mask(msg), excerpt: src.slice(from, ln + 3).map((t, i) => [from + i + 1, mask(t.slice(0, 220))]), ...extra });
        },
      });
    } catch (e) { res.error = String(e && e.message || e); }
    results.push(res);
  }
  for (const f of findings) {
    const a = cfg.accepted.find(a => a && a.id === f.id);
    if (a) { f.accepted = { reason: a.reason, owner: a.owner, until: a.until }; f.expired = !!a.until && a.until < today; }
    const r = results.find(r => r.id === f.rule);
    if (f.accepted && !f.expired) r.accepted++; else r.open++;
  }
  for (const r of results) if (r.status !== 'off') r.status = r.error ? 'error' : r.open ? 'fail' : r.seen || r.accepted ? 'pass' : 'none';
  findings.sort((a, b) => SEV.indexOf(a.sev) - SEV.indexOf(b.sev) || a.rule.localeCompare(b.rule) || a.path.localeCompare(b.path) || a.line - b.line);
  const inputs = { flows: ctx.flows.length + ctx.brokenFlows.length, terraform: ctx.tf.length, lambda: ctx.lambdas.length, widget: ctx.web.length, logs: ctx.logs.length, diagrams: ctx.diagrams.length };
  return { version: VERSION, dataAsOf: DATA_AS_OF, date: today, inputs, files: ctx.files.length, ignored: ctx.ignored, unreadable: ctx.unreadable, tests: ctx.tests.length, results, findings, flows: ctx.flows, ...grade(results, findings) };
}

// Score = weight of rules passed / weight of rules that had something to check. Rules with nothing to check are never counted as passed.
export function grade(results, findings) {
  const dims = {};
  for (const k of Object.keys(DIMS)) dims[k] = { got: 0, max: 0, pass: 0, fail: 0, none: 0, open: 0 };
  for (const r of results) {
    const u = ruleById[r.id], d = dims[u.dim];
    if (r.status === 'pass') { d.got += WEIGHT[u.sev]; d.max += WEIGHT[u.sev]; d.pass++; }
    else if (r.status === 'fail') { d.max += WEIGHT[u.sev]; d.fail++; d.open += r.open; }
    else if (r.status === 'none') d.none++;
  }
  let got = 0, max = 0;
  for (const d of Object.values(dims)) { got += d.got; max += d.max; d.score = d.max ? Math.round(100 * d.got / d.max) : null; }
  const open = findings.filter(f => !f.accepted || f.expired), counts = Object.fromEntries(SEV.map(s => [s, open.filter(f => f.sev === s).length]));
  const errors = results.filter(r => r.status === 'error').length;
  const gate = !max ? 'empty' : counts.critical ? 'blocked' : counts.high || errors ? 'conditional' : 'ready';
  return { dims, score: max ? Math.round(100 * got / max) : null, counts, gate, open: open.length, accepted: findings.length - open.length, errors };
}
export { REVIEW, isTest };
