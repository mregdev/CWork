import { test } from 'node:test';
import assert from 'node:assert/strict';
import { piscineTimeProgress } from '../lib/piscine-time-progress.mjs';

const day = 86400000;
const start = Date.parse('2026-09-18T12:00:00Z');
function timer(duration, adjustment = 0) {
  return { running: true, expired: false, startedAt: new Date(start).toISOString(),
    endsAt: new Date(start + duration * day).toISOString(),
    effectiveEndsAt: new Date(start + (duration + adjustment) * day).toISOString() };
}
function close(actual, expected) { assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} != ${expected}`); }
test('new 3-day pool: subtracting one then two days fills one then two thirds', () => {
  close(piscineTimeProgress(timer(3), start).elapsedRatio, 0);
  close(piscineTimeProgress(timer(3, -1), start).elapsedRatio, 1/3);
  close(piscineTimeProgress(timer(3, -2), start).elapsedRatio, 2/3);
});
test('elapsed time and removed days add together', () => {
  close(piscineTimeProgress(timer(3, -1), start + day).elapsedRatio, 2/3);
});
test('adding ten days to a half-used ten-day pool moves the ring backwards', () => {
  close(piscineTimeProgress(timer(10), start + 5 * day).elapsedRatio, .5);
  close(piscineTimeProgress(timer(10, 10), start + 5 * day).elapsedRatio, .25);
});
test('undoing a deduction restores the original fill', () => {
  close(piscineTimeProgress(timer(3, -2), start).elapsedRatio, 2/3);
  close(piscineTimeProgress(timer(3), start).elapsedRatio, 0);
});
test('low-time color threshold is proportional for 60 and 90 days', () => {
  close(piscineTimeProgress(timer(60, -45), start).remainingRatio, .25);
  close(piscineTimeProgress(timer(90), start + 67.5 * day).remainingRatio, .25);
});
test('expired and negative deadlines are capped at a full circle', () => {
  close(piscineTimeProgress(timer(3), start + 4 * day).elapsedRatio, 1);
  close(piscineTimeProgress(timer(3, -4), start).elapsedRatio, 1);
});
test('stopped pool has no elapsed percentage and invalid dates never produce NaN', () => {
  close(piscineTimeProgress({...timer(3), running: false}, start).elapsedRatio, 0);
  close(piscineTimeProgress({...timer(3), endsAt: null}, start).elapsedRatio, 0);
});
