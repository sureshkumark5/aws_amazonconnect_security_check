#!/usr/bin/env node
// Command-line scanner. Usage: node cli/scan.mjs <folder> [--out dir] [--fail-on critical|high|medium|low|never]
import { readdirSync, readFileSync, statSync, mkdirSync, writeFileSync, appendFileSync } from 'node:fs';
import { join, relative, resolve, basename, sep } from 'node:path';
import { scan, readConfig, SEV, ruleById } from '../engine/index.js';
import { isIgnored, isReadable } from '../engine/parse.js';
import { toMarkdown, toJson, toSarif, GATE } from '../engine/report.js';

const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf('--' + n); return i < 0 ? d : args[i + 1]; };
const dir = args.find((a, i) => !a.startsWith('--') && !(args[i - 1] || '').startsWith('--')), out = opt('out'), failOn = opt('fail-on', 'critical');
if (!dir || ![...SEV, 'never'].includes(failOn)) { console.error('Usage: node cli/scan.mjs <folder> [--out dir] [--fail-on critical|high|medium|low|never]'); process.exit(2); }
const root = resolve(dir), files = [];
(function walk(d) {
  for (const e of readdirSync(d, { withFileTypes: true })) {
    const full = join(d, e.name), path = relative(root, full).split(sep).join('/');
    if (e.isSymbolicLink() || isIgnored(path + (e.isDirectory() ? '/' : ''))) continue;
    if (e.isDirectory()) walk(full);
    else if (e.isFile()) files.push({ path, text: isReadable(path) && statSync(full).size <= 8 * 1024 * 1024 ? readFileSync(full, 'utf8') : null });
  }
})(root);
const s = scan(files, readConfig(files) || {}), name = basename(root), md = toMarkdown(s, name);
console.log(`${GATE[s.gate][0]}. Score ${s.score ?? 'not available'}. ${SEV.map(k => `${s.counts[k]} ${k}`).join(', ')}.\n`);
for (const f of s.findings) if (!f.accepted || f.expired) console.log(`${f.sev.padEnd(8)} ${f.rule}  ${f.path}:${f.line}  ${f.msg}\n${' '.repeat(18)}Fix: ${ruleById[f.rule].fix}`);
if (out) { mkdirSync(out, { recursive: true }); writeFileSync(join(out, 'connect-review.md'), md); writeFileSync(join(out, 'connect-review.json'), toJson(s, name)); writeFileSync(join(out, 'connect-review.sarif'), toSarif(s)); console.log(`\nReports written to ${out}`); }
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, md.slice(0, 900000));
if (s.errors) { console.error(`${s.errors} checks failed to run.`); process.exit(3); }
process.exit(failOn !== 'never' && SEV.slice(0, SEV.indexOf(failOn) + 1).some(k => s.counts[k]) ? 1 : 0);
