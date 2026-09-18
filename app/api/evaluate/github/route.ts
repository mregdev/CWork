import { piscineModules } from '@/lib/curriculum-data';
import { applyFeedbackLevel, isRunnerResult } from '@/lib/evaluation-feedback';
import { acquireEvaluationLock, releaseEvaluationLock } from '@/lib/server/evaluation-lock';
import { getSessionUser, isSameOrigin } from '@/lib/server/auth';
import {
  ensurePiscineSubmissionAllowed,
  recordAutomatedEvaluation,
  SubmissionNotAllowedError,
} from '@/lib/server/evaluations';
import { jsonError, rateLimitError, readJson } from '@/lib/server/responses';
import { consumeRateLimit } from '@/lib/server/rate-limit';
import { ensurePiscineWriteAccess, PiscineReadOnlyError } from '@/lib/server/piscine-clock';
import { discardEvaluationArchive } from '@/lib/server/evaluation-archive';
import { prunePiscineEvaluationArchives } from '@/lib/server/archive-retention';

export const dynamic = 'force-dynamic';

const RUNNER_URL = 'http://127.0.0.1:43142/evaluate/github';

export async function POST(request: Request) {
  if (!isSameOrigin(request)) return jsonError('İstek kaynağı doğrulanamadı.', 403);
  const user = await getSessionUser(request);
  if (!user) return jsonError('Oturum açman gerekiyor.', 401);

  let body: Record<string, unknown>;
  try { body = await readJson(request); }
  catch { return jsonError('GitHub teslimi okunamadı.', 400); }
  const moduleId = typeof body.module === 'string' ? body.module.toLowerCase() : '';
  const repositoryUrl = typeof body.repositoryUrl === 'string' ? body.repositoryUrl.trim() : '';
  if (!piscineModules.some((module) => module.id === moduleId && module.automated))
    return jsonError('Bu modül için otomatik sınav henüz hazır değil.', 400);
  if (!repositoryUrl || repositoryUrl.length > 300)
    return jsonError('Geçerli bir GitHub depo bağlantısı gir.', 400);

  let lock: string | null = null;
  try {
    await ensurePiscineWriteAccess(user.id);
    const limit = await consumeRateLimit('evaluation', user.id, 20, 60 * 60 * 1000);
    if (!limit.allowed)
      return rateLimitError('Saatlik teslim sınırına ulaştın. Test sunucusunu korumak için biraz bekleyip tekrar dene.', limit.retryAfterSeconds);
    lock = await acquireEvaluationLock(user.id);
    if (!lock) return jsonError('Hesabında bir teslim değerlendiriliyor. Bitmesini bekle.', 409);
    const submissionContext = await ensurePiscineSubmissionAllowed(user.id, moduleId);
    const evaluationId = crypto.randomUUID();
    let runnerResponse: Response;
    try {
      runnerResponse = await fetch(RUNNER_URL, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-cwork-runner': 'local-site-v1',
          'x-cwork-user': user.id,
          'x-cwork-attempt': evaluationId,
        },
        body: JSON.stringify({ module: moduleId, repositoryUrl }),
        signal: AbortSignal.timeout(270_000),
      });
    } catch {
      return jsonError('Yerel test motoruna ulaşılamadı. site.cmd panelinden siteyi yeniden başlat.', 503);
    }
    let runnerBody: unknown;
    try { runnerBody = await runnerResponse.json(); }
    catch { return jsonError('Test motorundan okunabilir sonuç alınamadı. Puan kaydedilmedi.', 502); }
    if (!runnerResponse.ok) {
      const message = runnerBody && typeof runnerBody === 'object' && 'error' in runnerBody
        ? String(runnerBody.error) : 'GitHub teslimi doğrulanamadı.';
      return jsonError(message, runnerResponse.status);
    }
    if (!isRunnerResult(runnerBody, moduleId))
      return jsonError('Test motoru geçersiz bir sonuç döndürdü.', 502);
    let attempt: number;
    try {
      attempt = await recordAutomatedEvaluation(user.id, runnerBody, submissionContext, evaluationId);
    } catch (error) {
      await discardEvaluationArchive(user.id, moduleId, evaluationId);
      throw error;
    }
    await prunePiscineEvaluationArchives(user.id, moduleId);
    return Response.json(applyFeedbackLevel(runnerBody, attempt));
  } catch (error) {
    if (error instanceof PiscineReadOnlyError) return jsonError(error.message, 409);
    if (error instanceof SubmissionNotAllowedError) return jsonError(error.message, 400);
    console.error('GitHub evaluation service error:', error);
    return jsonError('Değerlendirme kaydı doğrulanamadı. Geçmişini kontrol et.', 503);
  } finally {
    if (lock) {
      try { await releaseEvaluationLock(user.id, lock); }
      catch (error) { console.error('Evaluation lock cleanup failed:', error); }
    }
  }
}
