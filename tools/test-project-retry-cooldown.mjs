import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';

const root = resolve(import.meta.dirname, '..');

function fixture() {
  const sql = new DatabaseSync(':memory:');
  sql.exec('PRAGMA foreign_keys=ON');
  for (const file of readdirSync(resolve(root, 'drizzle')).filter((name) => name.endsWith('.sql')).sort())
    sql.exec(readFileSync(resolve(root, 'drizzle', file), 'utf8'));
  const startedAt = '2026-09-18T10:00:00.000Z';
  for (const id of ['student', 'other'])
    sql.prepare(`INSERT INTO users(id,username,username_normalized,display_name,password_salt,password_hash,password_iterations,role,created_at)
      VALUES (?,?,?,?,?,?,1,'member',?)`).run(id, id, id, id, 'test', 'test', startedAt);
  const db = {
    prepare(query) {
      let args = [];
      return {
        bind(...values) { args = values; return this; },
        async all() { return { results: sql.prepare(query).all(...args) }; },
      };
    },
  };
  const source = ts.transpileModule(
    readFileSync(resolve(root, 'lib/server/project-retry-cooldown.ts'), 'utf8'),
    { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } },
  ).outputText;
  const exports = {};
  runInNewContext(source, {
    exports,
    Date,
    require: (specifier) => {
      if (specifier === './db') return { getDb: () => db };
      if (specifier === '../profile-types') return {};
      throw new Error(`Unexpected import: ${specifier}`);
    },
  });
  return { sql, cooldown: exports, startedAt };
}

function addEvaluation(sql, { id, user = 'student', item = 'c00', outcome = 'revision', at }) {
  sql.prepare(`INSERT INTO evaluations(id,user_id,scope,item_id,outcome,score,summary,reviewer,created_at)
    VALUES (?,?,'piscine',?,?,0,'test','tester',?)`).run(id, user, item, outcome, at);
}

test('revision blocks only the same learner and project for fifteen minutes', async () => {
  const f = fixture();
  addEvaluation(f.sql, { id: 'failed', at: f.startedAt });
  const afterFiveMinutes = Date.parse(f.startedAt) + 5 * 60 * 1000;
  const blocked = await f.cooldown.projectRetryCooldowns('student', afterFiveMinutes);
  assert.equal(blocked.length, 1);
  assert.equal(blocked[0].itemId, 'c00');
  assert.equal(blocked[0].remainingSeconds, 600);
  assert.deepEqual(await f.cooldown.projectRetryCooldowns('other', afterFiveMinutes), []);
  assert.deepEqual(await f.cooldown.projectRetryCooldowns('student', Date.parse(f.startedAt) + 15 * 60 * 1000), []);
  f.sql.close();
});

test('a later peer revision restarts the project cooldown from the decision time', async () => {
  const f = fixture();
  addEvaluation(f.sql, { id: 'passed-runner', outcome: 'passed', at: f.startedAt });
  const decisionAt = '2026-09-18T10:20:00.000Z';
  f.sql.prepare(`INSERT INTO peer_reviews(id,evaluation_id,reviewer_id,status,rubric_json,created_at)
    VALUES ('review','passed-runner','other','completed','{}',?)`).run(f.startedAt);
  f.sql.prepare(`INSERT INTO evaluation_decisions(evaluation_id,peer_review_id,peer_score,score,outcome,policy_version,reason,created_at)
    VALUES ('passed-runner','review',0,0,'revision','test','retry',?)`).run(decisionAt);
  const blocked = await f.cooldown.projectRetryCooldowns('student', Date.parse(decisionAt) + 60_000);
  assert.equal(blocked[0].remainingSeconds, 840);
  assert.equal(blocked[0].availableAt, '2026-09-18T10:35:00.000Z');
  f.sql.close();
});

test('a manager invalidation also uses its finalization timestamp', async () => {
  const f = fixture();
  addEvaluation(f.sql, { id: 'moderated', outcome: 'passed', at: f.startedAt });
  const actionAt = '2026-09-18T11:00:00.000Z';
  f.sql.prepare(`INSERT INTO evaluation_admin_actions(evaluation_id,admin_id,action,score_override,reason,created_at)
    VALUES ('moderated','other','invalidated',0,'test',?)`).run(actionAt);
  const blocked = await f.cooldown.projectRetryCooldowns('student', Date.parse(actionAt));
  assert.equal(blocked[0].remainingSeconds, 900);
  f.sql.close();
});
