import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  LEGACY_GRADING_POLICY_VERSION,
  BONUS_GRADING_POLICY_VERSION,
  getGradingProfile,
  getGradingProfileForVersion,
  minimumPassingExercises,
  scoreAutomatedResults,
  scoreWithProfile,
} from '../lib/grading-policy-data.mjs';

const expected = { shell00: 4, shell01: 4, c00: 6, c01: 7, c02: 9, c03: 4, c04: 4, c05: 6, c06: 2, c07: 3, c08: 5, c09: 3 };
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
  assert.equal(minimumPassingExercises('c04', 50), 4);
});

const bonusProjects = {
  c01: ['ex07', 'ex08'],
  c02: ['ex10', 'ex11'],
  c05: ['ex07'],
};

for (const [id, bonusExercises] of Object.entries(bonusProjects)) {
  test(`${id}: mandatory work reaches 100 and the final bonus reaches 125`, () => {
    const profile = getGradingProfile(id);
    const ids = profile.weights.map((_, index) => `ex${String(index).padStart(2, '0')}`);
    const passed = selected => selected.map(exerciseId => ({
      id: exerciseId,
      status: 'passed',
      stage: 'complete',
    }));
    assert.deepEqual(profile.bonusExercises, bonusExercises);
    assert.equal(profile.maxScore, 125);
    const mandatory = ids.filter(item => !bonusExercises.includes(item));
    assert.equal(scoreAutomatedResults(id, ids, passed(mandatory)).score, 100);
    if (bonusExercises.length > 1)
      assert.equal(scoreAutomatedResults(id, ids, passed([...mandatory, bonusExercises[0]])).score, 112);
    assert.equal(scoreAutomatedResults(id, ids, passed(ids)).score, 125);
  });
}

test('projects without a declared bonus remain capped at 100', () => {
  const profile = getGradingProfile('c08');
  const ids = profile.weights.map((_, index) => `ex${String(index).padStart(2, '0')}`);
  const results = ids.map(id => ({ id, status: 'passed', stage: 'complete' }));
  assert.equal(profile.maxScore, 100);
  assert.equal(scoreAutomatedResults('c08', ids, results).score, 100);
});

test('saved v2 submissions remain valid after the bonus policy migration', () => {
  const profile = getGradingProfileForVersion('c01', LEGACY_GRADING_POLICY_VERSION);
  const ids = profile.weights.map((_, index) => `ex${String(index).padStart(2, '0')}`);
  const results = ids.slice(0, 5).map(id => ({
    id,
    status: 'passed',
    stage: 'complete',
  }));
  const grade = scoreWithProfile(profile, ids, results);
  assert.equal(profile.maxScore, 100);
  assert.deepEqual(profile.bonusExercises, []);
  assert.equal(grade.score, 50);
  assert.equal(grade.outcome, 'passed');
});

test('saved v3 bonus submissions keep their original threshold and weights', () => {
  const profile = getGradingProfileForVersion('c01', BONUS_GRADING_POLICY_VERSION);
  const ids = profile.weights.map((_, index) => `ex${String(index).padStart(2, '0')}`);
  const results = ids.slice(0, 5).map(id => ({ id, status: 'passed', stage: 'complete' }));
  const grade = scoreWithProfile(profile, ids, results);
  assert.equal(profile.passScore, 50);
  assert.equal(grade.score, 50);
  assert.equal(grade.outcome, 'passed');
});

test('behaviorally correct work awaiting method review reaches peer evaluation', () => {
  const profile = getGradingProfile('c00');
  const ids = profile.weights.map((_, i) => `ex${String(i).padStart(2, '0')}`);
  const results = ids.slice(0, 6).map((id, index) => index === 1
    ? { id, status: 'failed', stage: 'review' }
    : { id, status: 'passed', stage: 'complete' });
  const grade = scoreAutomatedResults('c00', ids, results);
  assert.equal(grade.score, 65);
  assert.equal(grade.pendingReview, true);
  assert.equal(grade.outcome, 'passed');
});

test('hard blockers and real gaps still fail even when the point threshold is reached', () => {
  const profile = getGradingProfile('c00');
  const ids = profile.weights.map((_, i) => `ex${String(i).padStart(2, '0')}`);
  const blocked = ids.slice(0, 6).map((id, index) => index === 1
    ? { id, status: 'failed', stage: 'rules' }
    : { id, status: 'passed', stage: 'complete' });
  assert.equal(scoreAutomatedResults('c00', ids, blocked).outcome, 'revision');
  assert.equal(scoreAutomatedResults('c00', ids, blocked.filter((item) => item.id !== 'ex01')).outcome, 'revision');
});
