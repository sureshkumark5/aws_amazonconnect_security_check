import { scan, readConfig, cleanConfig, DEFAULTS, CONFIG_FILE, DIMS, SEV, BASIS, RULES, ruleById, REVIEW } from '../engine/index.js';
import { RELEASES, EOL, CONFLICTS, DATA_AS_OF } from '../engine/data.js';
import { GATE, toMarkdown, toJson, toSarif } from '../engine/report.js';
import { BEFORE, AFTER } from './samples.js';
import { fromInput, fromDrop } from './intake.js';
import { draw, onFailure, nice } from './flowmap.js';

const $ = s => document.querySelector(s), main = $('#main');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const cap = s => s[0].toUpperCase() + s.slice(1), plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
const pill = s => `<span class="pill ${s}">${cap(s)}</span>`, link = (u, t = 'Source') => /^https:\/\//.test(u) ? `<a href="${esc(u)}" target="_blank" rel="noopener">${esc(t)}</a>` : '';
const store = { get(k, d) { try { return JSON.parse(localStorage.getItem('csc.' + k)) ?? d; } catch { return d; } }, set(k, v) { try { localStorage.setItem('csc.' + k, JSON.stringify(v)); } catch { /* private window */ } } };
const d = new Date(), pad = n => String(n).padStart(2, '0'), today = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const day = s => new Date(s + 'T12:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
const month = s => new Date(s + 'T12:00:00').toLocaleDateString('en-GB', { month: 'short', year: 'numeric' });

const S = { set: 'before', mine: null, config: cleanConfig(store.get('config', {})), review: store.get('review', {}), q: '', sev: '', dim: '', area: '', open: new Set(), flow: -1, node: null, rq: '' };
let R;
const files = () => S.set === 'mine' ? S.mine.files : S.set === 'after' ? AFTER : BEFORE;
const project = () => S.set === 'mine' ? S.mine.name : S.set === 'after' ? 'Sample after fixes' : 'Sample as built';
const run = () => { R = scan(files(), S.config, today); if (S.flow < 0 || S.flow >= R.flows.length) S.flow = Math.max(0, R.flows.reduce((b, f, i) => f.nodes.size > R.flows[b].nodes.size ? i : b, 0)); };
const saveConfig = () => { store.set('config', S.config); run(); };
const isOpen = f => !f.accepted || f.expired;
function toast(t) { const e = $('#toast'); e.textContent = t; e.classList.add('on'); clearTimeout(toast.t); toast.t = setTimeout(() => e.classList.remove('on'), 2600); }

/* ---------- Views ---------- */
const V = {};
V.overview = () => {
  const g = GATE[R.gate], c = R.counts;
  if (R.gate === 'empty') return `<h1>${g[0]}</h1><p>${g[1]} Choose a folder that holds flow exports, Terraform, Lambda or widget code.</p>`;
  const by = [...new Set(R.findings.filter(isOpen).map(f => f.rule))].map(id => [ruleById[id], R.findings.filter(f => f.rule === id && isOpen(f)).length]).slice(0, 8);
  const labels = { flows: 'Contact flows', terraform: 'Terraform files', lambda: 'Lambda files', widget: 'Widget files', logs: 'Log files', diagrams: 'Diagrams' };
  const missing = Object.keys(labels).filter(k => !R.inputs[k]).map(k => labels[k].toLowerCase()), none = R.results.filter(r => r.status === 'none').length, ans = REVIEW.filter(q => (S.review[q.id] || {}).a);
  return `<div class="verdict"><div><h1>${g[0]}</h1><p>${c.critical || c.high ? `${plural(c.critical, 'critical finding')} and ${plural(c.high, 'high finding')} are open.` : g[1]}</p></div><div class="score">${R.score}<small>out of 100, weighted by severity</small></div></div>
  <div class="dims">${Object.entries(DIMS).map(([k, t]) => { const x = R.dims[k]; return `<a href="#findings" data-dim="${k}"><span>${t}</span><span class="track"><span class="fill ${x.score == null ? '' : x.score < 50 ? 'bad' : x.score < 85 ? 'mid' : ''}" style="display:block;width:${x.score ?? 0}%"></span></span><span class="n">${x.score == null ? 'Not assessed' : `<b>${x.score}</b>  ${x.fail} of ${x.pass + x.fail} failed`}</span></a>`; }).join('')}</div>
  <div class="sevs">${SEV.map(s => `<a href="#findings" data-sev="${s}" class="${s}"><b>${c[s]}</b>${cap(s)}</a>`).join('')}</div>
  ${by.length ? `<section><h2>Fix these first</h2><p class="soft">Each heading is a standard this project does not meet yet.</p><ul class="first">${by.map(([u, n]) => `<li>${pill(u.sev)} <span class="soft">${plural(n, 'place')}</span><h3>${esc(u.title)}</h3><p>${esc(u.why)}</p><a href="#findings" data-rule="${u.id}">See the fix</a></li>`).join('')}</ul></section>` : `<section><h2>No open findings</h2><p>Every check that had something to examine passed. ${plural(none, 'check')} had nothing to examine.</p></section>`}
  <section><h2>What was scanned</h2><div class="inputs">${Object.entries(labels).map(([k, t]) => `<div class="${R.inputs[k] ? '' : 'zero'}"><b>${R.inputs[k]}</b>${t}</div>`).join('')}</div>
  <p>${missing.length ? `Nothing was given for: ${missing.join(', ')}. ` : ''}${plural(none, 'check')} found nothing to examine and ${none === 1 ? 'does' : 'do'} not count as passed.${R.unreadable.length ? ` ${plural(R.unreadable.length, 'file')} could not be read, such as ${esc(R.unreadable[0])}.` : ''}${R.accepted ? ` ${plural(R.accepted, 'risk')} accepted.` : ''}${R.errors ? ` ${plural(R.errors, 'check')} failed to run.` : ''}</p>
  <p>Architecture review: ${ans.length} of ${REVIEW.length} questions answered. <a href="#architecture">${ans.length ? 'Continue' : 'Start'} the review</a></p></section>`;
};

V.findings = () => {
  const m = f => (!S.sev || f.sev === S.sev) && (!S.dim || f.dim === S.dim) && (!S.area || ruleById[f.rule].area === S.area) && (!S.q || [f.rule, f.path, f.msg, ruleById[f.rule].title].join(' ').toLowerCase().includes(S.q.toLowerCase()));
  const fs = R.findings.filter(m), ids = [...new Set(fs.map(f => f.rule))], opt = (v, t, c) => `<option value="${esc(v)}"${v === c ? ' selected' : ''}>${esc(t)}</option>`;
  return `<h1>Findings</h1><p>${plural(fs.length, 'finding')} from ${plural(ids.length, 'check')}. Each heading is the standard to meet. Open it to see where the project falls short, and the fix.</p>
  <div class="filters"><input id="q" type="search" placeholder="Search by file, check or words" aria-label="Search findings" value="${esc(S.q)}">
  <select id="f-sev" aria-label="Severity">${opt('', 'All severities', S.sev)}${SEV.map(s => opt(s, cap(s), S.sev)).join('')}</select>
  <select id="f-dim" aria-label="Quality area">${opt('', 'All quality areas', S.dim)}${Object.entries(DIMS).map(([k, t]) => opt(k, t, S.dim)).join('')}</select>
  <select id="f-area" aria-label="Part of the project">${opt('', 'All project parts', S.area)}${[...new Set(RULES.map(r => r.area))].map(a => opt(a, a, S.area)).join('')}</select></div>
  <div id="list">${ids.map(id => group(id, fs.filter(f => f.rule === id))).join('') || `<div class="empty"><p>${R.findings.length ? 'No findings match these filters.' : 'No findings.'}</p>${R.findings.length ? '<button id="clear">Clear the filters</button>' : ''}</div>`}</div>`;
};
function group(id, fs) {
  const u = ruleById[id], open = fs.filter(isOpen).length;
  return `<details class="f" data-r="${id}"${S.open.has(id) ? ' open' : ''}><summary>${pill(u.sev)}<h3>${esc(u.title)}</h3><span class="cnt">${open ? plural(open, 'place') : 'Accepted'} · ${id}</span></summary><div class="in">
  <h4>Why it matters</h4><p>${esc(u.why)}</p><h4>How to fix it</h4><p>${esc(u.fix)}</p>${u.example ? `<div class="hit"><pre>${esc(u.example)}</pre><div class="row"><button data-copy="${id}">Copy example</button></div></div>` : ''}
  <p class="soft" style="margin-top:12px">Basis: ${BASIS[u.basis]}. ${link(u.src, 'Open the source')}</p>${fs.map(hitHtml).join('')}</div></details>`;
}
const hitHtml = f => `<div class="hit${f.accepted && !f.expired ? ' acc' : ''}"><p>${esc(f.msg)}<br><code class="path">${esc(f.path)}:${f.line}</code></p>
  <pre>${f.excerpt.map(([n, t]) => `<span class="ln${n === f.line ? ' on' : ''}"><i>${n}</i>${esc(t)}</span>`).join('')}</pre>
  ${f.accepted ? `<p style="margin-top:10px">${f.expired ? 'Acceptance ended' : 'Accepted'} by ${esc(f.accepted.owner)}${f.accepted.until ? `, until ${esc(day(f.accepted.until))}` : ''}: ${esc(f.accepted.reason)}</p>` : ''}
  <div class="row">${f.node ? `<button data-node="${esc(f.node)}" data-flow="${esc(f.path)}">Show in the flow map</button>` : ''}${f.accepted ? `<button data-unaccept="${f.id}">Reopen</button>` : `<button data-accept="${f.id}">Accept this risk</button>`}</div></div>`;

V.flows = () => {
  if (!R.flows.length) return '<h1>Flow map</h1><div class="empty"><p>No contact flows were found. Export a flow from Connect as JSON and scan it.</p></div>';
  const fl = R.flows[S.flow], worst = new Map();
  for (const f of R.findings) if (f.path === fl.path && f.node && isOpen(f) && !worst.has(f.node)) worst.set(f.node, f.sev);
  const lossy = [...fl.nodes.values()].filter(n => /Lambda|TargetQueue|ToQueue|Lex|CheckHours/.test(n.type)), bad = lossy.filter(n => onFailure(fl, n.id).bad).length;
  return `<h1>${lossy.length ? (bad ? `${bad} of ${lossy.length} routing blocks can lose a contact` : `All ${lossy.length} routing blocks have a safe way out`) : 'Flow map'}</h1><p>Select a block to see where the member goes if it fails.</p>
  ${R.flows.length > 1 ? `<div class="filters"><select id="pick" aria-label="Flow">${R.flows.map((x, i) => `<option value="${i}"${i === S.flow ? ' selected' : ''}>${esc(x.name)}</option>`).join('')}</select></div>` : ''}
  <div class="mapbox"><div><div class="map${S.node ? ' dim' : ''}">${draw(fl, worst, S.node, esc)}</div><p class="key">Rose blocks have a critical finding and peach blocks a high one. Dashed rose lines are error branches.</p></div><div class="side">${side(fl, lossy)}</div></div>`;
};
function side(fl, routing) {
  const n = fl.nodes.get(S.node); if (!n) return `<h2>${esc(fl.name)}</h2><p class="soft">${plural(fl.nodes.size, 'block')}. ${plural(R.findings.filter(f => f.path === fl.path && isOpen(f)).length, 'open finding')} in this flow.</p>${routing.length ? `<h3>If one of these fails</h3><ul class="outs">${routing.map(m => { const o = onFailure(fl, m.id); return `<li><button data-n="${esc(m.id)}">${o.bad ? '<span class="pill critical">Problem</span>' : '<span class="pill ok">Safe</span>'}<span><b>${esc(m.label || nice(m.type))}</b><span class="soft">${esc(o.text)}</span></span></button></li>`; }).join('')}</ul>` : ''}`;
  const o = onFailure(fl, n.id), fs = R.findings.filter(f => f.path === fl.path && f.node === n.id), canFail = !/^(Disconnect|EndFlow)/.test(n.type);
  return `<h2>${esc(n.label || nice(n.type))}</h2><p class="soft">${esc(nice(n.type))}, line ${n.line}</p>${canFail ? `<h3>If this block fails</h3><p class="out">${o.bad ? pill('critical').replace('Critical', 'Problem') : '<span class="pill ok">Safe</span>'} ${esc(o.text)}</p>${o.ids.length ? `<ol>${o.ids.map(i => `<li>${esc(fl.nodes.get(i).label || nice(fl.nodes.get(i).type))}</li>`).join('')}</ol>` : ''}` : ''}
  ${fs.length ? `<h3>Findings</h3><ul>${fs.map(f => `<li style="margin:10px 0">${pill(f.sev)} ${esc(ruleById[f.rule].title)}<br><a href="#findings" data-rule="${f.rule}">See the fix</a></li>`).join('')}</ul>` : '<p class="soft">No findings on this block.</p>'}<button id="desel">Clear selection</button>`;
}

V.architecture = () => {
  const qs = REVIEW.filter(q => !q.acgr || S.config.acgr), a = q => (S.review[q.id] || {}).a, no = qs.filter(q => a(q) === 'no'), done = qs.filter(a).length;
  return `<h1>Architecture review</h1><p>A scanner cannot answer these from code. Go through them with your architects and note the evidence. ${done} of ${qs.length} answered${no.length ? `, and ${plural(no.length, 'gap')} found` : ''}.</p>
  ${[...new Set(qs.map(q => q.g))].map(g => `<section><h2>${g}</h2>${qs.filter(q => q.g === g).map(q => `<div class="q"><div><h3>${esc(q.q)}</h3><p>${esc(q.tip)}</p></div><div class="seg" role="group" aria-label="Answer">${[['yes', 'Yes'], ['no', 'No'], ['na', 'Not needed']].map(([v, t]) => `<button data-ans="${q.id}:${v}" class="${v}" aria-pressed="${a(q) === v}">${t}</button>`).join('')}</div><input id="ev-${q.id}" data-ev="${q.id}" placeholder="Evidence: a link, a name or a date" aria-label="Evidence for: ${esc(q.q)}" value="${esc((S.review[q.id] || {}).e)}"></div>`).join('')}</section>`).join('')}
  <section><button id="rev-clear">Clear all answers</button></section>`;
};

V.latest = () => {
  const st = id => (R.results.find(r => r.id === id) || {}).status === 'fail', t = +new Date(today), left = s => Math.round((new Date(s) - t) / 864e5);
  const hits = RELEASES.filter(r => r.rule && st(r.rule)).length;
  return `<h1>Latest from AWS</h1><p>${hits ? `This project uses the older way for ${hits} of these ${RELEASES.length} changes. ` : ''}Checked on ${day(DATA_AS_OF)}. AWS changes often, so open the source before you decide.</p>
  <section><h2>Newer ways to do it</h2>${RELEASES.map(r => `<div class="rel"><div class="soft">${r.month ? month(r.d) : day(r.d)}</div><div><h3>${esc(r.t)}</h3><p>Before: ${esc(r.was)}</p>${r.rule && st(r.rule) ? `<a href="#findings" data-rule="${r.rule}">Older way found in this project</a>` : ''}</div><div><p class="now">${esc(r.now)}</p>${link(r.src)}${r.note ? ` <span class="soft">${esc(r.note)}</span>` : ''}</div></div>`).join('')}</section>
  <section><h2>End of support</h2><table class="stack"><thead><tr><th>Service or runtime</th><th>Date</th><th>Status</th><th>Move to</th></tr></thead><tbody>${EOL.map(e => { const n = left(e.d); return `<tr><td>${esc(e.t)}${e.rule && R.findings.some(f => f.rule === e.rule && isOpen(f) && inUse(e, f)) ? ' <span class="pill critical">In this project</span>' : ''}</td><td>${day(e.d)}</td><td>${n <= 0 ? 'Ended' : `${n} days left`}</td><td>${esc(e.to)} ${link(e.src)}</td></tr>`; }).join('')}</tbody></table></section>
  <section><h2>Where AWS pages disagree</h2><p>Do not treat these numbers as settled.</p>${CONFLICTS.map(c => `<div class="rel"><div></div><div><h3>${esc(c.t)}</h3><p>${esc(c.a)}</p><p>${esc(c.b)}</p></div><div><p class="now">${esc(c.use)}</p>${c.src.map((s, i) => link(s, 'Source ' + (i + 1))).join(' ')}</div></div>`).join('')}</section>`;
};
const inUse = (e, f) => !/^Lambda/.test(e.t) || (/Node\.js (\d+)/.test(e.t) ? f.msg.startsWith('nodejs' + /Node\.js (\d+)/.exec(e.t)[1]) : /Python 3\.11, Java/.test(e.t) ? /^(python3\.11|java11|java17) /.test(f.msg) : /Python (3\.\d+)/.test(e.t) ? f.msg.startsWith('python' + /Python (3\.\d+)/.exec(e.t)[1] + ' ') : f.msg.startsWith('dotnet8'));

V.rules = () => {
  const q = S.rq.toLowerCase(), rs = RULES.filter(r => !q || [r.id, r.title, r.why, r.area, DIMS[r.dim]].join(' ').toLowerCase().includes(q)), word = { pass: 'Passed', fail: 'Failed', none: 'Not assessed', off: 'Off', error: 'Did not run' };
  return `<h1>${RULES.length} checks</h1><p>Each one names what it is based on. Turn off a check that does not apply to your team.</p><div class="filters"><input id="rq" type="search" placeholder="Search the checks" aria-label="Search the checks" value="${esc(S.rq)}"></div>
  ${[...new Set(rs.map(r => r.area))].map(a => `<section><h2>${a}</h2><table class="stack"><thead><tr><th>On</th><th>Severity</th><th>Check</th><th>Basis</th><th>Result</th></tr></thead><tbody>${rs.filter(r => r.area === a).map(r => `<tr><td><input type="checkbox" id="on-${r.id}" data-on="${r.id}" aria-label="Use check ${r.id}"${S.config.disabled.includes(r.id) ? '' : ' checked'}></td><td>${pill(r.sev)}</td><td>${esc(r.title)} <span class="soft">${r.id}</span></td><td>${link(r.src, BASIS[r.basis])}</td><td>${word[R.results.find(x => x.id === r.id).status]}</td></tr>`).join('')}</tbody></table></section>`).join('') || '<div class="empty"><p>No checks match.</p></div>'}`;
};

V.standards = () => {
  const c = S.config, f = (id, t, v, help, type = 'text') => `<div><label for="c-${id}">${t}</label><input id="c-${id}" data-c="${id}" type="${type}" value="${esc(v)}" spellcheck="false"><p class="soft">${help}</p></div>`;
  return `<h1>Your team standards</h1><p>Changes apply to the scan at once. Export the file and keep it in your repo as <code>${CONFIG_FILE}</code>, so everyone and the pipeline use the same rules.</p>
  <section><h2>Naming and tags</h2><div class="std">${f('namePattern', 'Pattern for Connect names (regular expression)', c.namePattern, `Used for flows, modules, queues, routing profiles and hours in Terraform.`)}${f('nameExample', 'How you describe the pattern', c.nameExample, 'Shown to people. It is not used in the check.')}${f('requiredTags', 'Required tags', c.requiredTags.join(', '), 'Separate them with commas.')}<div><label for="try">Try a name</label><input id="try" placeholder="claims-chat-master-prod" autocomplete="off"><p class="soft" id="try-r">Type a name to test the pattern.</p></div></div></section>
  <section><h2>Data and limits</h2><div class="std">${f('phiWords', 'Words that mark member data', c.phiWords.join(', '), 'Attribute names that contain one of these are reported.')}${f('lambdaP95Ms', 'Slowest acceptable Lambda, in ms', c.lambdaP95Ms, '95% of calls in the logs should be faster than this.', 'number')}${f('maxFlowBlocks', 'Most blocks in one flow', c.maxFlowBlocks, 'Your own limit. AWS does not publish one that we could find.', 'number')}${f('lambdaChainSeconds', 'Longest run of Lambdas, in seconds', c.lambdaChainSeconds, 'AWS stops a run of Lambdas at 20 seconds.', 'number')}</div>
  <label class="chk"><input type="checkbox" id="c-acgr" data-c="acgr"${c.acgr ? ' checked' : ''}> We use or plan to use Global Resiliency (two Regions)</label></section>
  <section><h2>Accepted risks</h2>${c.accepted.length ? `<table class="stack"><thead><tr><th>Check</th><th>Reason</th><th>Owner</th><th>Until</th><th></th></tr></thead><tbody>${c.accepted.map(a => `<tr><td>${esc(a.id)}</td><td>${esc(a.reason)}</td><td>${esc(a.owner)}</td><td>${a.until ? esc(day(a.until)) : ''}</td><td><button data-unaccept="${esc(a.id)}">Reopen</button></td></tr>`).join('')}</tbody></table>` : '<p>None yet. Accept a risk from the Findings page. Each one needs a reason, an owner and an end date.</p>'}</section>
  <section class="row"><button class="main" data-x="config">Export the standards file</button><button id="c-reset">Go back to the defaults</button></section>`;
};

/* ---------- Drawing and routing ---------- */
const view = () => { const v = location.hash.slice(1); return V[v] ? v : 'overview'; };
function render(keep) {
  const v = view(), a = document.activeElement, id = keep && a && a.id, sel = id && a.selectionStart, map = keep && $('.map'), at = map ? [map.scrollLeft, map.scrollTop] : null;
  main.innerHTML = V[v]();
  document.querySelectorAll('nav a').forEach(x => x.hash === '#' + v ? x.setAttribute('aria-current', 'page') : x.removeAttribute('aria-current'));
  $('#source').innerHTML = `<span>${S.set === 'mine' ? `Your project: <b>${esc(S.mine.name)}</b>, ${plural(R.files, 'file')}` : 'A made-up sample project. Compare it before and after the fixes.'}</span><span class="seg" role="group" aria-label="Project shown">${S.mine ? `<button data-set="mine" aria-pressed="${S.set === 'mine'}">Yours</button>` : ''}<button data-set="before" aria-pressed="${S.set === 'before'}">Sample as built</button><button data-set="after" aria-pressed="${S.set === 'after'}">After fixes</button></span>`;
  if (id) { const e = document.getElementById(id); if (e) { e.focus({ preventScroll: true }); try { e.setSelectionRange(sel, sel); } catch { /* not a text field */ } } }
  const m = $('.map'); if (m && at) m.scrollTo(...at); else if (m && S.node) { const g = m.querySelector('.sel'); if (g) { const r = g.getBoundingClientRect(), b = m.getBoundingClientRect(); m.scrollTo(r.left - b.left - 80, 0); } }
}
const go = v => { if (view() === v) render(); else location.hash = v; };
addEventListener('hashchange', () => { render(); scrollTo(0, 0); });

/* ---------- Files in and out ---------- */
async function load(p) {
  $('#dlg-msg').textContent = 'Reading the files.';
  try {
    const got = await p; if (!got.files.length) throw new Error('No files were found there.');
    const c = readConfig(got.files); if (c) { S.config = cleanConfig(c); store.set('config', S.config); }
    S.mine = got; S.set = 'mine'; S.node = null; S.flow = -1; S.open.clear(); Object.assign(S, { q: '', sev: '', dim: '', area: '' });
    $('#dlg-msg').textContent = `Scanning ${plural(got.files.length, 'file')}.`; await new Promise(r => setTimeout(r, 30));
    run(); $('#dlg').close(); $('#dlg-msg').textContent = ''; go('overview'); toast(c ? 'Scan finished, using the standards file in the project.' : 'Scan finished.');
  } catch (e) { $('#dlg-msg').textContent = `${e.message || e} Try again, or choose the files one by one.`; }
}
const configFile = () => JSON.stringify(S.config, null, 2) + '\n';
async function save(filename, data, type) {
  const dl = window.claude && window.claude.use ? await window.claude.use('downloads') : null;
  if (dl) { try { await dl.save({ filename, data }); } catch { toast('The file was not saved.'); } return; }
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([data], { type })); a.download = filename; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
async function copy(t) {
  try { await navigator.clipboard.writeText(t); return toast('Copied.'); } catch { /* plain http address: use the older way */ }
  const x = document.createElement('textarea'); x.value = t; x.className = 'vh'; document.body.append(x); x.select();
  const ok = document.execCommand('copy'); x.remove(); toast(ok ? 'Copied.' : 'Copying is blocked in this browser.');
}
const OUT = {
  md: () => save(`connect-review-${today}.md`, toMarkdown(R, project(), S.review), 'text/markdown'),
  sarif: () => save(`connect-review-${today}.sarif`, toSarif(R), 'application/json'),
  json: () => save(`connect-review-${today}.json`, toJson(R, project(), S.review), 'application/json'),
  config: () => save(CONFIG_FILE, configFile(), 'application/json'),
  copy: () => copy(toMarkdown(R, project(), S.review)),
};
const menu = on => { $('#menu').hidden = !on; $('#btn-export').setAttribute('aria-expanded', on); };

/* ---------- Events ---------- */
document.addEventListener('click', e => {
  const t = e.target.closest('[data-set],[data-x],[data-dim],[data-sev],[data-rule],[data-copy],[data-node],[data-accept],[data-unaccept],[data-ans],[data-n],button,summary'); if (!t) { menu(false); return; }
  const D = t.dataset;
  if (t.id === 'btn-export') return menu($('#menu').hidden);
  menu(false);
  if (D.x) return OUT[D.x]();
  if (D.set) { S.set = D.set; S.node = null; S.flow = -1; run(); return render(); }
  if (D.dim !== undefined) { e.preventDefault(); Object.assign(S, { dim: D.dim, sev: '', area: '', q: '' }); return go('findings'); }
  if (D.sev !== undefined) { e.preventDefault(); Object.assign(S, { sev: D.sev, dim: '', area: '', q: '' }); return go('findings'); }
  if (D.rule) { e.preventDefault(); Object.assign(S, { q: D.rule, sev: '', dim: '', area: '' }); S.open.add(D.rule); return go('findings'); }
  if (D.copy) return copy(ruleById[D.copy].example);
  if (D.node) { S.flow = Math.max(0, R.flows.findIndex(f => f.path === D.flow)); S.node = D.node; return go('flows'); }
  if (D.n) { S.node = S.node === D.n ? null : D.n; render(true); const g = main.querySelector('.sel'); if (g) g.focus({ preventScroll: true }); return; }
  if (D.accept) { const h = t.closest('.hit'); if (h.querySelector('form')) return; const u = new Date(d.getTime() + 90 * 864e5).toLocaleDateString('en-CA'); h.insertAdjacentHTML('beforeend', `<form class="accept" data-id="${D.accept}"><div><label for="a-r">Reason</label><input id="a-r" required maxlength="300"></div><div><label for="a-o">Owner</label><input id="a-o" required maxlength="80"></div><div><label for="a-u">Until</label><input id="a-u" type="date" required value="${u}" min="${today}"></div><button class="main">Accept</button></form>`); return h.querySelector('#a-r').focus(); }
  if (D.unaccept) { S.config.accepted = S.config.accepted.filter(a => a.id !== D.unaccept); saveConfig(); return render(true); }
  if (D.ans) { const [id, v] = D.ans.split(':'), r = S.review[id] || {}; S.review[id] = { ...r, a: r.a === v ? '' : v }; store.set('review', S.review); return render(true); }
  const by = { 'btn-scan': () => $('#dlg').showModal(), 'dlg-x': () => $('#dlg').close(), desel: () => { S.node = null; render(true); }, clear: () => { Object.assign(S, { q: '', sev: '', dim: '', area: '' }); render(); }, 'rev-clear': () => { S.review = {}; store.set('review', {}); render(); }, 'c-reset': () => { S.config = { ...cleanConfig({}), accepted: S.config.accepted }; saveConfig(); render(); toast('Defaults restored. Accepted risks were kept.'); }, 'p-go': () => { const n = $('#p-name').value.trim() || 'flow.json', x = $('#p-text').value; if (!x.trim()) { $('#dlg-msg').textContent = 'Paste the contents first.'; return; } load(Promise.resolve({ name: n, files: [{ path: n, text: x }] })); } };
  if (by[t.id]) by[t.id]();
});
main.addEventListener('keydown', e => { if ((e.key === 'Enter' || e.key === ' ') && e.target.dataset.n) { e.preventDefault(); e.target.dispatchEvent(new MouseEvent('click', { bubbles: true })); } });
addEventListener('keydown', e => { if (e.key === 'Escape') menu(false); });
main.addEventListener('toggle', e => { const id = e.target.dataset && e.target.dataset.r; if (id) S.open[e.target.open ? 'add' : 'delete'](id); }, true);
document.addEventListener('submit', e => { e.preventDefault(); const f = e.target; if (!f.dataset.id) return; S.config.accepted = [...S.config.accepted.filter(a => a.id !== f.dataset.id), { id: f.dataset.id, reason: f.querySelector('#a-r').value.trim(), owner: f.querySelector('#a-o').value.trim(), until: f.querySelector('#a-u').value }]; saveConfig(); render(true); toast('Risk accepted. Export the standards file to share it.'); });
main.addEventListener('input', e => {
  const t = e.target;
  if (t.id === 'q') { S.q = t.value; return render(true); }
  if (t.id === 'rq') { S.rq = t.value; return render(true); }
  if (t.dataset.ev) { S.review[t.dataset.ev] = { ...S.review[t.dataset.ev], e: t.value }; return store.set('review', S.review); }
  if (t.id === 'try') { let ok = null; try { ok = new RegExp(S.config.namePattern).test(t.value); } catch { /* shown below */ } $('#try-r').textContent = ok === null ? 'The pattern is not a valid regular expression.' : ok ? 'This name matches.' : 'This name does not match.'; }
});
main.addEventListener('change', e => {
  const t = e.target, D = t.dataset;
  if (t.id === 'f-sev') S.sev = t.value; else if (t.id === 'f-dim') S.dim = t.value; else if (t.id === 'f-area') S.area = t.value; else if (t.id === 'pick') { S.flow = +t.value; S.node = null; }
  else if (D.on) { S.config.disabled = t.checked ? S.config.disabled.filter(x => x !== D.on) : [...S.config.disabled, D.on]; saveConfig(); }
  else if (D.c) {
    const v = t.type === 'checkbox' ? t.checked : t.value.trim(), def = DEFAULTS[D.c];
    if (typeof def === 'number' && !(+v > 0)) { t.value = S.config[D.c]; return toast('Enter a number above zero.'); }
    if (D.c === 'namePattern' || D.c === 'phiWords') { try { new RegExp(D.c === 'phiWords' ? v.split(',').map(x => x.trim()).filter(Boolean).join('|') : v); } catch { t.value = Array.isArray(S.config[D.c]) ? S.config[D.c].join(', ') : S.config[D.c]; return toast('That is not a valid pattern, so it was not saved.'); } }
    S.config[D.c] = Array.isArray(def) ? v.split(',').map(x => x.trim()).filter(Boolean) : typeof def === 'number' ? +v : v; saveConfig(); return toast('Saved. The scan is up to date.');
  } else return;
  render(true);
});
$('#in-dir').addEventListener('change', e => { load(fromInput([...e.target.files])); e.target.value = ''; });
$('#in-files').addEventListener('change', e => { load(fromInput([...e.target.files])); e.target.value = ''; });
for (const el of [document.documentElement]) {
  el.addEventListener('dragover', e => { e.preventDefault(); if (!$('#dlg').open && [...e.dataTransfer.types].includes('Files')) $('#dlg').showModal(); $('#drop').classList.add('over'); });
  el.addEventListener('dragleave', e => { if (!e.relatedTarget) $('#drop').classList.remove('over'); });
  el.addEventListener('drop', e => { e.preventDefault(); $('#drop').classList.remove('over'); load(fromDrop(e.dataTransfer)); });
}
run(); render();
