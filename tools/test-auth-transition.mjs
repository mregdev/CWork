import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';

// Exercise the hook's lifecycle and timers without network access or real accounts.
const source = ts.transpileModule(
  readFileSync(resolve(import.meta.dirname, '../hooks/use-auth-transition.ts'), 'utf8'),
  { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } },
).outputText;

function fixture({ reducedMotion = false } = {}) {
  const slots = [];
  const timers = new Map();
  let cursor = 0;
  let phase = 'idle';
  let cleanup;
  let mountEffect;
  let navigations = 0;
  let nextTimer = 0;
  const exports = {};
  runInNewContext(source, {
    exports,
    require(name) {
      assert.equal(name, 'react');
      return {
        useState: () => [phase, next => { phase = next; }],
        useRef(initial) { return slots[cursor++] ??= { current: initial }; },
        useEffect(effect) { mountEffect = effect; cleanup ??= effect(); },
      };
    },
    window: { matchMedia: () => ({ matches: reducedMotion }) },
    setTimeout(callback, duration) { const id = ++nextTimer; timers.set(id, { callback, duration }); return id; },
    clearTimeout(id) { timers.delete(id); },
  });
  return {
    render() { cursor = 0; return exports.useAuthTransition(); },
    navigate() { navigations++; },
    unmount() { cleanup(); },
    remountEffects() { cleanup(); cleanup = mountEffect(); },
    get phase() { return phase; },
    get navigations() { return navigations; },
    timers,
  };
}

test('duplicate submissions are blocked synchronously, before React rerenders', () => {
  const f = fixture();
  const auth = f.render();
  assert.equal(auth.begin(), true);
  assert.equal(auth.begin(), false);
  assert.equal(f.render().submitting, true);
  assert.equal(f.phase, 'submitting');
  assert.equal(f.timers.size, 0, 'a slow request must not start the success timer');
});

test('success waits 2800ms, schedules once and remains locked until navigation', () => {
  const f = fixture();
  const auth = f.render();
  auth.begin();
  auth.complete(() => f.navigate());
  auth.complete(() => f.navigate());
  assert.equal(f.phase, 'success');
  assert.equal(f.timers.size, 1);
  const timer = [...f.timers.values()][0];
  assert.equal(timer.duration, 2800);
  assert.equal(f.navigations, 0);
  assert.equal(auth.begin(), false);
  timer.callback();
  assert.equal(f.navigations, 1);
});

test('reduced motion skips the decorative wait', () => {
  const f = fixture({ reducedMotion: true });
  const auth = f.render();
  auth.begin();
  auth.complete(() => f.navigate());
  const timer = [...f.timers.values()][0];
  assert.equal(timer.duration, 0);
  timer.callback();
  assert.equal(f.navigations, 1);
});

test('failure releases the form immediately and allows a successful retry', () => {
  const f = fixture();
  const auth = f.render();
  auth.begin();
  assert.equal(auth.fail(), true);
  assert.equal(f.phase, 'idle');
  assert.equal(f.timers.size, 0);
  assert.equal(auth.begin(), true);
  auth.complete(() => f.navigate());
  assert.equal(f.phase, 'success');
});

test('unmount during the animation cancels navigation, including already queued callbacks', () => {
  const f = fixture();
  const auth = f.render();
  auth.begin();
  auth.complete(() => f.navigate());
  const timer = [...f.timers.values()][0];
  f.unmount();
  assert.equal(f.timers.size, 0);
  timer.callback();
  assert.equal(f.navigations, 0);
});

test('a late response after unmount cannot set state, start a timer, or navigate', () => {
  const f = fixture();
  const auth = f.render();
  auth.begin();
  f.unmount();
  auth.complete(() => f.navigate());
  assert.equal(auth.fail(), false);
  assert.equal(auth.begin(), false);
  assert.equal(f.timers.size, 0);
  assert.equal(f.phase, 'submitting');
});

test('React strict-mode effect replay does not leave the form locked', () => {
  const f = fixture();
  const auth = f.render();
  f.remountEffects();
  assert.equal(auth.begin(), true);
  auth.complete(() => f.navigate());
  assert.equal(f.timers.size, 1);
});
