import { ProfileError } from './profiles';

export async function storageRequest(action: 'prepare' | 'read', body: Record<string, unknown>) {
  try {
    const response = await fetch('http://127.0.0.1:43142/storage/' + action, {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'x-cwork-runner': 'local-site-v1' },
      body: JSON.stringify(body), signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok) throw new Error();
    return await response.json();
  } catch { throw new ProfileError('Yerel dosya arşivine ulaşılamadı. site.cmd üzerinden test motorunun açık olduğunu kontrol et.', 503); }
}
