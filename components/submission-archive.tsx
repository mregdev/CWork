'use client';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { requestJson } from '@/lib/client-api';
type Archive = { repositoryUrl?: string; commitSha?: string; files: { name: string; base64: string }[] };

const cToken = /(\/\*[\s\S]*?\*\/|\/\/[^\n]*|#[^\n]*|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\b(?:auto|break|case|const|continue|default|do|else|enum|extern|for|goto|if|register|return|sizeof|static|struct|switch|typedef|union|volatile|while)\b|\b(?:char|double|float|int|long|short|signed|unsigned|void)\b|\b(?:0[xX][0-9a-fA-F]+|\d+)\b)/gu;
function tokenClass(value: string) {
  if (value.startsWith('/*') || value.startsWith('//')) return 'comment';
  if (value.startsWith('#')) return 'directive';
  if (value.startsWith('"') || value.startsWith("'")) return 'string';
  if (/^(?:char|double|float|int|long|short|signed|unsigned|void)$/u.test(value)) return 'type';
  if (/^\d|^0[xX]/u.test(value)) return 'number';
  return 'keyword';
}
function highlighted(source: string) {
  const result = []; let cursor = 0; let index = 0;
  for (const match of source.matchAll(cToken)) {
    const start = match.index;
    if (start > cursor) result.push(source.slice(cursor, start));
    result.push(<span className={`code-token-${tokenClass(match[0])}`} key={index++}>{match[0]}</span>);
    cursor = start + match[0].length;
  }
  if (cursor < source.length) result.push(source.slice(cursor));
  return result;
}
function SourceCode({ name, source }: { name: string; source: string }) {
  const lines = source.replaceAll('\r\n', '\n').split('\n');
  return <div className="source-code"><header><span>{name}</span><small>{name.endsWith('.c') ? 'C' : name.endsWith('.sh') ? 'SHELL' : 'TEXT'} · {lines.length} satır</small></header><pre><code>{lines.map((line, index) => <span className="source-line" key={index}><i>{index + 1}</i><b>{name.endsWith('.c') ? highlighted(line) : line || ' '}</b></span>)}</code></pre></div>;
}

export function SubmissionArchive({ id, admin = false }: { id: string; admin?: boolean }) {
  const [data, setData] = useState<Archive | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function load() {
    setBusy(true); setError('');
    try { setData(await requestJson<Archive>('/api/archives/' + id)); }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Teslim alınamadı.'); }
    finally { setBusy(false); }
  }
  return <section className="submission-archive"><Button variant="outline" disabled={busy} onClick={() => data ? setData(null) : void load()}>{busy ? 'Arşiv açılıyor…' : data ? 'Teslim kodlarını kapat' : admin ? 'Öğrencinin teslim kodlarını incele' : 'Bu denemenin teslim kodlarını aç'}</Button>{error ? <p role="alert">{error}</p> : null}
    {data ? <><p className="people-muted">{admin ? 'Yönetici görünümü · ' : ''}Test edilen dosyaların teslim anındaki salt okunur kopyası. Sonradan yapılan değişiklikler bu denemeyi etkilemez.</p>{data.repositoryUrl && data.commitSha ? <p className="archive-repository"><a href={`${data.repositoryUrl}/commit/${data.commitSha}`} target="_blank" rel="noreferrer">GitHub commit {data.commitSha.slice(0, 12)}</a></p> : null}{data.files.map((file, index) => { const source = new TextDecoder().decode(Uint8Array.from(atob(file.base64), (c) => c.charCodeAt(0))); return <details open={index === 0} key={file.name}><summary>{file.name}</summary><SourceCode name={file.name} source={source} /></details>; })}</> : null}</section>;
}
