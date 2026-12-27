import test from 'node:test';
import assert from 'node:assert/strict';
import { easeOutQuart, interpolateCounterValue } from './animation';

test('easeOutQuart clamps input and eases monotonically from 0 to 1', () => {
  assert.equal(easeOutQuart(-0.5), 0);
  assert.equal(easeOutQuart(0), 0);
  assert.equal(easeOutQuart(1), 1);
  assert.equal(easeOutQuart(1.5), 1);
  assert.ok(easeOutQuart(0.25) > 0.25);
  assert.ok(easeOutQuart(0.5) > easeOutQuart(0.25));
  assert.ok(easeOutQuart(0.75) > easeOutQuart(0.5));
});

test('interpolateCounterValue interpolates integers cleanly in both directions', () => {
  assert.equal(interpolateCounterValue(0, 131, 0), 0);
  assert.equal(interpolateCounterValue(0, 131, 1), 131);
  const mid = interpolateCounterValue(0, 100, 0.5);
  assert.ok(mid > 50 && mid < 100);
  const down = interpolateCounterValue(100, 20, 0.5);
  assert.ok(down < 60 && down > 20);
});
