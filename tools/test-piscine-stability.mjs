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
    sql.prepare(`INSERT INTO users(id,username,username_normalized,display_name,password_salt,password_hash,password_iterations,role,evaluation_points,created_at)
      VALUES (?,?,?,?,?,?,1,?,10,?)`).run(id,id,id,id,'test','test',id==='admin'?'owner':'member',now);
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
  const deletedArchives = [];
  let archiveCleanupAllowed = true;
  const mocks = {
    'lib/server/db': { getDb: () => db },
    'lib/server/auth': { getActualSessionUser: async () => ({...actor, actualRole:actor.role, adminViewMode:'admin'}), isSameOrigin: () => true },
    'lib/server/profile-api': { profileApi: async (_, fn) => fn(actor), smallJson: async r => r.json() },
    'lib/server/profiles': { ProfileError },
    'lib/project-reviews': { projectInfo: () => ({title:'C00'}), projectRubric: () => ({version:'test',criteria:[]}) },
    'lib/evaluation-feedback': { isRunnerResult: () => true, applyFeedbackLevel: result => result },
    'lib/server/combined-grades': { decisionStatements: async () => [] },
    'lib/server/evaluation-archive': {
      deleteEvaluationArchive: async (userId,projectId,attemptId) => {
        deletedArchives.push({userId,projectId,attemptId});
        return true;
      },
      discardPiscineArchives: async () => archiveCleanupAllowed,
      discardUserArchives: async () => true,
    },
    'lib/curriculum-data': (() => {
      const piscineModules=[...Array.from({length:10},(_,index)=>({id:`c0${index}`,track:'c',status:index?'locked':'active',exercises:[]})),
        {id:'shell00',track:'shell',status:'active',exercises:[]},{id:'shell01',track:'shell',status:'locked',exercises:[]}];
      return { piscineModules, accessiblePiscineModuleIds: statuses => {
        const statusOf=id=>statuses[id]??piscineModules.find(item=>item.id===id)?.status??'locked';
        const result=new Set(piscineModules.filter(item=>['active','revision','passed'].includes(statusOf(item.id))).map(item=>item.id));
        result.add('shell00'); if(statusOf('shell00')==='passed') result.add('shell01');
        const c=piscineModules.filter(item=>item.track==='c');
        const first=c.findIndex(item=>statusOf(item.id)!=='passed');
        if(first>=0) { result.add(c[first].id); if(statusOf('shell00')==='passed'&&statusOf('shell01')==='passed'&&c[first+1]) result.add(c[first+1].id); }
        return result;
      }};
    })(),
  };
  const cache = new Map();
  function load(name) {
    name = name.replaceAll('\\','/').replace(/\.ts$/, '');
    if (mocks[name]) return mocks[name];
    if (cache.has(name)) return cache.get(name);
    const exports = {};
    cache.set(name,exports);
    const sourcePath = resolve(root, name.endsWith('.mjs') ? name : name+'.ts');
    const source = ts.transpileModule(readFileSync(sourcePath,'utf8'), {compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,allowJs:true}}).outputText;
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
  return { sql,load,pool,request,now,deletedArchives,
    allowArchiveCleanup: value => { archiveCleanupAllowed=value; },
    actor: value => { actor=value; } };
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

test('a worse retry cannot replace the best successful project grade', async () => {
  const f=fixture();
  const insert=(id,outcome,score,createdAt)=>f.sql.prepare(`INSERT INTO evaluations
    (id,user_id,scope,item_id,outcome,score,summary,reviewer,created_at)
    VALUES (?,'student','cursus','libft',?,?,?,'tester',?)`)
    .run(id,outcome,score,id,createdAt);
  insert('pass-80','passed',80,'2026-01-01T00:00:00.000Z');
  insert('retry-20','revision',20,'2026-01-02T00:00:00.000Z');
  let grades=await f.load('lib/server/effective-grades').effectiveProjectGrades('student');
  assert.equal(grades.length,1); assert.equal(grades[0].evaluationId,'pass-80'); assert.equal(grades[0].score,80);
  insert('pass-90','passed',90,'2026-01-03T00:00:00.000Z');
  grades=await f.load('lib/server/effective-grades').effectiveProjectGrades('student');
  assert.equal(grades[0].evaluationId,'pass-90'); assert.equal(grades[0].score,90);
  f.sql.prepare(`INSERT INTO evaluation_admin_actions
    (evaluation_id,admin_id,action,score_override,reason,created_at)
    VALUES ('pass-90','admin','invalidated',0,'invalid','2026-01-04T00:00:00.000Z')`).run();
  grades=await f.load('lib/server/effective-grades').effectiveProjectGrades('student');
  assert.equal(grades[0].source,'admin'); assert.equal(grades[0].outcome,'revision');
  insert('pass-after-cutoff','passed',70,'2026-01-05T00:00:00.000Z');
  grades=await f.load('lib/server/effective-grades').effectiveProjectGrades('student');
  assert.equal(grades[0].evaluationId,'pass-after-cutoff'); assert.equal(grades[0].score,70);
  f.sql.close();
});

test('archive retention keeps attempt history but only latest and best successful sources', async () => {
  const f=fixture();
  const insert=(id,outcome,score,createdAt)=>{
    f.sql.prepare(`INSERT INTO evaluations
      (id,user_id,scope,item_id,outcome,score,summary,reviewer,created_at)
      VALUES (?,'student','piscine','c00',?,?,?,'tester',?)`)
      .run(id,outcome,score,id,createdAt);
    f.sql.prepare('INSERT INTO evaluation_archives(evaluation_id,created_at) VALUES (?,?)')
      .run(id,createdAt);
  };
  const old='10000000-0000-4000-8000-000000000001';
  const best='10000000-0000-4000-8000-000000000002';
  const latest='10000000-0000-4000-8000-000000000003';
  insert(old,'revision',20,'2026-01-01T00:00:00.000Z');
  insert(best,'passed',90,'2026-01-02T00:00:00.000Z');
  insert(latest,'revision',30,'2026-01-03T00:00:00.000Z');

  await f.load('lib/server/archive-retention').prunePiscineEvaluationArchives('student','c00');
  assert.deepEqual(f.deletedArchives.map(item=>item.attemptId),[old]);
  assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM evaluations').get().n,3);
  assert.deepEqual(
    f.sql.prepare('SELECT evaluation_id FROM evaluation_archives ORDER BY evaluation_id').all().map(row=>row.evaluation_id),
    [best,latest],
  );

  const newBest='10000000-0000-4000-8000-000000000004';
  insert(newBest,'passed',100,'2026-01-04T00:00:00.000Z');
  await f.load('lib/server/archive-retention').prunePiscineEvaluationArchives('student','c00');
  assert.deepEqual(f.deletedArchives.map(item=>item.attemptId),[old,latest,best]);
  assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM evaluations').get().n,4);
  assert.deepEqual(
    f.sql.prepare('SELECT evaluation_id FROM evaluation_archives').all().map(row=>row.evaluation_id),
    [newBest],
  );
  f.sql.close();
});

test('meaningful automated failures may be reviewed but can never become a pass', async () => {
  const f=fixture(); f.pool(); f.actor({id:'student',role:'member'});
  f.sql.prepare("INSERT INTO project_enrollments(user_id,scope,item_id,created_at) VALUES ('student','piscine','c00',?)").run(f.now);
  const result={
    module:'c00',policyVersion:'53-grading-v4',outcome:'revision',score:10,passScore:60,maxScore:100,
    submitted:2,passed:1,total:8,
    results:[
      {id:'ex00',title:'first',status:'passed',stage:'complete',message:'',durationMs:1},
      {id:'ex01',title:'second',status:'failed',stage:'output',message:'wrong',durationMs:1},
    ],
  };
  const eligibility=f.load('lib/peer-review-eligibility').peerReviewEligibility(result);
  assert.equal(eligibility.eligible,true); assert.equal(eligibility.learningReview,true);
  const context={enrollmentCreatedAt:f.now,cycleStartedAt:f.sql.prepare('SELECT started_at FROM piscine_clock WHERE id=1').get().started_at};
  const evaluationId='30000000-0000-4000-8000-000000000001';
  await f.load('lib/server/evaluations').recordAutomatedEvaluation('student',result,context,evaluationId);
  assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM project_enrollments WHERE user_id='student' AND item_id='c00'").get().n,1);
  assert.match(f.sql.prepare("SELECT current_exercise FROM progress WHERE user_id='student' AND item_id='c00'").get().current_exercise,/öğrenme/i);

  const opened=await f.load('app/api/evaluation-requests/route').POST(new Request('http://localhost/api/evaluation-requests',{
    method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({evaluationId}),
  }));
  assert.equal(opened.status,'open');
  assert.equal(f.sql.prepare("SELECT status FROM evaluation_requests WHERE evaluation_id=?").get(evaluationId).status,'open');
  const final=f.load('lib/grading-policy').assessCombined(result,100,true);
  assert.equal(final.outcome,'revision');
  assert.match(final.reason,/Otomatik test geçme koşulu/);
  f.sql.close();
});

test('empty or rule-breaking automated failures stay closed to peer review', () => {
  const f=fixture();
  const eligibility=f.load('lib/peer-review-eligibility').peerReviewEligibility;
  const base={module:'c00',policyVersion:'53-grading-v4',outcome:'revision',score:0,passed:0,total:8};
  assert.equal(eligibility({...base,results:[
    {id:'ex00',status:'failed',stage:'compile'},
  ]}).eligible,false);
  assert.equal(eligibility({...base,score:10,passed:1,results:[
    {id:'ex00',status:'passed',stage:'complete'},
    {id:'ex01',status:'failed',stage:'rules'},
  ]}).eligible,false);
  f.sql.close();
});

test('ordinary evaluation visibility stops two C projects ahead and honors the Shell bridge', async () => {
  const f=fixture();
  for(const [item,status] of [['c00','passed'],['c01','passed'],['c02','active']])
    f.sql.prepare("INSERT INTO progress(user_id,scope,item_id,status,updated_at) VALUES ('reviewer','piscine',?,?,?)").run(item,status,f.now);
  const policy=f.load('lib/server/evaluation-eligibility');
  let allowed=await policy.ordinaryEvaluationProjectIds('reviewer');
  assert.equal(allowed.has('c04'),true);
  assert.equal(allowed.has('c05'),false);
  f.sql.exec("DELETE FROM progress WHERE user_id='reviewer'");
  for(const item of ['c00','c01','c02','c03','c04','shell00','shell01'])
    f.sql.prepare("INSERT INTO progress(user_id,scope,item_id,status,updated_at) VALUES ('reviewer','piscine',?,'passed',?)").run(item,f.now);
  f.sql.prepare("INSERT INTO progress(user_id,scope,item_id,status,updated_at) VALUES ('reviewer','piscine','c05','active',?)").run(f.now);
  allowed=await policy.ordinaryEvaluationProjectIds('reviewer');
  assert.equal(allowed.has('c08'),true);
  assert.equal(allowed.has('c09'),false);
  f.sql.close();
});
test('claims are capped atomically, six-hour expiries cancel, completed sessions remain', async () => {
  const f=fixture(); f.pool();
  for(const id of ['r1','r2','r3']) f.request(id);
  const api=f.load('app/api/evaluation-requests/[id]/route');
  const claim=id=>api.PATCH({json:async()=>({action:'claim'})},{params:Promise.resolve({id})});
  const results=await Promise.allSettled(['r1','r2','r3'].map(claim));
  assert.equal(results.filter(r=>r.status==='fulfilled').length,1);
  assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM peer_reviews WHERE status='pending'").get().n,1);
  const claimedId=f.sql.prepare("SELECT id FROM evaluation_requests WHERE status='claimed'").get().id;
  f.sql.prepare("UPDATE peer_reviews SET status='completed' WHERE evaluation_id=?").run(claimedId);
  f.sql.prepare("UPDATE evaluation_requests SET claimed_at=? WHERE status='claimed'").run(new Date(Date.now()-7*day/24).toISOString());
  f.sql.prepare("UPDATE evaluation_requests SET status='completed' WHERE id=?").run(claimedId);
  await f.load('lib/server/evaluation-requests').releaseExpiredEvaluationClaims();
  assert.equal(f.sql.prepare("SELECT status FROM evaluation_requests WHERE id=?").get(claimedId).status,'completed');
  const nextId=['r1','r2','r3'].find(id=>id!==claimedId);
  await claim(nextId);
  f.sql.prepare("UPDATE evaluation_requests SET claimed_at=? WHERE id=?").run(new Date(Date.now()-7*day/24).toISOString(),nextId);
  await f.load('lib/server/evaluation-requests').releaseExpiredEvaluationClaims();
  assert.equal(f.sql.prepare("SELECT status FROM evaluation_requests WHERE id=?").get(nextId).status,'cancelled');
  assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM peer_reviews WHERE evaluation_id=?").get(nextId).n,0);
  assert.equal(f.sql.prepare("SELECT event_type FROM evaluation_activity WHERE request_id=? AND event_type='expired'").get(nextId).event_type,'expired');
  const reopenId=['r1','r2','r3'].find(id=>id!==claimedId&&id!==nextId);
  await claim(reopenId);
  const admin=f.load('app/api/admin/evaluation-requests/[id]/route');
  const reopen=()=>admin.PATCH({json:async()=>({action:'reopen'})},{params:Promise.resolve({id:reopenId})});
  await assert.rejects(reopen(),/yöneticiye/);
  f.actor({id:'admin',role:'owner'}); await reopen();
  assert.equal(f.sql.prepare("SELECT status FROM evaluation_requests WHERE id=?").get(reopenId).status,'open');
  assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM admin_activity').get().n,1); f.sql.close();
});

test('review cancellation has no point penalty, resumes time, and owner must reopen', async () => {
  const f=fixture(); f.pool(); f.request('cancel-me');
  const originalDeadline=new Date(Date.now()+day).toISOString();
  f.sql.prepare("INSERT INTO project_enrollments(user_id,scope,item_id,created_at,deadline_at) VALUES ('student','piscine','c00',?,?)")
    .run(f.now,originalDeadline);
  const api=f.load('app/api/evaluation-requests/[id]/route');
  await api.PATCH(new Request('http://localhost/api/evaluation-requests/cancel-me', {
    method:'PATCH',headers:{'content-type':'application/json'},body:JSON.stringify({action:'claim'}),
  }),{params:Promise.resolve({id:'cancel-me'})});
  const paused=new Date(Date.now()-60*60*1000).toISOString();
  f.sql.prepare("UPDATE evaluation_requests SET claimed_at=? WHERE id='cancel-me'").run(paused);
  f.sql.prepare("UPDATE project_enrollments SET evaluation_paused_at=? WHERE user_id='student' AND item_id='c00'").run(paused);
  await api.PATCH(new Request('http://localhost/api/evaluation-requests/cancel-me', {
    method:'PATCH',headers:{'content-type':'application/json'},body:JSON.stringify({action:'cancel'}),
  }),{params:Promise.resolve({id:'cancel-me'})});
  const cancelled=f.sql.prepare("SELECT status FROM evaluation_requests WHERE id='cancel-me'").get();
  const enrollment=f.sql.prepare("SELECT deadline_at,evaluation_paused_at FROM project_enrollments WHERE user_id='student' AND item_id='c00'").get();
  assert.equal(cancelled.status,'cancelled');
  assert.equal(enrollment.evaluation_paused_at,null);
  assert.ok(Date.parse(enrollment.deadline_at)>=Date.parse(originalDeadline)+59*60*1000);
  assert.equal(f.sql.prepare("SELECT evaluation_points FROM users WHERE id='student'").get().evaluation_points,10);
  assert.equal(f.sql.prepare("SELECT evaluation_points FROM users WHERE id='reviewer'").get().evaluation_points,10);
  f.sql.prepare("INSERT INTO evaluation_archives(evaluation_id,created_at) VALUES ('cancel-me',?)").run(f.now);
  f.actor({id:'student',role:'member'});
  const opened=await f.load('app/api/evaluation-requests/route').POST(new Request('http://localhost/api/evaluation-requests', {
    method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({evaluationId:'cancel-me'}),
  }));
  assert.equal(opened.status,'open');
  assert.equal(f.sql.prepare("SELECT status,reviewer_id FROM evaluation_requests WHERE id='cancel-me'").get().status,'open');
  assert.equal(f.sql.prepare("SELECT event_type FROM evaluation_activity WHERE request_id='cancel-me' ORDER BY created_at DESC,id DESC LIMIT 1").get().event_type,'reopened');
  f.actor({id:'reviewer',role:'member'});
  await assert.rejects(() => api.PATCH(new Request('http://localhost/api/evaluation-requests/cancel-me', {
    method:'PATCH',headers:{'content-type':'application/json'},body:JSON.stringify({action:'claim'}),
  }),{params:Promise.resolve({id:'cancel-me'})}),/15 dakikalık/);
  f.actor({id:'other',role:'member'});
  await api.PATCH(new Request('http://localhost/api/evaluation-requests/cancel-me', {
    method:'PATCH',headers:{'content-type':'application/json'},body:JSON.stringify({action:'claim'}),
  }),{params:Promise.resolve({id:'cancel-me'})});
  assert.equal(f.sql.prepare("SELECT reviewer_id FROM evaluation_requests WHERE id='cancel-me'").get().reviewer_id,'other');
  f.sql.close();
});

test('evaluation points transfer once and only after both sides finish', async () => {
  const f=fixture(); f.pool(); f.request('point-transfer');
  const session=f.load('app/api/evaluation-requests/[id]/route');
  await session.PATCH(new Request('http://localhost/api/evaluation-requests/point-transfer', {
    method:'PATCH',headers:{'content-type':'application/json'},body:JSON.stringify({action:'claim'}),
  }),{params:Promise.resolve({id:'point-transfer'})});
  const reviewId=f.sql.prepare("SELECT id FROM peer_reviews WHERE evaluation_id='point-transfer'").get().id;
  const reviews=f.load('app/api/peer-reviews/[id]/route');
  await reviews.PATCH(new Request(`http://localhost/api/peer-reviews/${reviewId}`, {
    method:'PATCH',headers:{'content-type':'application/json'},
    body:JSON.stringify({action:'evaluate',answers:{},comment:'Kod savunması tamamlandı.'}),
  }),{params:Promise.resolve({id:reviewId})});
  assert.equal(f.sql.prepare("SELECT evaluation_points FROM users WHERE id='reviewer'").get().evaluation_points,10);
  assert.equal(f.sql.prepare("SELECT evaluation_points FROM users WHERE id='student'").get().evaluation_points,10);
  f.actor({id:'student',role:'member'});
  await reviews.PATCH(new Request(`http://localhost/api/peer-reviews/${reviewId}`, {
    method:'PATCH',headers:{'content-type':'application/json'},
    body:JSON.stringify({action:'feedback',rating:5,clear:true,respectful:true,comment:'Görüşme tamamlandı, teşekkürler.'}),
  }),{params:Promise.resolve({id:reviewId})});
  assert.equal(f.sql.prepare("SELECT evaluation_points FROM users WHERE id='reviewer'").get().evaluation_points,11);
  assert.equal(f.sql.prepare("SELECT evaluation_points FROM users WHERE id='student'").get().evaluation_points,9);
  assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM evaluation_point_transactions WHERE request_id='point-transfer'").get().n,2);
  assert.equal(f.sql.prepare("SELECT status FROM evaluation_requests WHERE id='point-transfer'").get().status,'completed');
  await assert.rejects(() => reviews.PATCH(new Request(`http://localhost/api/peer-reviews/${reviewId}`, {
    method:'PATCH',headers:{'content-type':'application/json'},
    body:JSON.stringify({action:'feedback',rating:5,clear:true,respectful:true,comment:'Tekrar gönderim.'}),
  }),{params:Promise.resolve({id:reviewId})}),/zaten kaydedil/);
  assert.equal(f.sql.prepare("SELECT evaluation_points FROM users WHERE id='reviewer'").get().evaluation_points,11);
  f.request('point-cap','other');
  f.sql.prepare("UPDATE users SET evaluation_points=100 WHERE id='reviewer'").run();
  f.sql.prepare(`INSERT INTO evaluation_point_transactions(id,request_id,user_id,delta,reason,created_at)
    VALUES ('point-cap:reviewer','point-cap','reviewer',1,'review_completed',?)`).run(f.now);
  assert.equal(f.sql.prepare("SELECT evaluation_points FROM users WHERE id='reviewer'").get().evaluation_points,100);
  f.sql.close();
});

test('legacy peer-review forms above 100 points are normalized safely', async () => {
  const f=fixture(); f.pool(); f.request('legacy-rubric');
  const session=f.load('app/api/evaluation-requests/[id]/route');
  await session.PATCH(new Request('http://localhost/api/evaluation-requests/legacy-rubric', {
    method:'PATCH',headers:{'content-type':'application/json'},body:JSON.stringify({action:'claim'}),
  }),{params:Promise.resolve({id:'legacy-rubric'})});
  const review=f.sql.prepare("SELECT id FROM peer_reviews WHERE evaluation_id='legacy-rubric'").get();
  const criteria=Array.from({length:5},(_,index)=>({id:`check-${index}`,label:'legacy',points:25}));
  f.sql.prepare('UPDATE peer_reviews SET rubric_json=? WHERE id=?')
    .run(JSON.stringify({version:'53-peer-v2',title:'legacy',criteria}),review.id);
  await f.load('app/api/peer-reviews/[id]/route').PATCH(new Request('http://localhost/review', {
    method:'PATCH',headers:{'content-type':'application/json'},
    body:JSON.stringify({action:'evaluate',answers:Object.fromEntries(criteria.map(item=>[item.id,true])),comment:'Eski form tamamlandı.'}),
  }),{params:Promise.resolve({id:review.id})});
  assert.equal(f.sql.prepare('SELECT score FROM peer_reviews WHERE id=?').get(review.id).score,100);
  f.sql.close();
});

test('staff-panel evaluations keep the owner cost but never reward staff Ev.P', async () => {
  const f=fixture(); f.pool(); f.request('staff-point');
  f.sql.prepare("UPDATE users SET profile_staff=1 WHERE id='reviewer'").run();
  f.actor({id:'reviewer',role:'staff'});
  const session=f.load('app/api/evaluation-requests/[id]/route');
  await session.PATCH(new Request('http://localhost/api/evaluation-requests/staff-point', {
    method:'PATCH',headers:{'content-type':'application/json'},
    body:JSON.stringify({action:'claim',source:'staff-panel'}),
  }),{params:Promise.resolve({id:'staff-point'})});
  assert.equal(f.sql.prepare("SELECT reviewer_point_eligible FROM evaluation_requests WHERE id='staff-point'").get().reviewer_point_eligible,0);
  const reviewId=f.sql.prepare("SELECT id FROM peer_reviews WHERE evaluation_id='staff-point'").get().id;
  const reviews=f.load('app/api/peer-reviews/[id]/route');
  await reviews.PATCH(new Request(`http://localhost/api/peer-reviews/${reviewId}`, {
    method:'PATCH',headers:{'content-type':'application/json'},
    body:JSON.stringify({action:'evaluate',answers:{},comment:'Staff değerlendirmesi tamamlandı.'}),
  }),{params:Promise.resolve({id:reviewId})});
  f.actor({id:'student',role:'member'});
  await reviews.PATCH(new Request(`http://localhost/api/peer-reviews/${reviewId}`, {
    method:'PATCH',headers:{'content-type':'application/json'},
    body:JSON.stringify({action:'feedback',rating:5,clear:true,respectful:true,comment:'Yetkili değerlendirme tamamlandı.'}),
  }),{params:Promise.resolve({id:reviewId})});
  assert.equal(f.sql.prepare("SELECT evaluation_points FROM users WHERE id='reviewer'").get().evaluation_points,10);
  assert.equal(f.sql.prepare("SELECT evaluation_points FROM users WHERE id='student'").get().evaluation_points,9);
  assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM evaluation_point_transactions WHERE request_id='staff-point'").get().n,1);
  f.sql.close();
});

test('submitted-project deadline stops only during an active evaluation and resumes afterward', async () => {
  {
    const f=fixture(); f.pool(); f.request('open-expired');
    const created=new Date(Date.now()-2*day).toISOString();
    const deadline=new Date(Date.now()-1000).toISOString();
    f.sql.prepare("INSERT INTO project_enrollments(user_id,scope,item_id,created_at,deadline_at) VALUES ('student','piscine','c00',?,?)")
      .run(created,deadline);
    await f.load('lib/server/enrollment-expiry').expireOverduePiscineEnrollments('student');
    assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM project_enrollments WHERE user_id='student'").get().n,0);
    assert.equal(f.sql.prepare("SELECT status FROM evaluation_requests WHERE id='open-expired'").get().status,'cancelled');
    assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM evaluations WHERE user_id='student' AND outcome='revision'").get().n,1);
    f.sql.close();
  }
  {
    const f=fixture(); f.pool(); f.request('paused-deadline');
    const created=new Date(Date.now()-2*day).toISOString();
    f.sql.prepare("INSERT INTO project_enrollments(user_id,scope,item_id,created_at,deadline_at) VALUES ('student','piscine','c00',?,?)")
      .run(created,new Date(Date.now()+day).toISOString());
    const api=f.load('app/api/evaluation-requests/[id]/route');
    await api.PATCH(new Request('http://localhost/api/evaluation-requests/paused-deadline', {
      method:'PATCH',headers:{'content-type':'application/json'},body:JSON.stringify({action:'claim'}),
    }),{params:Promise.resolve({id:'paused-deadline'})});
    const paused=new Date(Date.now()-7*60*60*1000).toISOString();
    f.sql.prepare("UPDATE evaluation_requests SET claimed_at=? WHERE id='paused-deadline'").run(paused);
    f.sql.prepare("UPDATE project_enrollments SET deadline_at=?,evaluation_paused_at=? WHERE user_id='student' AND item_id='c00'")
      .run(new Date(Date.now()-60*60*1000).toISOString(),paused);
    await f.load('lib/server/enrollment-expiry').expireOverduePiscineEnrollments('student');
    assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM project_enrollments WHERE user_id='student'").get().n,1);
    await f.load('lib/server/evaluation-requests').releaseExpiredEvaluationClaims();
    const enrollment=f.sql.prepare("SELECT deadline_at,evaluation_paused_at FROM project_enrollments WHERE user_id='student'").get();
    assert.equal(enrollment.evaluation_paused_at,null);
    assert.ok(Date.parse(enrollment.deadline_at)>Date.now()+5*60*60*1000);
    await f.load('lib/server/enrollment-expiry').expireOverduePiscineEnrollments('student');
    assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM project_enrollments WHERE user_id='student'").get().n,1);
    f.sql.close();
  }
});

test('Ev.P may fall to -5, then project evaluation opening stays locked until points are earned', async () => {
  const f=fixture(); f.pool(); f.actor({id:'student',role:'member'});
  f.sql.prepare("UPDATE users SET evaluation_points=-5 WHERE id='student'").run();
  f.sql.prepare(`INSERT INTO project_enrollments(user_id,scope,item_id,created_at,deadline_at)
    VALUES ('student','piscine','c00',?,?)`).run(f.now,new Date(Date.now()+day).toISOString());
  f.sql.prepare(`INSERT INTO evaluations(id,user_id,scope,item_id,outcome,score,summary,reviewer,created_at)
    VALUES ('floor-eval','student','piscine','c00','passed',100,'test','runner',?)`).run(f.now);
  f.sql.prepare("INSERT INTO evaluation_archives(evaluation_id,created_at) VALUES ('floor-eval',?)").run(f.now);
  const api=f.load('app/api/evaluation-requests/route');
  const open=()=>api.POST(new Request('http://localhost/api/evaluation-requests', {
    method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({evaluationId:'floor-eval'}),
  }));
  await assert.rejects(open(),/-5 sınırında/);
  f.sql.prepare("UPDATE users SET evaluation_points=-4 WHERE id='student'").run();
  assert.equal((await open()).status,'open');
  assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM evaluation_requests WHERE owner_id='student' AND status='open'").get().n,1);
  f.sql.close();
});

test('admin Ev.P changes are bounded, reserve-aware, pool-scoped and idempotent', async () => {
  const f=fixture(); f.pool(); f.actor({id:'admin',role:'owner'});
  const api=f.load('app/api/admin/evaluation-points/route');
  const adjust=(body)=>api.PATCH(new Request('http://localhost/api/admin/evaluation-points', {
    method:'PATCH',headers:{'content-type':'application/json'},body:JSON.stringify(body),
  }));
  const individual={operationId:'individual-adjust-0001',targetScope:'user',userId:'student',delta:-100};
  await adjust(individual); await adjust(individual);
  assert.equal(f.sql.prepare("SELECT evaluation_points FROM users WHERE id='student'").get().evaluation_points,-5);
  assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM evaluation_point_admin_adjustments WHERE id='individual-adjust-0001'").get().n,1);
  await adjust({operationId:'individual-adjust-0002',targetScope:'user',userId:'student',delta:3});
  assert.equal(f.sql.prepare("SELECT evaluation_points FROM users WHERE id='student'").get().evaluation_points,-2);
  f.request('reserved-point','student');
  await adjust({operationId:'individual-adjust-0003',targetScope:'user',userId:'student',delta:-100});
  assert.equal(f.sql.prepare("SELECT evaluation_points FROM users WHERE id='student'").get().evaluation_points,-4);
  await adjust({operationId:'all-pool-adjust-0001',targetScope:'piscine',delta:4,confirmation:'TÜM HAVUZA EV.P UYGULA'});
  assert.equal(f.sql.prepare("SELECT evaluation_points FROM users WHERE id='student'").get().evaluation_points,0);
  assert.equal(f.sql.prepare("SELECT evaluation_points FROM users WHERE id='other'").get().evaluation_points,14);
  assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM admin_activity WHERE action='evaluation_points'").get().n,4);
  f.sql.close();
});

test('starting a pool preserves work; destructive pool resets are separate and piscina-scoped', async () => {
  const f=fixture(); f.pool(); f.actor({id:'admin',role:'owner'});
  f.sql.prepare("INSERT INTO project_enrollments(user_id,scope,item_id,created_at) VALUES ('student','piscine','c00',?)").run(f.now);
  f.sql.prepare("INSERT INTO progress(user_id,scope,item_id,status,updated_at) VALUES ('student','piscine','c00','passed',?)").run(f.now);
  f.request('preserved-eval');
  f.sql.prepare("INSERT INTO peer_reviews(id,evaluation_id,reviewer_id,rubric_json,created_at) VALUES ('preserved-review','preserved-eval','reviewer','{}',?)").run(f.now);
  f.sql.prepare("INSERT INTO evaluations(id,user_id,scope,item_id,outcome,score,summary,reviewer,created_at) VALUES ('core-eval','student','cursus','libft','passed',100,'core','tester',?)").run(f.now);
  f.sql.prepare("INSERT INTO progress(user_id,scope,item_id,status,updated_at) VALUES ('student','cursus','libft','passed',?)").run(f.now);
  const api=f.load('app/api/admin/piscine/route');
  const post=(body)=>api.POST(new Request('http://localhost/api/admin/piscine', {
    method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body),
  }));
  await post({action:'start',durationDays:30,confirmation:'HAVUZU BAŞLAT'});
  assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM evaluations WHERE id='preserved-eval'").get().n,1);
  assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM progress WHERE scope='piscine'").get().n,1);
  assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM project_enrollments WHERE scope='piscine'").get().n,1);
  await post({action:'reset_evaluations',confirmation:'TÜM HAVUZ DEĞERLENDİRMELERİNİ SİL'});
  assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM evaluation_requests WHERE evaluation_id='preserved-eval'").get().n,0);
  assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM peer_reviews WHERE evaluation_id='preserved-eval'").get().n,0);
  assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM evaluations WHERE id='preserved-eval'").get().n,1);
  assert.equal(f.sql.prepare("SELECT evaluation_points FROM users WHERE id='student'").get().evaluation_points,10);
  f.allowArchiveCleanup(false);
  assert.equal((await post({action:'reset_projects',confirmation:'TÜM HAVUZ PROJELERİNİ SİL'})).status,503);
  assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM evaluations WHERE id='preserved-eval'").get().n,1);
  f.allowArchiveCleanup(true);
  await post({action:'reset_projects',confirmation:'TÜM HAVUZ PROJELERİNİ SİL'});
  assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM evaluations WHERE scope='piscine'").get().n,0);
  assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM progress WHERE scope='piscine'").get().n,0);
  assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM project_enrollments WHERE scope='piscine'").get().n,0);
  assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM evaluations WHERE id='core-eval'").get().n,1);
  assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM progress WHERE scope='cursus' AND item_id='libft'").get().n,1);
  f.sql.close();
});

test('pool result publication is atomic and decisions cannot race a published result', async () => {
  const f=fixture(); f.pool(-15); f.actor({id:'admin',role:'owner'});
  for (const [id,decision] of [['student','passed'],['other','failed'],['third','failed'],['reviewer','failed'],['admin','failed']])
    f.sql.prepare(`INSERT INTO piscine_results(user_id,decision,decided_at,decided_by)
      VALUES (?,?,?,'admin')`).run(id,decision,f.now);
  const api=f.load('app/api/piscine-results/route');
  const publish=()=>api.POST(new Request('http://localhost/api/piscine-results', {
    method:'POST',headers:{'content-type':'application/json'},
    body:JSON.stringify({confirmation:'SONUÇLARI YAYINLA'}),
  }));
  const first=await publish();
  assert.equal(first.status,200);
  assert.equal(f.sql.prepare("SELECT status FROM progress WHERE user_id='student' AND scope='cursus' AND item_id='m0'").get().status,'active');
  assert.equal(f.sql.prepare("SELECT status FROM progress WHERE user_id='student' AND scope='cursus' AND item_id='libft'").get().status,'active');
  assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM progress WHERE user_id='other' AND scope='cursus'").get().n,0);
  assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM admin_activity WHERE action='results_published'").get().n,1);

  const changed=await api.PATCH(new Request('http://localhost/api/piscine-results', {
    method:'PATCH',headers:{'content-type':'application/json'},
    body:JSON.stringify({userId:'other',decision:'passed'}),
  }));
  assert.equal(changed.status,409);
  assert.equal(f.sql.prepare("SELECT decision FROM piscine_results WHERE user_id='other'").get().decision,'failed');
  assert.equal((await publish()).status,409);
  assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM admin_activity WHERE action='results_published'").get().n,1);
  f.sql.close();
});

test('only the owner can permanently delete an ordinary student account', async () => {
  const f=fixture();
  f.sql.prepare(`INSERT INTO sessions(id_hash,user_id,created_at,last_seen_at,expires_at)
    VALUES ('student-session','student',?,?,?)`).run(f.now,f.now,f.now);
  f.sql.prepare(`INSERT INTO progress(user_id,scope,item_id,status,completed,updated_at)
    VALUES ('student','piscine','c00','active',0,?)`).run(f.now);
  f.sql.prepare(`INSERT INTO evaluations(id,user_id,scope,item_id,outcome,score,summary,reviewer,created_at)
    VALUES ('reviewed-eval','other','piscine','c00','passed',100,'ok','CWork Tester',?)`).run(f.now);
  f.sql.prepare(`INSERT INTO evaluation_requests(id,evaluation_id,owner_id,reviewer_id,status,created_at,claimed_at,completed_at)
    VALUES ('reviewed-request','reviewed-eval','other','student','completed',?,?,?)`).run(f.now,f.now,f.now);
  f.sql.prepare(`INSERT INTO peer_reviews(id,evaluation_id,reviewer_id,status,rubric_json,score,created_at,completed_at)
    VALUES ('reviewed-peer','reviewed-eval','student','completed','{}',100,?,?)`).run(f.now,f.now);
  f.sql.prepare(`INSERT INTO evaluation_decisions(evaluation_id,peer_review_id,peer_score,score,outcome,policy_version,reason,created_at)
    VALUES ('reviewed-eval','reviewed-peer',100,100,'passed','test','ok',?)`).run(f.now);
  const api=f.load('app/api/users/[id]/route');
  const remove=(id) => api.DELETE(new Request(`http://localhost/api/users/${id}`, {method:'DELETE'}), {
    params: Promise.resolve({id}),
  });

  assert.equal((await remove('student')).status,403);
  assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM users WHERE id='student'").get().n,1);

  f.actor({id:'admin',role:'owner'});
  assert.equal((await remove('admin')).status,400);
  assert.equal((await remove('student')).status,200);
  assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM users WHERE id='student'").get().n,0);
  assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM sessions WHERE user_id='student'").get().n,0);
  assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM progress WHERE user_id='student'").get().n,0);
  const preservedDecision=f.sql.prepare("SELECT score,peer_review_id FROM evaluation_decisions WHERE evaluation_id='reviewed-eval'").get();
  assert.equal(preservedDecision.score,100);
  assert.equal(preservedDecision.peer_review_id,null);
  const preservedRequest=f.sql.prepare("SELECT status,reviewer_id FROM evaluation_requests WHERE id='reviewed-request'").get();
  assert.equal(preservedRequest.status,'completed');
  assert.equal(preservedRequest.reviewer_id,null);
  assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM admin_activity WHERE action='student_deleted'").get().n,1);
  f.sql.close();
});
