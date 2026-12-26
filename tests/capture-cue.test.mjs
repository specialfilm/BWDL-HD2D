import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isCaptureEvent } from '../src/tacticalhud.js';

test('capture cue recognizes every white-battle capture path', () => {
  for (const ev of [
    { type: 'capture' },
    { type: 'attack', spared: 'captured' },
    { type: 'exit', pursuit: { fell: 'captured' } },
    { type: 'duelEnd', res: { captured: 22 } },
    { type: 'duelEnd', res: { surrendered: 22 } },
    { type: 'duelEnd', res: { surrendered: 22, defected: 22 } },
  ]) assert.equal(isCaptureEvent(ev), true, JSON.stringify(ev));

  for (const ev of [
    { type: 'attack' },
    { type: 'exit', pursuit: { fell: 'dead' } },
    { type: 'duelEnd', res: { dead: 22 } },
  ]) assert.equal(isCaptureEvent(ev), false, JSON.stringify(ev));
});
