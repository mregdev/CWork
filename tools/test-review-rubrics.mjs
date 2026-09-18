import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { cTests } from './runner/c-tests.mjs';
import { shellTests } from './runner/shell-tests.mjs';

const root = resolve(import.meta.dirname, '..');
const cache = new Map();
function load(name) {
  name = name.replaceAll('\\', '/').replace(/\.ts$/u, '');
  if (cache.has(name)) return cache.get(name);
  const exports = {};
  cache.set(name, exports);
  const source = ts.transpileModule(readFileSync(resolve(root, `${name}.ts`), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  runInNewContext(source, {
    exports,
    require: (specifier) => load(specifier.startsWith('@/')
      ? specifier.slice(2)
      : resolve(dirname(name), specifier).slice(root.length + 1)),
  });
  return exports;
}

const { piscineModules, mainMilestones, cursusProjectId } = load('lib/curriculum-data');
const { projectRubric } = load('lib/project-reviews');

for (const module of piscineModules) {
  test(`${module.id} değerlendirme formu tam olarak 100 puan`, () => {
    const rubric = projectRubric('piscine', module.id);
    assert.ok(rubric.criteria.length > 0);
    assert.equal(rubric.criteria.reduce((sum, criterion) => sum + criterion.points, 0), 100);
    assert.equal(new Set(rubric.criteria.map((criterion) => criterion.id)).size, rubric.criteria.length);
    assert.ok(rubric.criteria.every((criterion) => Number.isInteger(criterion.points) && criterion.points > 0));
  });
}

for (const project of mainMilestones.flatMap((milestone) => milestone.projects)) {
  test(`${project} değerlendirme formu tam olarak 100 puan`, () => {
    const rubric = projectRubric('cursus', cursusProjectId(project));
    assert.ok(rubric.criteria.length > 0);
    assert.equal(rubric.criteria.reduce((sum, criterion) => sum + criterion.points, 0), 100);
  });
}

for (const module of piscineModules.filter((item) => item.id !== 'c00')) {
  test(`${module.id} test motoru subject tanımıyla hizalı`, () => {
    const runnerExercises = cTests[module.id] ?? shellTests[module.id];
    assert.ok(runnerExercises);
    assert.equal(runnerExercises.length, module.exercises.length);
    for (const [index, exercise] of module.exercises.entries()) {
      const runner = runnerExercises[index];
      assert.equal(runner.id, exercise.id);
      assert.equal(runner.title, exercise.title);
      assert.deepEqual(
        [...(runner.files?.length ? runner.files : [runner.file])],
        [...(exercise.files?.length ? exercise.files : [exercise.file])],
      );
    }
  });
}
