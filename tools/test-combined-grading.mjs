import { test } from 'node:test';
import assert from 'node:assert/strict';
import { assessCombined } from '../lib/grading-policy.ts';

const pendingMethodResult = {
  module: 'c00',
  outcome: 'passed',
  score: 50,
  passed: 4,
  total: 8,
  results: [
    { id: 'ex00', title: 'ft_putchar', status: 'passed', stage: 'complete', message: '', durationMs: 1 },
    { id: 'ex01', title: 'ft_print_alphabet', status: 'failed', stage: 'review', message: '', durationMs: 1 },
    { id: 'ex02', title: 'ft_print_reverse_alphabet', status: 'passed', stage: 'complete', message: '', durationMs: 1 },
    { id: 'ex03', title: 'ft_print_numbers', status: 'passed', stage: 'complete', message: '', durationMs: 1 },
    { id: 'ex04', title: 'ft_is_negative', status: 'passed', stage: 'complete', message: '', durationMs: 1 },
  ],
};

test('only the submitted method-review criterion must be confirmed', () => {
  const accepted = assessCombined(pendingMethodResult, 70, true);
  assert.equal(accepted.score, 60);
  assert.equal(accepted.outcome, 'passed');
});

test('an unconfirmed method-review criterion blocks the final grade', () => {
  const rejected = assessCombined(pendingMethodResult, 99, false);
  assert.equal(rejected.outcome, 'revision');
  assert.match(rejected.reason, /tüm kontrol maddeleri doğrulanmadı/u);
});

test('automatic bonus is added after the 0-100 peer average', () => {
  const bonusResult = {
    ...pendingMethodResult,
    module: 'c01',
    score: 125,
    results: pendingMethodResult.results.map(item => ({ ...item, stage: 'complete', status: 'passed' })),
  };
  assert.equal(assessCombined(bonusResult, 100, true).score, 125);
  assert.equal(assessCombined(bonusResult, 80, true).score, 115);
});

test('fractional automatic and combined bonus marks are floored', () => {
  const bonusResult = {
    ...pendingMethodResult,
    module: 'c01',
    score: 112,
    results: pendingMethodResult.results.map(item => ({ ...item, stage: 'complete', status: 'passed' })),
  };
  assert.equal(assessCombined(bonusResult, 99, true).score, 111);
});
