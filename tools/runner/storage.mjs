import { mkdir, lstat, readFile, writeFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';

// Never accept a client-supplied filesystem path. Each path segment is validated.
export const storageRoot = resolve(process.env.CWORK_DATA_ROOT ?? resolve(import.meta.dirname, '../..'), '.local-data/users');
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
export function identity(userId, scope, projectId, attemptId) {
  if (!uuid.test(userId) || !['piscine', 'cursus'].includes(scope) || !/^[a-z0-9][a-z0-9_-]{0,79}$/.test(projectId) || (attemptId !== undefined && !uuid.test(attemptId))) throw new Error('Geçersiz arşiv kimliği.');
  return [userId, scope, projectId];
}
async function directory(parts, create = true) {
  let path = resolve(storageRoot, '..');
  // Check each existing component: junctions/symlinks must not escape the store.
  for (const part of ['users', ...parts]) {
    if (create) await mkdir(path, { recursive: true });
    if ((await lstat(path)).isSymbolicLink()) throw new Error('Bağlantılı arşiv yolu kullanılamaz.');
    path = join(path, part);
  }
  if (create) await mkdir(path, { recursive: true });
  const stat = await lstat(path);
  if (stat.isSymbolicLink() || !stat.isDirectory()) throw new Error('Arşiv klasörü doğrulanamadı.');
  return path;
}
export async function prepareWorkspace(userId, scope, projectId, exercises = []) {
  const parts = identity(userId, scope, projectId);
  if (!Array.isArray(exercises) || exercises.length > 100 || exercises.some((id) => !/^ex\d{2}$/.test(id))) throw new Error('Geçersiz egzersiz listesi.');
  await directory([...parts, 'rendu']);
  await directory([...parts, 'submissions']);
  for (const id of exercises) await directory([...parts, 'rendu', id]);
  return { path: '.local-data/users/' + parts.join('/') + '/rendu' };
}

export async function archiveSubmission(userId, attemptId, submission) {
  const parts = identity(userId, 'piscine', submission.module, attemptId);
  await prepareWorkspace(userId, 'piscine', submission.module, submission.exercises.map((e) => e.id));
  const parent = await directory([...parts, 'submissions']);
  const target = join(parent, attemptId);
  await mkdir(target); // Exclusive: an old attempt can never be overwritten.
  const files = [];
  for (const [name, bytes] of submission.files) {
    if (!/^ex\d{2}\/[a-zA-Z0-9_.-]+$/.test(name)) throw new Error('Geçersiz teslim dosyası.');
    const [exercise, filename] = name.split('/');
    const folder = await directory([...parts, 'submissions', attemptId, exercise]);
    await writeFile(join(folder, filename), bytes, { flag: 'wx' });
    files.push({ name, base64: bytes.toString('base64') });
  }
  await writeFile(join(target, 'manifest.json'), JSON.stringify({
    attemptId,
    module: submission.module,
    createdAt: new Date().toISOString(),
    repositoryUrl: submission.repositoryUrl ?? null,
    commitSha: submission.commitSha ?? null,
    files,
  }), { flag: 'wx' });
}
export async function readArchive(userId, scope, projectId, attemptId) {
  const parts = identity(userId, scope, projectId, attemptId);
  const folder = await directory([...parts, 'submissions', attemptId], false);
  const file = join(folder, 'manifest.json');
  const stat = await lstat(file);
  if (stat.isSymbolicLink() || stat.size > 1500000) throw new Error('Arşiv dosyası doğrulanamadı.');
  return JSON.parse(await readFile(file, 'utf8'));
}
