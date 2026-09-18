import { piscineModules } from '@/lib/curriculum-data';
import { isRunnerResult, applyFeedbackLevel } from '@/lib/evaluation-feedback';
import { acquireEvaluationLock, releaseEvaluationLock } from '@/lib/server/evaluation-lock';
import { getSessionUser, isSameOrigin } from '@/lib/server/auth';
import {
  ensurePiscineSubmissionAllowed,
  recordAutomatedEvaluation,
  SubmissionNotAllowedError,
} from '@/lib/server/evaluations';
import { consumeRateLimit } from '@/lib/server/rate-limit';
import { jsonError, rateLimitError } from '@/lib/server/responses';
import { ensurePiscineWriteAccess, PiscineReadOnlyError } from '@/lib/server/piscine-clock';
import { discardEvaluationArchive } from '@/lib/server/evaluation-archive';
import { prunePiscineEvaluationArchives } from '@/lib/server/archive-retention';

export const dynamic = 'force-dynamic';

const RUNNER_URL = 'http://127.0.0.1:43142/evaluate';
const MAX_BODY_BYTES = 1024 * 1024;
export async function POST(request: Request) {
  if (!isSameOrigin(request)) return jsonError('İstek kaynağı doğrulanamadı.', 403);
  const user = await getSessionUser(request);
  if (!user) return jsonError('Oturum açman gerekiyor.', 401);

  const wireType = request.headers.get('content-type') ?? '';
  const contentType = wireType === 'application/octet-stream'
    ? request.headers.get('x-cwork-form-type') ?? '' : wireType;
  if (!contentType.startsWith('multipart/form-data')) {
    return jsonError('Teslim klasörü alınamadı.', 415);
  }
  const declaredLength = Number(request.headers.get('content-length') ?? 0);
  if (declaredLength > MAX_BODY_BYTES) return jsonError('Teslim boyutu 1 MB sınırını aşıyor.', 413);

  let lock: string | null = null;
  try {
    await ensurePiscineWriteAccess(user.id);
    const reader = request.body?.getReader();
    if (!reader) return jsonError('Teslim boş.', 400);
    const chunks: Uint8Array[] = [];
    let length = 0;
    let uploadTimedOut = false;
    const uploadTimer = setTimeout(() => {
      uploadTimedOut = true;
      void reader.cancel().catch(() => {});
    }, 30_000);
    try { for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > MAX_BODY_BYTES) {
        await reader.cancel();
        return jsonError('Teslim boyutu 1 MB sınırını aşıyor.', 413);
      }
      chunks.push(value);
    } } finally { clearTimeout(uploadTimer); reader.releaseLock(); }
    if (uploadTimedOut) return jsonError('Dosya aktarımı süre sınırını aştı. Teslim kaydedilmedi.', 408);
    const payload = new Uint8Array(length);
    let offset = 0;
    for (const chunk of chunks) { payload.set(chunk, offset); offset += chunk.byteLength; }
    if (payload.byteLength > MAX_BODY_BYTES) return jsonError('Teslim boyutu 1 MB sınırını aşıyor.', 413);
    const inspection = new Request(request.url, {
      method: 'POST',
      headers: { 'content-type': contentType },
      body: payload,
    });
    let form: FormData;
    try { form = await inspection.formData(); }
    catch { return jsonError('Teslim biçimi okunamadı. Klasörü yeniden seçip dene.', 400); }
    const moduleEntry = form.get('module');
    const moduleId = typeof moduleEntry === 'string' ? moduleEntry.toLowerCase() : '';
    if (!piscineModules.some((module) => module.id === moduleId && module.automated)) return jsonError('Bu modül için otomatik sınav henüz hazır değil.', 400);
    const limit = await consumeRateLimit('evaluation', user.id, 20, 60 * 60 * 1000);
    if (!limit.allowed)
      return rateLimitError('Saatlik teslim sınırına ulaştın. Test sunucusunu korumak için biraz bekleyip tekrar dene.', limit.retryAfterSeconds);
    lock = await acquireEvaluationLock(user.id);
    if (!lock) return jsonError('Hesabında bir teslim değerlendiriliyor. Bitmesini bekle; ikinci deneme kaydedilmedi.', 409);
    const submissionContext = await ensurePiscineSubmissionAllowed(user.id, moduleId);

    const evaluationId = crypto.randomUUID();
    let runnerResponse: Response;
    try {
      runnerResponse = await fetch(RUNNER_URL, {
        method: 'POST',
        headers: {
          'content-type': contentType,
          'content-length': String(payload.byteLength),
          'x-cwork-runner': 'local-site-v1',
          'x-cwork-user': user.id,
          'x-cwork-attempt': evaluationId,
        },
        body: payload,
        signal: AbortSignal.timeout(240_000),
      });
    }
    catch {
      return jsonError('Yerel test motoruna ulaşılamadı. site.cmd panelinden siteyi yeniden başlat.', 503);
    }

    let runnerBody: unknown;
    try { runnerBody = await runnerResponse.json(); }
    catch { return jsonError('Test motorundan okunabilir sonuç alınamadı. Puan kaydedilmedi.', 502); }
    if (!runnerResponse.ok) {
      const message = runnerBody && typeof runnerBody === 'object' && 'error' in runnerBody
        ? String(runnerBody.error)
        : 'Teslim doğrulanamadı.';
      return jsonError(message, runnerResponse.status);
    }
    if (!isRunnerResult(runnerBody, moduleId)) return jsonError('Test motoru geçersiz bir sonuç döndürdü.', 502);

    let attempt: number;
    try {
      attempt = await recordAutomatedEvaluation(user.id, runnerBody, submissionContext, evaluationId);
    } catch (error) {
      await discardEvaluationArchive(user.id, moduleId, evaluationId);
      throw error;
    }
    await prunePiscineEvaluationArchives(user.id, moduleId);
    return Response.json(applyFeedbackLevel(runnerBody, attempt));
  }
  catch (error) {
    if (error instanceof PiscineReadOnlyError) return jsonError(error.message, 409);
    if (error instanceof SubmissionNotAllowedError) return jsonError(error.message, 400);
    console.error('Evaluation service error:', error);
    return jsonError('Değerlendirme kaydı doğrulanamadı. Yeniden teslim etmeden önce sayfayı yenileyip geçmişini kontrol et.', 503);
  }
  finally {
    if (lock) {
      try { await releaseEvaluationLock(user.id, lock); }
      catch (error) { console.error('Evaluation lock cleanup failed:', error); }
    }
  }
}
