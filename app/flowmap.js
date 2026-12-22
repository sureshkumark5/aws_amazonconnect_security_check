// Draws a contact flow and works out what happens to the member when a block fails.
const W = 196, H = 48, GX = 28, GY = 30;
const ENDS = /^(DisconnectParticipant|EndFlow)/, SAYS = /^(MessageParticipant|GetParticipantInput|ConnectParticipantWithLexBot|ShowView)$/;
const NAMES = { InvokeLambdaFunction: 'Call Lambda', UpdateContactTargetQueue: 'Set queue', TransferContactToQueue: 'Transfer to queue', DisconnectParticipant: 'Disconnect', MessageParticipant: 'Send message', UpdateContactAttributes: 'Set attributes', ConnectParticipantWithLexBot: 'Lex bot', Compare: 'Decide', CheckHoursOfOperation: 'Check hours', UpdateFlowLoggingBehavior: 'Set logging', UpdateContactEventHooks: 'Set event flows', GetParticipantInput: 'Get input', InvokeFlowModule: 'Run module', CheckVoiceId: 'Voice ID' };
export const nice = t => NAMES[t] || t.replace(/([a-z])([A-Z])/g, '$1 $2');
const title = n => n.label || nice(n.type);

export function layout(flow) {
  const level = new Map(), stack = new Set(), order = [];
  const topo = id => { if (stack.has(id) || order.includes(id) || !flow.nodes.has(id)) return; stack.add(id); for (const e of flow.nodes.get(id).edges) topo(e.to); stack.delete(id); order.push(id); };
  topo(flow.start); order.reverse(); const pos = new Map(order.map((id, i) => [id, i]));
  for (const id of order) level.set(id, level.get(id) || 0);
  for (const id of order) for (const e of flow.nodes.get(id).edges) if (pos.has(e.to) && pos.get(e.to) > pos.get(id)) level.set(e.to, Math.max(level.get(e.to), level.get(id) + 1));
  const max = Math.max(0, ...level.values()); for (const id of flow.nodes.keys()) if (!level.has(id)) level.set(id, max + 1);
  const rows = []; for (const [id, l] of level) (rows[l] = rows[l] || []).push(id);
  const wide = Math.max(...rows.map(r => r ? r.length : 0)), left = 90, xy = new Map();
  rows.forEach((r, l) => (r || []).forEach((id, i) => xy.set(id, [left + ((wide - r.length) / 2 + i) * (W + GX), 20 + l * (H + GY)])));
  const right = left + wide * (W + GX) - GX;
  return { xy, level, left, right, w: right + 150, h: 20 + rows.length * (H + GY) };
}

export function onFailure(flow, id) {
  const n = flow.nodes.get(id), first = n.edges.find(e => e.kind === 'error' && e.label === 'NoMatchingError') || n.edges.find(e => e.kind === 'error');
  if (!first) return { ids: [], text: 'No failure branch. The contact ends without a message.', bad: true };
  const ids = []; let cur = first.to, said = false, queue = '';
  while (cur && flow.nodes.has(cur) && !ids.includes(cur) && cur !== id) {
    ids.push(cur); const m = flow.nodes.get(cur);
    if (SAYS.test(m.type)) said = true;
    if (m.type === 'UpdateContactTargetQueue') queue = /^\$\./.test(String(m.params.QueueId || '')) ? 'usual' : 'default';
    if (/ToQueue$/.test(m.type)) return { ids, text: queue ? `The member still reaches the ${queue} queue.` : 'The transfer runs with no queue set, so it is likely to fail.', bad: !queue };
    if (ENDS.test(m.type)) return { ids, text: said ? 'The member is told what to do, and then the contact ends.' : 'The contact is dropped with no message.', bad: !said };
    if (/^(TransferToFlow|InvokeFlowModule)$/.test(m.type)) return { ids, text: 'The contact moves to another flow or module.', bad: false };
    // A Loop block gives up in the end, so follow the way out, not the retry.
    if (m.type === 'Loop') { cur = (m.edges.find(e => /done/i.test(e.label)) || {}).to || m.next; continue; }
    cur = m.next || (m.edges.find(e => e.kind === 'condition') || m.edges[0] || {}).to;
  }
  return { ids, text: cur === id ? 'It goes back to the same block with no limit, so the member is stuck.' : ids.includes(cur) ? 'The contact goes round in a loop.' : 'The path stops with the member still waiting.', bad: true };
}

export function draw(flow, worst, sel, esc) {
  const { xy, level, left, right, w, h } = layout(flow), f = sel ? onFailure(flow, sel) : null, trail = f ? [sel, ...f.ids] : [];
  const hot = (a, b) => { const i = trail.indexOf(a); return i >= 0 && trail[i + 1] === b; };
  let p = '', g = '';
  for (const [id, n] of flow.nodes) {
    const [x, y] = xy.get(id), t = title(n);
    for (const e of n.edges) {
      if (!xy.has(e.to)) continue; const [a, b] = xy.get(e.to), span = level.get(e.to) - level.get(id), my = y + H / 2, ty = b + H / 2;
      // Next level: straight down. Skipping levels: round the right side. Going back: round the left side.
      const lane = span > 0 ? right + 14 + Math.min(120, span * 11) : left - 14 - Math.min(66, -span * 14);
      const d = span === 1 ? `M${x + W / 2} ${y + H}C${x + W / 2} ${y + H + 18} ${a + W / 2} ${b - 18} ${a + W / 2} ${b}` : span > 0 ? `M${x + W} ${my}C${lane} ${my} ${lane} ${my + 10} ${lane} ${(my + ty) / 2}S${lane} ${ty} ${a + W} ${ty}` : `M${x} ${my}C${lane} ${my} ${lane} ${my} ${lane} ${(my + ty) / 2 + (span ? 0 : 14)}S${lane} ${ty} ${a} ${ty + (span ? 0 : 10)}`;
      p += `<path class="${e.kind}${hot(id, e.to) ? ' hot' : ''}" d="${d}"><title>${esc(e.kind === 'error' ? e.label : e.label || 'Next')}</title></path>`;
    }
    g += `<g class="n ${worst.get(id) || ''}${id === sel ? ' sel' : trail.includes(id) ? ' trail' : ''}" data-n="${esc(id)}" tabindex="0" role="button" aria-label="${esc(t + ', ' + nice(n.type) + (worst.get(id) ? ', ' + worst.get(id) + ' finding' : ''))}" transform="translate(${x} ${y})"><rect width="${W}" height="${H}" rx="6"/><text x="12" y="21">${esc(t.length > 21 ? t.slice(0, 20) + '…' : t)}</text><text class="ty" x="12" y="39">${esc(nice(n.type).slice(0, 24))}</text></g>`;
  }
  return `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="group" aria-label="Map of ${esc(flow.name)}">${p}${g}</svg>`;
}
