import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LayoutSelector, summarize } from '../src/selector.js';

const wide = [1, 1, 1], head = [.3, 1, .4], hands = [.38, .4, .9];

test('depth feedback counts only registered pixels, including zero-density pixels', () => {
  const data = new Uint8Array([255,255,255,0, 0,255,102,1, 0,0,0,1, 255,0,51,2]);
  const result = summarize(data, 3, ['Head','Hands']);
  assert.deepEqual(result.scores, [1/3, 1/3, .2]);
  assert.equal(result.samples, 3);
  assert.equal(result.regions[0].share, 2/3);
  assert.deepEqual(summarize(new Uint8Array(4), 2, ['Body']).scores, [0,0]);
});

test('dwell requires sustained new observations, not just elapsed frames', () => {
  const s = new LayoutSelector();
  s.update(0, head);
  s.update(.3);
  assert.equal(s.to, 0);
  s.update(.01, wide);
  s.update(.1, head);
  s.update(.1, hands);
  assert.equal(s.to, 0);
  s.update(.16, hands);
  assert.equal(s.to, 2);
});

test('blend is continuous on a cut and settles before another switch', () => {
  const s = new LayoutSelector({ dwell: 0, fade: 1 });
  s.update(0, head);
  assert.equal(s.blend, 0);
  s.update(.5, hands);
  assert.deepEqual([s.from,s.to,s.blend], [0,1,.5]);
  s.update(.5, hands);
  assert.deepEqual([s.from,s.to,s.blend], [1,2,0]);
  s.update(1);
  assert.deepEqual([s.from,s.to,s.blend], [2,2,0]);
});

test('hysteresis, offscreen hold, fallback to body and manual override', () => {
  const s = new LayoutSelector({ dwell: 0, fade: 0 });
  s.update(0, [.93, 1]);
  assert.equal(s.to, 0);
  s.update(.5, head);
  s.update(.5, [.93, 1]);
  s.update(.5, []);
  assert.equal(s.to, 1);
  s.update(.5, wide);
  assert.equal(s.to, 0);
  s.pinned = 2;
  s.update(0, wide);
  assert.equal(s.to, 2);
  s.pinned = null;
  s.update(.1, wide);
  assert.equal(s.to, 0);
  assert.throws(() => s.update(-1, wide), RangeError);
  assert.throws(() => new LayoutSelector({ dwell: NaN }), RangeError);
});
