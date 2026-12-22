import test from 'node:test';
import assert from 'node:assert/strict';
import { scan } from '../engine/index.js';
import { onFailure } from '../app/flowmap.js';
import { BEFORE, AFTER } from '../app/samples.js';
const flow = s => scan(s, {}, '2026-12-22').flows.find(f => f.name === 'master-chat-flow');

test('every routing block in the flawed sample loses the contact', () => {
  const f = flow(BEFORE); for (const id of ['get-config', 'get-hours', 'get-wait-time', 'ask-bot', 'set-queue', 'transfer']) assert.ok(onFailure(f, id).bad, id);
  assert.match(onFailure(f, 'ask-bot').text, /same block/);
});
test('every routing block in the fixed sample is safe', () => {
  const f = flow(AFTER); for (const id of ['check-hours', 'resolve-route', 'ask-bot', 'set-queue', 'safe-default', 'transfer']) assert.ok(!onFailure(f, id).bad, id);
  assert.match(onFailure(f, 'resolve-route').text, /default queue/);
});
