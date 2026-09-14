export class ApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
    this.name = 'ApiError';
  }
}

/** Keep multipart bytes opaque until our bounded, authenticated API reads them.
 * Vinext otherwise treats every multipart POST as a potential server action.
 */
export async function encodeSubmission(form: FormData): Promise<{ body: Blob; headers: Record<string, string> }> {
  const encoded = new Response(form);
  return {
    body: await encoded.blob(),
    headers: {
      'content-type': 'application/octet-stream',
      'x-cwork-form-type': encoded.headers.get('content-type')!,
    },
  };
}

/** Keep broken connections and non-JSON server errors recoverable in every form. */
export async function requestJson<T = unknown>(url: string, options: RequestInit = {}): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, {
      cache: 'no-store', ...options,
      signal: options.signal ?? AbortSignal.timeout(20_000),
    });
  } catch {
    throw new ApiError('Yerel siteye ulaşılamadı veya yanıt süresi aşıldı. site.cmd panelini kontrol et. Bir işlem gönderdiysen tekrar göndermeden önce sayfayı yenileyip sonucunu kontrol et.', 0);
  }
  let body: unknown;
  try { body = await response.json(); }
  catch { throw new ApiError('Sunucudan okunabilir yanıt alınamadı. Sayfayı yenileyip tekrar dene.', response.status); }
  if (!response.ok) {
    const error = body && typeof body === 'object' && 'error' in body && typeof body.error === 'string'
      ? body.error : 'İşlem tamamlanamadı. Lütfen tekrar dene.';
    throw new ApiError(error, response.status);
  }
  return body as T;
}
