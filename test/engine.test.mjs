import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { scan, RULES, DIMS, BASIS, SEV, mask, cleanConfig, DEFAULTS } from '../engine/index.js';
import { parseHcl, sub } from '../engine/parse.js';
import { toMarkdown, toSarif } from '../engine/report.js';
import { BEFORE, AFTER } from '../app/samples.js';

const D = '2026-12-22', one = (path, text, cfg) => scan([{ path, text }], cfg, D), ids = r => new Set(r.findings.map(f => f.rule));
const flow = (actions, start = actions[0].Identifier) => JSON.stringify({ Version: '2019-10-30', StartAction: start, Actions: actions });
const act = (Identifier, Type, Parameters = {}, NextAction, errs = {}) => ({ Identifier, Type, Parameters, Transitions: { NextAction, Errors: Object.entries(errs).map(([ErrorType, n]) => ({ ErrorType, NextAction: n })), Conditions: [] } });

test('every rule is complete and unique', () => {
  assert.equal(new Set(RULES.map(r => r.id)).size, RULES.length);
  for (const r of RULES) { assert.ok(r.title && r.why && r.fix && typeof r.check === 'function', r.id); assert.match(r.src, /^https:\/\//, r.id); assert.ok(DIMS[r.dim] && BASIS[r.basis] && SEV.includes(r.sev), r.id); }
});
test('the flawed sample is blocked and the fixed one is ready', () => {
  const b = scan(BEFORE, {}, D), a = scan(AFTER, {}, D);
  assert.equal(b.gate, 'blocked'); assert.equal(b.errors, 0); assert.ok(b.counts.critical > 15);
  assert.equal(a.gate, 'ready'); assert.deepEqual(a.findings.map(f => f.rule + f.msg), []);
});
test('findings point to the right line', () => {
  for (const f of scan(BEFORE, {}, D).findings) { const n = BEFORE.find(x => x.path === f.path).text.split('\n').length; assert.ok(f.line >= 1 && f.line <= n, f.rule); }
  const f = one('a/index.mjs', 'const x = 1;\n// console.log(event)\nexport const handler = async (event) => {\n  console.log(event);\n};').findings.find(f => f.rule === 'LMB-001');
  assert.equal(f.line, 4);
});
test('nothing to check is not a pass', () => {
  const r = one('main.tf', 'resource "aws_kms_key" "k" {\n  enable_key_rotation = true\n}');
  assert.equal(r.results.find(x => x.id === 'TF-015').status, 'pass'); assert.equal(r.results.find(x => x.id === 'WID-001').status, 'none'); assert.equal(r.dims.errors.score, null);
  assert.equal(scan([], {}, D).gate, 'empty');
});
test('safe logging is accepted, unsafe logging is not', () => {
  const h = b => one('l/index.mjs', `export const handler = async (event) => {\n  ${b}\n};`);
  for (const ok of ["logger.info('done', { contactId: event.Details.ContactData.ContactId });", "console.log('event received');", "logger.info('member not found');"]) assert.ok(!ids(h(ok)).has('LMB-001'), ok);
  for (const bad of ['console.log(event);', 'console.log(JSON.stringify(event));', "logger.info('x', event.Details.ContactData.CustomerEndpoint.Address);", "console.log('a', memberId);"]) assert.ok(ids(h(bad)).has('LMB-001'), bad);
});
test('token life is read in every common form', () => {
  const t = x => ids(one('l/index.mjs', `import jwt from 'jsonwebtoken';\nexport const handler = async () => { try { return jwt.sign({ sub: widgetId }, k, { ${x} }); } catch (e) { log(e); } };`)).has('WID-002');
  assert.ok(t("expiresIn: '1h'")); assert.ok(t('expiresIn: 60 * 60')); assert.ok(!t("expiresIn: '10m'")); assert.ok(!t('expiresIn: 300'));
});
test('a loop needs a counter', () => {
  const bad = flow([act('a', 'InvokeLambdaFunction', {}, 'b', { NoMatchingError: 'a' }), act('b', 'DisconnectParticipant')]);
  const good = flow([act('a', 'InvokeLambdaFunction', {}, 'b', { NoMatchingError: 'l' }), act('l', 'Loop', { LoopCount: '2' }, 'a'), act('b', 'DisconnectParticipant')]);
  assert.ok(ids(one('f.json', bad)).has('CF-010')); assert.ok(!ids(one('f.json', good)).has('CF-010'));
});
test('flow templates and API exports are read', () => {
  const body = flow([act('a', 'InvokeLambdaFunction', { LambdaFunctionARN: '${arn}', InvocationTimeLimitSeconds: '9' }, 'b'), act('b', 'DisconnectParticipant')]);
  assert.ok(ids(one('f.json.tftpl', body.replace('"9"', '${limit}'))).has('CF-002'));
  assert.ok(ids(one('f.json', JSON.stringify({ ContactFlow: { Name: 'x', Content: body } }))).has('CF-014'));
  assert.ok(ids(one('f.json', body.slice(0, -4))).has('CF-001'));
});
test('the Terraform parser handles nesting, heredocs, comments and maps', () => {
  const b = parseHcl('resource "a" "b" {\n  # name = "no"\n  x = { k = "}" }\n  p = <<EOF\n{ "Action": "*" }\nEOF\n  l = [\n    "1",\n    "2",\n  ]\n  n {\n    m = "${var.a["k"]}-x"\n  }\n}\nresource "c" "d" {}\n');
  assert.equal(b.length, 2); assert.equal(b[0].attrs.x, '{ k = "}" }'); assert.equal(b[0].attrs.name, undefined); assert.match(b[0].attrs.p, /EOF$/); assert.equal(sub(b[0], 'n').attrs.m, '"${var.a["k"]}-x"'); assert.equal(b[1].labels[1], 'd');
});
test('accepted risks need no code change and expire', () => {
  const id = scan(BEFORE, {}, D).findings.find(f => f.rule === 'TF-016').id, acc = until => scan(BEFORE, { accepted: [{ id, reason: 'r', owner: 'o', until }] }, D);
  assert.equal(acc('2027-01-31').accepted, 1); assert.equal(acc('2026-01-31').accepted, 0);
  const moved = BEFORE.map(f => f.path === 'terraform/lambda.tf' ? { ...f, text: '\n\n\n' + f.text } : f);
  assert.ok(scan(moved, {}, D).findings.some(f => f.id === id));
});
test('reports never carry secrets or identifiers', () => {
  const key = 'AKIA' + 'ABCDEFGHIJKLMNOP', r = scan([{ path: 'l/index.mjs', text: `const apiKey = "s3cr3t-value-123456";\nconst k = "${key}";\nexport const handler = async () => {};` }, { path: 'x.log', text: 'member 123-45-6789 jo@example.com +13125550100' }], {}, D), all = toMarkdown(r) + toSarif(r) + JSON.stringify(r.findings);
  assert.ok(ids(r).has('LMB-009') && ids(r).has('LOG-001')); for (const s of [key, 's3cr3t-value-123456', '123-45-6789', 'jo@example.com', '+13125550100']) assert.ok(!all.includes(s), s);
  assert.equal(mask('hello'), 'hello');
});
test('a bad config file falls back to safe defaults', () => {
  assert.deepEqual(cleanConfig({ requiredTags: 'x', maxFlowBlocks: '5', junk: 1 }), DEFAULTS); assert.equal(scan(BEFORE, { namePattern: '(' }, D).errors, 0);
});
test('SARIF is well formed', () => { const s = JSON.parse(toSarif(scan(BEFORE, {}, D))); assert.equal(s.version, '2.1.0'); for (const x of s.runs[0].results) assert.equal(s.runs[0].tool.driver.rules[x.ruleIndex].id, x.ruleId); });
test('the page allows no outgoing requests', () => { const h = readFileSync(new URL('../index.html', import.meta.url), 'utf8'); assert.match(h, /connect-src 'none'/); assert.match(h, /script-src 'self';/); });
test('odd files do not break a scan', () => {
  const r = scan([{ path: 'a.tf', text: 'resource "x" {{{ "' }, { path: 'b.json', text: '{"Actions": [null, {}], "StartAction": 1}' }, { path: 'c.py', text: 'def handler(\n"""' }, { path: 'd.js', text: '`${`' }, { path: 'package.json', text: '{' }, { path: 'e.log', text: '\u0000{ContactFlowModuleType' }, { path: 'x.png', text: null }], {}, D);
  assert.equal(r.errors, 0); assert.deepEqual(r.unreadable, ['x.png']);
});
