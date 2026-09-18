import { getDb } from '@/lib/server/db';
import { profileApi, smallJson } from '@/lib/server/profile-api';
import { ProfileError } from '@/lib/server/profiles';
import { visibleEvaluationRequests } from '@/lib/server/evaluation-requests';
import { ensurePiscineWriteAccess, PiscineReadOnlyError } from '@/lib/server/piscine-clock';
import { expireOverduePiscineEnrollments } from '@/lib/server/enrollment-expiry';
import { isRunnerResult } from '@/lib/evaluation-feedback';
import { peerReviewEligibility } from '@/lib/peer-review-eligibility';

export const dynamic = 'force-dynamic';

export function GET(request: Request) {
  return profileApi(request, async (user) => ({
    viewerId: user.id,
    requests: await visibleEvaluationRequests(user.id),
  }));
}

export function POST(request: Request) {
  return profileApi(request, async (user) => {
    try { await ensurePiscineWriteAccess(user.id); }
    catch (error) {
      if (error instanceof PiscineReadOnlyError) throw new ProfileError(error.message, 409);
      throw error;
    }
    const body = await smallJson(request);
    await expireOverduePiscineEnrollments(user.id);
    if (typeof body.evaluationId !== 'string')
      throw new ProfileError('Değerlendirmeye açılacak teslim bulunamadı.', 400);
    const db = getDb();
    const reviewing = await db.prepare(`SELECT 1 AS found FROM evaluation_requests
      WHERE reviewer_id=? AND status='claimed' AND claimed_via_staff_panel=0 LIMIT 1`).bind(user.id).first();
    if (reviewing)
      throw new ProfileError('Üstlendiğin değerlendirme tamamlanmadan kendi projen için değerlendirme çağıramazsın.', 409);
    const evaluation = await db.prepare(`SELECT e.id, e.user_id, e.scope, e.item_id,e.outcome,e.details_json
      FROM evaluations e
      WHERE e.id=? AND e.user_id=? AND e.scope='piscine'
        AND e.id=(SELECT e2.id FROM evaluations e2
          WHERE e2.user_id=e.user_id AND e2.scope=e.scope AND e2.item_id=e.item_id
          ORDER BY e2.created_at DESC,e2.id DESC LIMIT 1)
        AND EXISTS(SELECT 1 FROM evaluation_archives a WHERE a.evaluation_id=e.id)
        AND NOT EXISTS(SELECT 1 FROM evaluation_admin_actions a WHERE a.evaluation_id=e.id)`)
      .bind(body.evaluationId, user.id)
      .first<{ id: string; user_id: string; scope: 'piscine'; item_id: string; outcome: 'passed' | 'revision'; details_json: string | null }>();
    if (!evaluation)
      throw new ProfileError('Yalnızca son, arşivlenmiş ve geçerli havuz teslimini değerlendirmeye açabilirsin.', 409);
    let savedResult: unknown = null;
    try { savedResult = JSON.parse(evaluation.details_json ?? 'null'); }
    catch { /* Malformed historical records fail closed. */ }
    const validRunnerResult = savedResult && isRunnerResult(savedResult, evaluation.item_id)
      ? savedResult
      : null;
    // Historical successful records may predate structured runner details.
    // Failed learning reviews, however, always require a verifiable result.
    if ((validRunnerResult && !peerReviewEligibility(validRunnerResult).eligible) ||
      (!validRunnerResult && evaluation.outcome !== 'passed'))
      throw new ProfileError('Bu teslim akran değerlendirmesi için yeterli çalışan kod içermiyor.', 409);
    const enrollment = await db.prepare(`SELECT 1 AS found FROM project_enrollments
      WHERE user_id=? AND scope='piscine' AND item_id=?`)
      .bind(user.id, evaluation.item_id).first();
    if (!enrollment)
      throw new ProfileError('Bu teslimin aktif proje kaydı bulunmuyor.', 409);
    const points = await db.prepare(`SELECT u.evaluation_points AS points,
      (SELECT COUNT(*) FROM evaluation_requests q
        WHERE q.owner_id=u.id AND q.status IN ('open','claimed')) AS reserved
      FROM users u WHERE u.id=?`).bind(user.id)
      .first<{ points: number; reserved: number }>();
    if (Number(points?.points ?? 0) - Number(points?.reserved ?? 0) <= -5)
      throw new ProfileError('Ev.P bakiyen -5 sınırında. Yeni proje değerlendirmesi açmadan önce başka bir değerlendirmeyi tamamlayıp Ev.P kazanmalısın.', 409);
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    const existing = await db.prepare(`SELECT id,status FROM evaluation_requests WHERE evaluation_id=?`)
      .bind(evaluation.id).first<{ id: string; status: string }>();
    if (existing && existing.status !== 'cancelled')
      throw new ProfileError('Bu teslim zaten değerlendirmeye açılmış.', 409);
    if (existing) {
      const [changed] = await db.batch([
        db.prepare(`UPDATE evaluation_requests SET status='open',reviewer_id=NULL,claimed_at=NULL,
          completed_at=NULL,reviewer_point_eligible=1,claimed_via_staff_panel=0,created_at=? WHERE id=? AND status='cancelled'
          AND NOT EXISTS(SELECT 1 FROM evaluation_decisions d WHERE d.evaluation_id=evaluation_requests.evaluation_id)
          AND ((SELECT evaluation_points FROM users WHERE id=?) -
            (SELECT COUNT(*) FROM evaluation_requests active
              WHERE active.owner_id=? AND active.status IN ('open','claimed'))) > -5
          AND NOT EXISTS(SELECT 1 FROM evaluation_requests reviewing
            WHERE reviewing.reviewer_id=? AND reviewing.status='claimed'
              AND reviewing.claimed_via_staff_panel=0)`)
          .bind(now, existing.id, user.id, user.id, user.id),
        db.prepare(`INSERT INTO evaluation_activity
          (id,request_id,evaluation_id,owner_id,reviewer_id,event_type,detail,created_at)
          SELECT ?,q.id,q.evaluation_id,q.owner_id,NULL,'reopened',
            'Proje sahibi değerlendirme çağrısını yeniden açtı.',?
          FROM evaluation_requests q WHERE q.id=? AND q.status='open' AND q.created_at=?`)
          .bind(crypto.randomUUID(), now, existing.id, now),
      ]);
      if (!changed.meta.changes) throw new ProfileError('Değerlendirme yeniden açılamadı.', 409);
      return { id: existing.id, status: 'open' };
    }
    const [saved] = await db.batch([
      db.prepare(`INSERT INTO evaluation_requests
        (id,evaluation_id,owner_id,status,created_at)
        SELECT ?,?,?,'open',?
        WHERE ((SELECT evaluation_points FROM users WHERE id=?) -
          (SELECT COUNT(*) FROM evaluation_requests active
            WHERE active.owner_id=? AND active.status IN ('open','claimed'))) > -5
        AND NOT EXISTS(SELECT 1 FROM evaluation_requests reviewing
          WHERE reviewing.reviewer_id=? AND reviewing.status='claimed'
            AND reviewing.claimed_via_staff_panel=0)`)
        .bind(id, evaluation.id, user.id, now, user.id, user.id, user.id),
      db.prepare(`INSERT INTO evaluation_activity
        (id,request_id,evaluation_id,owner_id,reviewer_id,event_type,detail,created_at)
        SELECT ?,q.id,q.evaluation_id,q.owner_id,NULL,'opened','Proje değerlendirmeye açıldı.',?
        FROM evaluation_requests q WHERE q.id=?`)
        .bind(crypto.randomUUID(), now, id),
    ]);
    if (!saved.meta.changes) throw new ProfileError('Değerlendirme açılamadı.', 409);
    return { id, status: 'open' };
  });
}
