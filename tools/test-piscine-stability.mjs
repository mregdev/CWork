import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';

// Real migrations + SQLite transactions, with only authentication and runner
// metadata replaced. Never opens the application's local/production database.
const root = resolve(import.meta.dirname, '..');
const day = 86400000;
function fixture() {
  const sql = new DatabaseSync(':memory:');
  sql.exec('PRAGMA foreign_keys=ON');
  for (const file of readdirSync(resolve(root, 'drizzle')).filter(f => f.endsWith('.sql')).sort())
    sql.exec(readFileSync(resolve(root, 'drizzle', file), 'utf8'));
  const now = new Date().toISOString();
  for (const id of ['student', 'other', 'third', 'reviewer', 'admin', 'new'])
    sql.prepare(`INSERT INTO users(id,username,username_normalized,display_name,password_salt,password_hash,password_iterations,role,created_at)
      VALUES (?,?,?,?,?,?,1,?,?)`).run(id,id,id,id,'test','test',id==='admin'?'owner':'member',now);
  const db = { prepare(query) {
    let args = [];
    return { bind(...values) { args = values; return this; },
      async first() { return sql.prepare(query).get(...args) ?? null; },
      async all() { return { results: sql.prepare(query).all(...args) }; },
      execute() { return { meta: { changes: Number(sql.prepare(query).run(...args).changes) } }; },
      async run() { return this.execute(); },
    };
  }, async batch(statements) {
    sql.exec('BEGIN');
    try { const result = statements.map(s => s.execute()); sql.exec('COMMIT'); return result; }
    catch (e) { sql.exec('ROLLBACK'); throw e; }
  }};
  let actor = { id: 'reviewer', role: 'member' };
  class ProfileError extends Error { constructor(message,status) { super(message); this.status=status; } }
  const mocks = {
    'lib/server/db': { getDb: () => db },
    'lib/server/auth': { getActualSessionUser: async () => ({...actor, actualRole:actor.role, adminViewMode:'admin'}), isSameOrigin: () => true },
    'lib/server/profile-api': { profileApi: async (_, fn) => fn(actor), smallJson: async r => r.json() },
    'lib/server/profiles': { ProfileError },
    'lib/project-reviews': { projectInfo: () => ({title:'C00'}), projectRubric: () => ({version:'test',criteria:[]}) },
    'lib/evaluation-feedback': { isRunnerResult: () => true, applyFeedbackLevel: result => result },
    'lib/curriculum-data': { piscineModules: [{id:'c00',exercises:[]}], accessiblePiscineModuleIds: () => new Set(['c00']) },
  };
  const cache = new Map();
  function load(name) {
    name = name.replaceAll('\\','/').replace(/\.ts$/, '');
    if (mocks[name]) return mocks[name];
    if (cache.has(name)) return cache.get(name);
    const exports = {};
    cache.set(name,exports);
    const source = ts.transpileModule(readFileSync(resolve(root,name+'.ts'),'utf8'), {compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
    runInNewContext(source, { exports, crypto, Response, Date, console, TextDecoder, setTimeout, clearTimeout,
      require: spec => load(spec.startsWith('@/') ? spec.slice(2) : resolve(dirname(name),spec).slice(root.length+1)) });
    return exports;
  }
  function pool(extraDays=0) {
    sql.prepare(`UPDATE piscine_clock SET active=1,started_at=?,ends_at=?,duration_days=20 WHERE id=1`)
      .run(new Date(Date.now()-10*day).toISOString(),new Date(Date.now()+10*day).toISOString());
    for(const id of ['student','other','third','reviewer','admin']) {
      sql.prepare('INSERT INTO piscine_cycle_members VALUES (?,?)').run(id,now);
      sql.prepare('INSERT INTO piscine_time_adjustments(user_id,extra_days,updated_at,updated_by) VALUES (?,?,?,?)').run(id,extraDays,now,'admin');
    }
  }
  function request(id, owner='student') {
    sql.prepare(`INSERT INTO evaluations(id,user_id,scope,item_id,outcome,score,summary,reviewer,created_at)
      VALUES (?,?,'piscine','c00','passed',100,'test','legacy',?)`).run(id,owner,now);
    sql.prepare(`INSERT INTO evaluation_requests(id,evaluation_id,owner_id,status,created_at) VALUES (?,?,?,'open',?)`).run(id,id,owner,now);
  }
  return { sql,load,pool,request,now,actor: value => { actor=value; } };
}

test('subtracting days ends the cycle when every adjusted deadline has passed', async () => {
  const f=fixture(); f.pool(-15);
  const c=await f.load('lib/server/piscine-clock').readPiscineCycleState();
  assert.equal(c.ended,true); assert.ok(Date.parse(c.finalEndsAt)<Date.now()); f.sql.close();
});
test('an extension postpones the cycle, but an expired individual remains read-only', async () => {
  const f=fixture(); f.pool(-15);
  f.sql.prepare("UPDATE piscine_time_adjustments SET extra_days=10 WHERE user_id='other'").run();
  const m=f.load('lib/server/piscine-clock');
  assert.equal((await m.readPiscineCycleState()).ended,false);
  assert.equal((await m.piscineWriteAccess('student')).readOnly,true); f.sql.close();
});

test('simultaneous individual extensions are added, not overwritten', async () => {
  const f=fixture(); f.pool(); f.actor({id:'admin',role:'owner'});
  const api=f.load('app/api/admin/piscine/users/[id]/days/route');
  const extend=()=>api.PATCH(new Request('http://localhost/api/admin/piscine/users/student/days', {
    method:'PATCH',headers:{'content-type':'application/json'},body:JSON.stringify({deltaDays:5}),
  }),{params:Promise.resolve({id:'student'})});
  const responses=await Promise.all([extend(),extend()]);
  assert.ok(responses.every(r=>r.ok));
  assert.equal(f.sql.prepare("SELECT extra_days FROM piscine_time_adjustments WHERE user_id='student'").get().extra_days,10);
  assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM admin_activity').get().n,2);
  f.sql.close();
});
test('non-members cannot bypass active/published pools; stopping and Common Core lift the restriction', async () => {
  const f=fixture(); f.pool(); const m=f.load('lib/server/piscine-clock');
  assert.equal((await m.piscineWriteAccess('new')).readOnly,true);
  f.sql.prepare('UPDATE piscine_clock SET results_published_at=?').run(f.now);
  assert.equal((await m.piscineWriteAccess('new')).readOnly,true);
  f.sql.prepare("INSERT INTO progress(user_id,scope,item_id,status,updated_at) VALUES ('new','cursus','m0','active',?)").run(f.now);
  assert.equal((await m.piscineWriteAccess('new')).readOnly,false);
  f.sql.exec('UPDATE piscine_clock SET active=0');
  assert.equal((await m.piscineWriteAccess('student')).readOnly,false); f.sql.close();
});
test('runner writes roll back after reset, withdrawal/re-enrollment and expiry', async () => {
  for(const scenario of ['reset','withdraw','reenroll','expire','valid']) {
    const f=fixture(); f.pool();
    f.sql.prepare("INSERT INTO project_enrollments(user_id,scope,item_id,created_at) VALUES ('student','piscine','c00',?)").run(f.now);
    const m=f.load('lib/server/evaluations');
    const ctx=await m.ensurePiscineSubmissionAllowed('student','c00');
    if(scenario==='reset') f.sql.prepare('UPDATE piscine_clock SET started_at=?').run(new Date(Date.now()+1000).toISOString());
    if(scenario==='withdraw') f.sql.exec('DELETE FROM project_enrollments');
    if(scenario==='reenroll') f.sql.prepare('UPDATE project_enrollments SET created_at=?').run(new Date(Date.now()+1000).toISOString());
    if(scenario==='expire') f.sql.exec("UPDATE piscine_time_adjustments SET extra_days=-20 WHERE user_id='student'");
    const result={module:'c00',outcome:'passed',score:100,maxScore:100,passed:1,total:1,results:[{id:'ex00',status:'passed',stage:'complete'}]};
    const write=m.recordAutomatedEvaluation('student',result,ctx,'result');
    if(scenario==='valid') { await write; assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM evaluations').get().n,1); }
    else { await assert.rejects(write,/Eski test sonucu/); assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM evaluations').get().n,0); assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM progress').get().n,0); }
    f.sql.close();
  }
});
test('claims are capped atomically, expired pending claims reopen, completed reviews remain', async () => {
  const f=fixture(); f.pool();
  for(const id of ['r1','r2','r3']) f.request(id);
  const api=f.load('app/api/evaluation-requests/[id]/route');
  const claim=id=>api.PATCH({json:async()=>({action:'claim'})},{params:Promise.resolve({id})});
  const results=await Promise.allSettled(['r1','r2','r3'].map(claim));
  assert.equal(results.filter(r=>r.status==='fulfilled').length,2);
  assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM peer_reviews WHERE status='pending'").get().n,2);
  f.sql.prepare("UPDATE evaluation_requests SET claimed_at=? WHERE status='claimed'").run(new Date(Date.now()-25*day/24).toISOString());
  f.sql.exec("UPDATE peer_reviews SET status='completed' WHERE evaluation_id='r1'");
  await f.load('lib/server/evaluation-requests').releaseExpiredEvaluationClaims();
  assert.equal(f.sql.prepare("SELECT status FROM evaluation_requests WHERE id='r1'").get().status,'claimed');
  assert.equal(f.sql.prepare("SELECT status FROM evaluation_requests WHERE id='r2'").get().status,'open');
  await claim('r2');
  const admin=f.load('app/api/admin/evaluation-requests/[id]/route');
  const reopen=()=>admin.PATCH({json:async()=>({action:'reopen'})},{params:Promise.resolve({id:'r2'})});
  await assert.rejects(reopen(),/yöneticiye/);
  f.actor({id:'admin',role:'owner'}); await reopen();
  assert.equal(f.sql.prepare("SELECT status FROM evaluation_requests WHERE id='r2'").get().status,'open');
  assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM admin_activity').get().n,1); f.sql.close();
});
