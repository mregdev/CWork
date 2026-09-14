'use client';
import { useState, useRef } from 'react';
import { Button } from '@/components/ui/button';
import { requestJson } from '@/lib/client-api';
export function AvatarUpload({ id, saved }: { id: string; saved: () => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  async function upload(file?: File) {
    if (!file || busy) return;
    if (!['image/png', 'image/jpeg'].includes(file.type)) { setMessage('PNG veya JPEG fotoğrafı seç.'); return; }
    if (file.size > 2 * 1024 * 1024) { setMessage('En fazla 2 MB boyutunda fotoğraf seç.'); return; }
    setBusy(true); setMessage('');
    try {
      await requestJson('/api/users/' + encodeURIComponent(id) + '/avatar', { method: 'PUT', headers: { 'Content-Type': 'application/octet-stream' }, body: file });
      saved(); setMessage('Fotoğraf kaydedildi.');
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Fotoğraf kaydedilemedi.'); }
    finally { setBusy(false); if (input.current) input.current.value = ''; }
  }
  return <div className="avatar-upload"><input ref={input} type="file" accept="image/png,image/jpeg,.png,.jpg,.jpeg" hidden onChange={(event) => void upload(event.target.files?.[0])} /><Button variant="outline" size="sm" disabled={busy} onClick={() => input.current?.click()}>{busy ? 'Yükleniyor…' : 'Profil fotoğrafı yükle'}</Button><small>PNG, JPEG · en fazla 2 MB</small><output aria-live="polite">{message}</output></div>;
}
