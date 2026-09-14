import { isSameOrigin } from '@/lib/server/auth';

export function jsonError(message: string, status: number): Response {
  return Response.json({ error: message }, { status });
}

export function rateLimitError(message: string, retryAfterSeconds: number): Response {
  return Response.json(
    { error: message },
    {
      status: 429,
      headers: { 'Retry-After': String(Math.max(1, retryAfterSeconds)) },
    },
  );
}

export function requireSameOrigin(request: Request): Response | null {
  return isSameOrigin(request) ? null : jsonError('İstek kaynağı doğrulanamadı.', 403);
}

export async function readJson(
  request: Request,
  maxBytes = 16 * 1024,
): Promise<Record<string, unknown>> {
  const contentType = request.headers.get('content-type') ?? '';
  if (!contentType.toLowerCase().startsWith('application/json')) {
    throw new Error('Geçersiz istek biçimi.');
  }
  const declaredLength = Number(request.headers.get('content-length') ?? 0);
  if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
    throw new Error('İstek gövdesi çok büyük.');
  }
  const reader = request.body?.getReader();
  if (!reader) throw new Error('İstek boş.');
  const chunks: Uint8Array[] = [];
  let size = 0;
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    void reader.cancel().catch(() => {});
  }, 10_000);
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) {
        await reader.cancel();
        throw new Error('İstek gövdesi çok büyük.');
      }
      chunks.push(value);
    }
  } finally {
    clearTimeout(timer);
    reader.releaseLock();
  }
  if (timedOut) throw new Error('İstek zaman aşımına uğradı.');
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  const value: unknown = JSON.parse(new TextDecoder().decode(bytes));
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('Geçersiz istek biçimi.');
  }
  return value as Record<string, unknown>;
}
