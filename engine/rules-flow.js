// Contact flow rules. Each check receives (ctx, r): r.seen() counts something examined, r.hit() reports a problem.
import { SRC } from './data.js';
import { reach, cycles } from './parse.js';

const ROUTING = ['InvokeLambdaFunction', 'UpdateContactTargetQueue', 'TransferContactToQueue', 'DequeueContactAndTransferToQueue', 'ConnectParticipantWithLexBot', 'TransferToFlow', 'InvokeFlowModule', 'CheckHoursOfOperation', 'CheckMetricData', 'CreateCallbackContact', 'TransferParticipantToThirdParty'];
const OTHER = ['MessageParticipant', 'GetParticipantInput', 'UpdateContactAttributes', 'UpdateFlowAttributes', 'UpdateContactEventHooks', 'UpdateContactData', 'UpdateContactRoutingBehavior', 'CreateTask', 'ShowView', 'Wait', 'TagContact', 'UpdateContactCallbackNumber', 'GetCustomerProfile'];
const BRANCHING = ['Compare', 'GetParticipantInput', 'CheckMetricData', 'ConnectParticipantWithLexBot', 'DistributeByPercentage'];
const END = ['DisconnectParticipant', 'EndFlowExecution', 'EndFlowModuleExecution'];
const TALKS = ['MessageParticipant', 'GetParticipantInput', 'ConnectParticipantWithLexBot', 'MessageParticipantIteratively', 'Wait', 'ShowView'];
const toQueue = n => n.type === 'TransferContactToQueue' || n.type === 'DequeueContactAndTransferToQueue';
export const isAsync = n => /"asynchronous"/i.test(JSON.stringify(n.params));
export const lambdaArn = n => String(n.params.LambdaFunctionARN || n.params.LambdaFunctionArn || '');
export const lambdaName = arn => (/:function:([^:"]+)/.exec(arn) || [])[1] || (/aws_lambda_(?:function|alias)\.([\w-]+)/.exec(arn) || [])[1] || (/\$\{([\w.-]+)\}/.exec(arn) || [])[1] || arn;
const what = n => (n.label ? `"${n.label}" (${n.type})` : n.type);
const each = (ctx, r, types, fn) => { for (const f of ctx.flows) for (const n of f.nodes.values()) if (!types || types.includes(n.type)) { r.seen(); fn(f, n); } };
const hit = (r, f, n, msg) => r.hit(f, n ? n.line : 1, msg, { flow: f.name, node: n && n.id });
const staticId = v => typeof v === 'string' && v && !/^\$\./.test(v);

export default [
  ['CF-001', 'stability', 'critical', 'aws', 'Flow file is valid and has a start block',
    'A flow that cannot be parsed will not import, and a broken deployment can leave the old version live without anyone noticing.',
    'Export the flow again from Connect, or fix the template so it renders to valid JSON with Version 2019-10-30.', SRC.toQueueApi, (ctx, r) => {
      for (const f of ctx.brokenFlows) { r.seen(); r.hit(f, 1, 'This file looks like a flow but is not valid JSON: ' + f.broken); }
      for (const f of ctx.flows) { r.seen(); if (f.version !== '2019-10-30') hit(r, f, null, `Version is ${f.version || 'missing'}; expected 2019-10-30.`); if (!f.start || !f.nodes.has(f.start)) hit(r, f, null, 'StartAction is missing or points to a block that does not exist.'); }
    }],
  ['CF-002', 'errors', 'critical', 'aws', 'Routing and integration blocks have an error branch',
    'If a Lambda, bot or queue block fails with no error branch, the contact ends without a message.',
    'Add a NoMatchingError branch that goes to a shared fallback: a short apology, then the default queue.', SRC.lambdaBlock, (ctx, r) =>
      each(ctx, r, ROUTING, (f, n) => { if (!n.errors.includes('NoMatchingError')) hit(r, f, n, `${what(n)} has no NoMatchingError branch.`); }),
    '"Errors": [\n  { "NextAction": "safe-default", "ErrorType": "NoMatchingError" }\n]'],
  ['CF-003', 'errors', 'medium', 'aws', 'Message, input and attribute blocks have an error branch',
    'These fail less often, but attribute blocks do take the error branch when the 32 KB attribute limit is passed.',
    'Point the error branch at the next sensible block so a small failure does not end the contact.', SRC.attrs, (ctx, r) =>
      each(ctx, r, OTHER, (f, n) => { if (!n.errors.includes('NoMatchingError')) hit(r, f, n, `${what(n)} has no NoMatchingError branch.`); })],
  ['CF-004', 'fallback', 'critical', 'aws', 'Every queue transfer handles a full queue',
    'When the queue is at capacity the contact needs somewhere to go. Without this branch it is lost at your busiest time.',
    'Add a QueueAtCapacity branch to a callback offer, an overflow queue or a clear message with another way to get help.', SRC.toQueue, (ctx, r) =>
      each(ctx, r, null, (f, n) => { if (toQueue(n) && !n.errors.includes('QueueAtCapacity')) hit(r, f, n, `${what(n)} has no QueueAtCapacity branch.`); }),
    '"Errors": [\n  { "NextAction": "offer-callback", "ErrorType": "QueueAtCapacity" },\n  { "NextAction": "safe-default",   "ErrorType": "NoMatchingError" }\n]'],
  ['CF-005', 'fallback', 'high', 'team', 'Failures do not drop the contact silently',
    'An error branch that goes straight to Disconnect counts as handled in the flow, but the member just sees the chat close.',
    'Send errors to a message and a default queue first. Disconnect only after the member has been told what to do next.', SRC.lambdaBlock, (ctx, r) =>
      each(ctx, r, ROUTING, (f, n) => { const e = n.edges.find(e => e.kind === 'error' && f.nodes.has(e.to) && END.includes(f.nodes.get(e.to).type) && !(f.isModule && f.nodes.get(e.to).type === 'EndFlowModuleExecution')); if (e) hit(r, f, n, `${what(n)}: the ${e.label} branch goes straight to ${f.nodes.get(e.to).type}.`); })],
  ['CF-006', 'fallback', 'high', 'aws', 'A working queue is always set before the transfer',
    'Transfer to queue uses the queue set earlier. On a path where none was set, the transfer fails.',
    'Set the working queue on every path before the transfer, including the path taken when a lookup fails. If another flow sets it, accept this finding with that reason.', SRC.toQueue, (ctx, r) => {
      for (const f of ctx.flows) {
        const t = [...f.nodes.values()].filter(toQueue); if (!t.length || f.isModule) continue; r.seen();
        const s = reach(f, f.start, (n, e) => n.type === 'UpdateContactTargetQueue' && e.kind === 'next');
        for (const n of t) if (s.has(n.id)) hit(r, f, n, `${what(n)} can be reached on a path where no working queue was set.`);
      }
    }],
  ['CF-007', 'fallback', 'critical', 'team', 'Failed lookups end at a fixed default queue',
    'When routing comes from a table, a table or Lambda failure affects every line of business at once. A fixed queue in the flow keeps contacts moving.',
    'From each lookup failure, set a queue whose ID is fixed in the flow (not read from an attribute), then transfer.', SRC.lambdaBlock, (ctx, r) => {
      for (const f of ctx.flows) {
        const ns = [...f.nodes.values()];
        if (!ns.some(n => n.type === 'UpdateContactTargetQueue' && !staticId(n.params.QueueId))) continue;
        for (const n of ns) {
          if (n.type !== 'InvokeLambdaFunction' && !(n.type === 'UpdateContactTargetQueue' && !staticId(n.params.QueueId))) continue;
          r.seen(); const from = n.edges.filter(e => e.kind === 'error').map(e => e.to), s = reach(f, from);
          if (![...s].some(id => { const m = f.nodes.get(id); return (m.type === 'UpdateContactTargetQueue' && staticId(m.params.QueueId)) || m.type === 'TransferToFlow' || m.type === 'InvokeFlowModule'; }))
            hit(r, f, n, from.length ? `If ${what(n)} fails, no path leads to a fixed default queue.` : `${what(n)} has no failure path, so nothing leads to a default queue.`);
        }
      }
    }, '{\n  "Identifier": "safe-default",\n  "Type": "UpdateContactTargetQueue",\n  "Parameters": { "QueueId": "${default_queue_arn}" },\n  "Transitions": { "NextAction": "transfer" }\n}'],
  ['CF-008', 'fallback', 'high', 'community', 'Every decision has a default branch',
    'A value nobody planned for, such as a new line of business code, needs a route.',
    'Add a NoMatchingCondition branch that goes to the default route.', SRC.linter, (ctx, r) =>
      each(ctx, r, BRANCHING, (f, n) => { if (n.type === 'GetParticipantInput' && String(n.params.StoreInput).toLowerCase() === 'true') return; if (!n.errors.includes('NoMatchingCondition')) hit(r, f, n, `${what(n)} has no NoMatchingCondition branch.`); })],
  ['CF-009', 'fallback', 'high', 'community', 'Input blocks handle a member who does not answer',
    'Without a time-out branch, a silent member gets stuck or dropped.',
    'Add an InputTimeLimitExceeded branch: ask again once or twice, then go to the default route.', SRC.linter, (ctx, r) =>
      each(ctx, r, ['GetParticipantInput'], (f, n) => { if (!n.errors.includes('InputTimeLimitExceeded') && String(n.params.StoreInput).toLowerCase() !== 'true') hit(r, f, n, `${what(n)} has no InputTimeLimitExceeded branch.`); })],
  ['CF-010', 'stability', 'high', 'team', 'Loops have a limit',
    'A retry with no counter can run until the contact expires. It holds a chat slot and calls the same Lambda again and again.',
    'Use a Loop block with a fixed count and send the finished branch to the default route.', SRC.chat, (ctx, r) => {
      for (const f of ctx.flows) { r.seen(); for (const c of cycles(f)) { const ns = c.map(id => f.nodes.get(id)); if (ns.some(n => n.type === 'Loop' || n.type === 'Wait' || (n.type === 'Compare' && /count|retry|attempt|tries/i.test(JSON.stringify(n.params))))) continue; const n = ns.find(x => x.type === 'InvokeLambdaFunction') || ns[ns.length - 1]; hit(r, f, n, `${ns.length} block${ns.length > 1 ? 's repeat' : ' repeats'} with no counter: ${ns.map(x => x.label || x.type).reverse().slice(0, 4).join(' → ')}.`); } }
    }],
  ['CF-011', 'code', 'low', 'team', 'No unreachable blocks',
    'Dead blocks confuse reviewers and hide the real path.', 'Delete them, or connect them if they were meant to run.', SRC.chat, (ctx, r) => {
      for (const f of ctx.flows) { if (!f.nodes.has(f.start)) continue; r.seen(); const s = reach(f, f.start); for (const n of f.nodes.values()) if (!s.has(n.id)) hit(r, f, n, `${what(n)} can never run.`); }
    }],
  ['CF-012', 'stability', 'critical', 'aws', 'Every branch points to a block that exists',
    'A branch to a missing block fails at import or ends the contact.', 'Correct the NextAction value or restore the block.', SRC.toQueueApi, (ctx, r) =>
      each(ctx, r, null, (f, n) => { for (const e of n.edges) if (!f.nodes.has(e.to)) hit(r, f, n, `${what(n)} points to "${e.to}", which does not exist.`); })],
  ['CF-013', 'stability', 'high', 'team', 'No dead ends',
    'A block with no next step stops the flow with the member still waiting.', 'Connect it to the next block, or to an explicit Disconnect.', SRC.chat, (ctx, r) =>
      each(ctx, r, null, (f, n) => { if (!n.next && !n.conditions.length && ![...END, 'TransferToFlow', 'TransferContactToQueue', 'DequeueContactAndTransferToQueue', 'TransferParticipantToThirdParty', 'Compare', 'DistributeByPercentage'].includes(n.type)) hit(r, f, n, `${what(n)} has no next block.`); })],
  ['CF-014', 'stability', 'critical', 'aws', 'Lambda time limit is within what Connect allows',
    'Connect waits at most 8 seconds for a synchronous Lambda and 60 seconds for an asynchronous one.',
    'Set 3 to 5 seconds for synchronous calls. Move slow work to asynchronous mode with a Wait block and Load Lambda result.', SRC.lambdaBlock, (ctx, r) =>
      each(ctx, r, ['InvokeLambdaFunction'], (f, n) => { const s = +(n.params.InvocationTimeLimitSeconds || 3), max = isAsync(n) ? 60 : 8; if (s > max) hit(r, f, n, `${what(n)} asks for ${s} seconds; the limit is ${max}.`); })],
  ['CF-015', 'performance', 'high', 'aws', 'Back-to-back Lambdas stay under 20 seconds',
    'Connect limits a run of Lambdas to 20 seconds in total. The member hears or sees nothing during it.',
    'Combine the lookups into one resolver, or put a short message between them.', SRC.lambdaFn, (ctx, r) => {
      for (const f of ctx.flows) {
        const L = [...f.nodes.values()].filter(n => n.type === 'InvokeLambdaFunction' && !isAsync(n)); if (L.length < 2) continue; r.seen();
        const cost = n => n.type === 'InvokeLambdaFunction' && !isAsync(n) ? Math.min(8, +(n.params.InvocationTimeLimitSeconds || 3)) : 0;
        const memo = new Map(), walk = (id, path) => {
          const n = f.nodes.get(id); if (!n || path.has(id) || TALKS.includes(n.type)) return [0, 0];
          if (memo.has(id)) return memo.get(id);
          path.add(id); let b = [0, 0]; for (const e of n.edges) { const x = walk(e.to, path); if (x[0] > b[0]) b = x; } path.delete(id);
          const v = [b[0] + cost(n), b[1] + (cost(n) ? 1 : 0)]; memo.set(id, v); return v;
        };
        let worst = null; for (const n of L) { const [s, c] = walk(n.id, new Set()); if (c > 1 && s > ctx.config.lambdaChainSeconds && (!worst || s > worst.s)) worst = { s, c, n }; }
        if (worst) hit(r, f, worst.n, `${worst.c} Lambdas in a row can take ${worst.s} seconds, starting at ${what(worst.n)}.`);
      }
    }],
  ['CF-016', 'stability', 'high', 'aws', 'No hard-coded account or Region in flows',
    'A fixed ARN breaks when the flow moves to another environment or runs in the second Region.',
    'Use templatefile() placeholders filled by Terraform, one value per environment and Region.', SRC.acgr, (ctx, r) =>
      each(ctx, r, null, (f, n) => { const m = /arn:aws[\w-]*:[\w-]+:([a-z]{2}-[a-z]+-\d):(\d{12})/.exec(JSON.stringify(n.params)); if (m) hit(r, f, n, `${what(n)} is fixed to ${m[1]} and one AWS account.`); }),
    '"LambdaFunctionARN": "${resolver_lambda_arn}"'],
  ['CF-017', 'stability', 'high', 'aws', 'Flow logging is switched on',
    'Without flow logs nobody can say why a contact took a path. Security Hub control Connect.2 checks logging on the instance.',
    'Add Set logging behavior (Enabled) as the first block. Switch it off around blocks that handle sensitive values.', SRC.shConnect, (ctx, r) => {
      for (const f of ctx.flows) { if (f.isModule) continue; r.seen(); if (![...f.nodes.values()].some(n => n.type === 'UpdateFlowLoggingBehavior' && /enabled/i.test(JSON.stringify(n.params)))) hit(r, f, null, 'This flow never enables flow logging.'); }
    }],
  ['CF-018', 'security', 'critical', 'aws', 'No member data in contact attributes',
    'Attributes are copied into contact records, streams, logs and analytics. Member data placed there spreads to all of them.',
    'Store an opaque reference in the attribute and look the member up in Lambda when needed.', SRC.pii, (ctx, r) =>
      each(ctx, r, ['UpdateContactAttributes', 'TagContact', 'UpdateContactData'], (f, n) => { const keys = Object.keys(n.params.Attributes || n.params.Tags || n.params); const bad = keys.filter(k => ctx.phi.test(k)); if (bad.length) hit(r, f, n, `${what(n)} stores ${bad.join(', ')}.`); })],
  ['CF-019', 'security', 'critical', 'aws', 'Sensitive keypad input is encrypted',
    'Digits collected without encryption appear in plain text in attributes and flow logs.',
    'Turn on encryption in Store customer input with a public key, and decrypt only in the Lambda that needs it.', SRC.pii, (ctx, r) =>
      each(ctx, r, ['GetParticipantInput'], (f, n) => { if (String(n.params.StoreInput).toLowerCase() === 'true' && !/Encryption/.test(JSON.stringify(n.params)) && (ctx.phi.test(n.label) || /social security|card number|date of birth|member (id|number)|\bpin\b|account number/i.test(JSON.stringify(n.params)))) hit(r, f, n, `${what(n)} collects sensitive input without encryption.`); })],
  ['CF-020', 'errors', 'medium', 'aws', 'No array references to Lambda results',
    'Flows cannot read an array element, so the value is empty at run time and routing goes wrong.',
    'Return flat key and value pairs, or JSON objects without arrays.', SRC.lambdaFn, (ctx, r) =>
      each(ctx, r, null, (f, n) => { const m = /\$\.(External|LambdaInvocation)[\w.]*\[\d+\]/.exec(JSON.stringify([n.params, n.conditions])); if (m) hit(r, f, n, `${what(n)} reads ${m[0]}.`); })],
  ['CF-021', 'fallback', 'medium', 'aws', 'Queue and disconnect flows are set before queueing',
    'Without these, the default Connect flow plays while waiting, and chat clean-up or a survey never runs.',
    'Set the customer queue flow and the disconnect flow with event hooks before the transfer.', SRC.chat, (ctx, r) => {
      for (const f of ctx.flows) { const ns = [...f.nodes.values()], t = ns.find(toQueue); if (!t || f.isModule) continue; r.seen(); if (!ns.some(n => n.type === 'UpdateContactEventHooks')) hit(r, f, t, 'This flow transfers to a queue but sets no event hooks.'); }
    }],
  ['CF-022', 'fallback', 'medium', 'team', 'Opening hours are checked before queueing',
    'A contact queued after hours waits for agents who are not there.',
    'Add a Check hours of operation block, with a closed message and another option.', SRC.release, (ctx, r) => {
      for (const f of ctx.flows) { const ns = [...f.nodes.values()], t = ns.find(toQueue); if (!t || f.isModule) continue; r.seen(); if (!ns.some(n => n.type === 'CheckHoursOfOperation' || (/Lambda|Module/.test(n.type) && /hour|hoop|schedule|open/i.test(n.label + JSON.stringify(n.params))))) hit(r, f, t, 'No opening-hours check was found before this transfer.'); }
    }],
  ['CF-023', 'code', 'medium', 'team', 'Flows stay a manageable size',
    'Very large flows are hard to review and risky to change. The number is your team threshold, not an AWS limit.',
    'Split shared steps into flow modules.', SRC.modules, (ctx, r) => { for (const f of ctx.flows) { r.seen(); if (f.nodes.size > ctx.config.maxFlowBlocks) hit(r, f, null, `${f.nodes.size} blocks; your threshold is ${ctx.config.maxFlowBlocks}.`); } }],
  ['CF-024', 'latest', 'low', 'aws', 'Repeated steps are shared as modules',
    'The same blocks copied into several flows drift apart over time.',
    'Move them into a flow module. Since April 2026 modules work in every flow type and can call other modules.', SRC.modules, (ctx, r) => {
      if (ctx.flows.length < 2) return; r.seen(); const m = new Map();
      for (const f of ctx.flows) for (const n of f.nodes.values()) { const a = f.nodes.get(n.next), b = a && f.nodes.get(a.next); if (!b || [n, a, b].some(x => END.includes(x.type))) continue; const k = JSON.stringify([n, a, b].map(x => [x.type, x.params])); if (!m.has(k)) m.set(k, []); m.get(k).push([f, n, [n, a, b]]); }
      const done = new Set(); for (const v of m.values()) { const fs = [...new Set(v.map(x => x[0].name))]; if (fs.length < 2 || done.has(fs.join())) continue; done.add(fs.join()); hit(r, v[0][0], v[0][1], `The same steps (${v[0][2].map(x => x.type).join(' → ')}) appear in ${fs.join(' and ')}.`); }
    }],
  ['CF-025', 'latest', 'low', 'aws', 'Flows have automated tests',
    'Error branches are rarely tried by hand, so they break without anyone seeing.',
    'Add Connect test cases that force a Lambda time-out and a full queue. Chat is supported since March 2026.', SRC.testing, (ctx, r) => {
      if (!ctx.flows.length) return; r.seen(); if (!ctx.tests.some(t => /OverrideSystemBehavior|QueueAtCapacity|connect.*test-?case/i.test(t.text))) hit(r, ctx.flows[0], null, 'No flow test cases were found in the project.');
    }],
];
