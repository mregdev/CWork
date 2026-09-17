import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getGradingProfile, minimumPassingExercises, scoreAutomatedResults } from '../lib/grading-policy-data.mjs';

const expected = { shell00: 4, shell01: 4, c00: 5, c01: 5, c02: 9, c03: 4, c04: 3, c05: 7, c06: 2, c07: 3, c08: 5, c09: 2 };
for (const [id, minimum] of Object.entries(expected)) {
  test(`${id}: first ${minimum} exercises reach the automatic pass threshold`, () => {
    const profile = getGradingProfile(id);
    const ids = profile.weights.map((_, i) => `ex${String(i).padStart(2, '0')}`);
    const results = count => ids.slice(0, count).map(id => ({ id, status: 'passed', stage: 'complete' }));
    assert.equal(minimumPassingExercises(id), minimum);
    assert.equal(scoreAutomatedResults(id, ids, results(minimum)).outcome, 'passed');
    assert.equal(scoreAutomatedResults(id, ids, results(minimum - 1)).outcome, 'revision');
    assert.equal(scoreAutomatedResults(id, ids, results(minimum).slice(1)).outcome, 'revision');
  });
}
test('unsupported projects and changed thresholds are not guessed', () => {
  assert.equal(minimumPassingExercises('unknown'), null);
  assert.equal(minimumPassingExercises('c00', 100), 8);
  assert.equal(minimumPassingExercises('c00', 101), null);
});
