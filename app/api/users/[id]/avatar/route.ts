import { getSessionUser, isSameOrigin } from '@/lib/server/auth';
import { getDb } from '@/lib/server/db';
import { jsonError } from '@/lib/server/responses';
export const dynamic = 'force-dynamic';
type Context = { params: Promise<{ id: string }> };
const MAX = 2 * 1024 * 1024;
const MAX_DIMENSION = 4096;
const MAX_PIXELS = 16_777_216;

function imageDimensions(bytes: Uint8Array, mime: 'image/png' | 'image/jpeg') {
  if (mime === 'image/png') {
    if (bytes.length < 24) return null;
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    return { width: view.getUint32(16), height: view.getUint32(20) };
  }
  const startOfFrame = new Set([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf]);
  let offset = 2;
  while (offset + 4 <= bytes.length) {
    if (bytes[offset] !== 0xff) return null;
    while (offset < bytes.length && bytes[offset] === 0xff) offset += 1;
    const marker = bytes[offset++];
    if (marker === 0xd9 || marker === 0xda) break;
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
    if (offset + 2 > bytes.length) return null;
    const length = (bytes[offset] << 8) | bytes[offset + 1];
    if (length < 2 || offset + length > bytes.length) return null;
    if (startOfFrame.has(marker)) {
      if (length < 7) return null;
      return {
        height: (bytes[offset + 3] << 8) | bytes[offset + 4],
        width: (bytes[offset + 5] << 8) | bytes[offset + 6],
      };
    }
    offset += length;
  }
  return null;
}
export async function GET(request: Request, context: Context) {
  if (!await getSessionUser(request)) return jsonError('Oturum açman gerekiyor.', 401);
  const { id } = await context.params;
  const row = await getDb().prepare('SELECT mime, data FROM user_avatars WHERE user_id = ?').bind(id).first<{ mime: string; data: number[] }>();
  if (!row) return new Response(null, { status: 204, headers: { 'Cache-Control': 'no-store' } });
  return new Response(new Uint8Array(row.data), { headers: { 'Content-Type': row.mime, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private, no-store', 'Content-Security-Policy': "default-src 'none'; sandbox" } });
}
export async function PUT(request: Request, context: Context) {
  if (!isSameOrigin(request)) return jsonError('İstek kaynağı doğrulanamadı.', 403);
  const session = await getSessionUser(request);
  if (!session) return jsonError('Oturum açman gerekiyor.', 401);
  const { id } = await context.params;
  if (session.id !== id) return jsonError('Yalnızca kendi profil fotoğrafını değiştirebilirsin.', 403);
  if (!await getDb().prepare('SELECT id FROM users WHERE id = ?').bind(id).first()) return jsonError('Kullanıcı bulunamadı.', 404);
  if (Number(request.headers.get('content-length')) > MAX) return jsonError('Fotoğraf en fazla 2 MB olabilir.', 413);
  const reader = request.body?.getReader();
  if (!reader) return jsonError('Fotoğraf seçilmedi.', 400);
  const chunks: Uint8Array[] = []; let size = 0; let timedOut = false;
  const timer = setTimeout(() => { timedOut = true; void reader.cancel().catch(() => {}); }, 15_000);
  try {
    for (;;) {
      const { done, value } = await reader.read(); if (done) break;
      size += value.length;
      if (size > MAX) { await reader.cancel(); return jsonError('Fotoğraf en fazla 2 MB olabilir.', 413); }
      chunks.push(value);
    }
  } finally { clearTimeout(timer); reader.releaseLock(); }
  if (timedOut) return jsonError('Fotoğraf aktarımı zaman aşımına uğradı.', 408);
  const bytes = new Uint8Array(size); let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
  const starts = (values: number[]) => values.every((value, index) => bytes[index] === value);
  const mime = size >= 24 && starts([137,80,78,71,13,10,26,10]) ? 'image/png'
    : size >= 16 && starts([255,216,255]) ? 'image/jpeg' : null;
  if (!mime) return jsonError('PNG veya JPEG fotoğrafı seç. SVG, WebP ve diğer dosyalar kabul edilmez.', 415);
  const dimensions = imageDimensions(bytes, mime);
  if (!dimensions || dimensions.width < 1 || dimensions.height < 1)
    return jsonError('Fotoğraf dosyası bozuk veya boyutları okunamıyor.', 400);
  if (dimensions.width > MAX_DIMENSION || dimensions.height > MAX_DIMENSION
    || dimensions.width * dimensions.height > MAX_PIXELS)
    return jsonError('Fotoğraf en fazla 4096×4096 piksel olabilir.', 413);
  await getDb().prepare(`INSERT INTO user_avatars(user_id, mime, data, updated_at) VALUES (?, ?, ?, ?)
    ON CONFLICT(user_id) DO UPDATE SET mime = excluded.mime, data = excluded.data, updated_at = excluded.updated_at`)
    .bind(id, mime, bytes.buffer, new Date().toISOString()).run();
  return Response.json({ ok: true });
}
