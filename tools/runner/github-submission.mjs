import { execFile } from 'node:child_process';
import { lstat, mkdir, readFile, readdir, rm } from 'node:fs/promises';
import { join, resolve, sep } from 'node:path';
import { promisify } from 'node:util';

const runFile = promisify(execFile);
const MAX_REPOSITORY_FILES = 200;
const MAX_REPOSITORY_BYTES = 4 * 1024 * 1024;
const MAX_SUBMISSION_BYTES = 1024 * 1024;
const MAX_FILE_BYTES = 64 * 1024;
const MAX_CLONE_FILES = 1500;
const MAX_CLONE_BYTES = 32 * 1024 * 1024;
const ignoredRootFiles = new Set([
  '.gitignore',
  '.gitattributes',
  '.ds_store',
  'thumbs.db',
  'readme',
  'readme.md',
  'readme.txt',
  'license',
  'license.md',
  'license.txt',
]);
const ignoredRootDirectories = new Set(['.git', '.github']);
const exerciseFiles = (exercise) => exercise.files?.length ? exercise.files : [exercise.file];

const gitEnvironment = Object.fromEntries(
  ['PATH', 'Path', 'PATHEXT', 'SystemRoot', 'WINDIR', 'TEMP', 'TMP', 'USERPROFILE']
    .flatMap((name) => process.env[name] === undefined ? [] : [[name, process.env[name]]]),
);
Object.assign(gitEnvironment, {
  GIT_CONFIG_NOSYSTEM: '1',
  GIT_CONFIG_GLOBAL: process.platform === 'win32' ? 'NUL' : '/dev/null',
  GIT_TERMINAL_PROMPT: '0',
});

async function validateCloneFootprint(repositoryRoot) {
  const pending = [repositoryRoot];
  let files = 0;
  let bytes = 0;
  while (pending.length) {
    const directory = pending.pop();
    const entries = await readdir(directory, { withFileTypes: true });
    for (const entry of entries) {
      const path = join(directory, entry.name);
      const stat = await lstat(path);
      if (stat.isSymbolicLink())
        throw new Error('GitHub deposunda sembolik bağlantı kullanılamaz.');
      if (stat.isDirectory()) {
        pending.push(path);
        continue;
      }
      if (!stat.isFile())
        throw new Error('GitHub deposunda desteklenmeyen bir dosya türü var.');
      files += 1;
      bytes += stat.size;
      if (files > MAX_CLONE_FILES || bytes > MAX_CLONE_BYTES)
        throw new Error('GitHub deposu indirme sınırlarını aşıyor. Yalnızca proje dosyalarını tut.');
    }
  }
}

export function parseGitHubRepositoryUrl(value, moduleId) {
  if (typeof value !== 'string' || value.length > 300)
    throw new Error('Geçerli bir GitHub depo bağlantısı gir.');
  let url;
  try { url = new URL(value.trim()); }
  catch { throw new Error('Geçerli bir GitHub depo bağlantısı gir.'); }
  if (url.protocol !== 'https:' || url.hostname.toLowerCase() !== 'github.com'
    || url.username || url.password || url.search || url.hash)
    throw new Error('Yalnızca https://github.com/kullanici/depo biçimindeki public bağlantılar kabul edilir.');
  const segments = url.pathname.split('/').filter(Boolean);
  if (segments.length !== 2) throw new Error('Bağlantı doğrudan GitHub deposunu göstermeli.');
  const owner = segments[0];
  const repository = segments[1].replace(/\.git$/iu, '');
  if (!/^[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,38})$/u.test(owner)
    || !/^[a-zA-Z0-9._-]{1,100}$/u.test(repository))
    throw new Error('GitHub kullanıcı veya depo adı geçersiz.');
  if (repository.toLowerCase() !== moduleId.toLowerCase())
    throw new Error(`GitHub deposunun adı ${moduleId} olmalı.`);
  return {
    owner,
    repository,
    htmlUrl: `https://github.com/${owner}/${repository}`,
    cloneUrl: `https://github.com/${owner}/${repository}.git`,
  };
}

async function visibleRootEntries(repositoryRoot, moduleId) {
  const entries = await readdir(repositoryRoot, { withFileTypes: true });
  const visible = entries.filter((entry) => {
    const lower = entry.name.toLowerCase();
    return !(entry.isDirectory() ? ignoredRootDirectories : ignoredRootFiles).has(lower);
  });
  const wrapper = visible.find((entry) => entry.isDirectory() && entry.name.toLowerCase() === moduleId.toLowerCase());
  if (wrapper) {
    if (visible.length !== 1)
      throw new Error(`${moduleId} klasörünün yanında beklenmeyen teslim dosyaları var.`);
    return join(repositoryRoot, wrapper.name);
  }
  return repositoryRoot;
}

/** Build an exact subject allowlist from a cloned repository. Git metadata and
 * repository-level documentation never enter the test/archive payload. */
export async function collectRepositorySubmission(repositoryRoot, moduleId, exercises) {
  const sourceRoot = await visibleRootEntries(repositoryRoot, moduleId);
  const expected = new Map(exercises.map((exercise) => [exercise.id, exercise]));
  const files = new Map();
  let visitedFiles = 0;
  let visitedBytes = 0;
  let submissionBytes = 0;

  for (const entry of await readdir(sourceRoot, { withFileTypes: true })) {
    const lower = entry.name.toLowerCase();
    if (sourceRoot === repositoryRoot
      && (ignoredRootFiles.has(lower) || ignoredRootDirectories.has(lower))) continue;
    if (!entry.isDirectory() || !expected.has(entry.name))
      throw new Error(`Beklenmeyen teslim yolu: ${entry.name}`);
    const exercise = expected.get(entry.name);
    const exerciseRoot = join(sourceRoot, entry.name);
    const exerciseEntries = await readdir(exerciseRoot, { withFileTypes: true });
    const allowedFiles = new Set(exerciseFiles(exercise));
    for (const child of exerciseEntries) {
      const path = join(exerciseRoot, child.name);
      const stat = await lstat(path);
      if (stat.isSymbolicLink()) throw new Error(`Sembolik bağlantı teslim edilemez: ${entry.name}/${child.name}`);
      if (!child.isFile() || !allowedFiles.has(child.name))
        throw new Error(`Beklenmeyen egzersiz dosyası: ${entry.name}/${child.name}`);
      visitedFiles++;
      visitedBytes += stat.size;
      submissionBytes += stat.size;
      if (visitedFiles > MAX_REPOSITORY_FILES || visitedBytes > MAX_REPOSITORY_BYTES)
        throw new Error('GitHub deposu test sınırlarını aşıyor. Yalnızca proje dosyalarını tut.');
      if (stat.size > MAX_FILE_BYTES)
        throw new Error(`${entry.name}/${child.name} dosyası 64 KB sınırını aşıyor.`);
      if (submissionBytes > MAX_SUBMISSION_BYTES)
        throw new Error('Teslim dosyaları toplam 1 MB sınırını aşıyor.');
      files.set(`${entry.name}/${child.name}`, await readFile(path));
    }
    const missingFile = exerciseFiles(exercise).find((name) => !files.has(`${entry.name}/${name}`));
    if (missingFile) throw new Error(`${entry.name}/${missingFile} eksik. Egzersizin bütün dosyaları birlikte teslim edilmeli.`);
  }

  if (!files.size) throw new Error('Teslimde en az ex00 bulunmalı.');
  const submittedExercises = exercises.filter((exercise) => exerciseFiles(exercise).every((name) => files.has(`${exercise.id}/${name}`)));
  const lastSubmitted = exercises.findLastIndex((exercise) => exerciseFiles(exercise).some((name) => files.has(`${exercise.id}/${name}`)));
  const gap = exercises.find((exercise, index) => index <= lastSubmitted && !submittedExercises.includes(exercise));
  if (gap) throw new Error(`${gap.id}/${gap.file} eksik. Egzersizler ex00'dan başlayarak arada boşluk bırakmadan teslim edilmeli.`);
  return { files, exercises: submittedExercises };
}

export async function cloneGitHubSubmission(value, moduleId, exercises, temporaryRoot) {
  const repository = parseGitHubRepositoryUrl(value, moduleId);
  const cloneRoot = resolve(temporaryRoot, `github-${crypto.randomUUID()}`);
  if (!cloneRoot.startsWith(`${resolve(temporaryRoot)}${sep}`))
    throw new Error('Geçici GitHub klasörü oluşturulamadı.');
  await mkdir(temporaryRoot, { recursive: true });
  try {
    await runFile('git', [
      'clone', '--quiet', '--depth', '8', '--single-branch', '--no-tags',
      '--filter=blob:limit=65536', '--',
      repository.cloneUrl, cloneRoot,
    ], { timeout: 30_000, windowsHide: true, maxBuffer: 1024 * 1024, env: gitEnvironment });
    await validateCloneFootprint(cloneRoot);
    const { stdout } = await runFile('git', ['-C', cloneRoot, 'rev-parse', 'HEAD'], {
      timeout: 5_000, windowsHide: true, maxBuffer: 128 * 1024, env: gitEnvironment,
    });
    const commitSha = stdout.trim().toLowerCase();
    if (!/^[a-f0-9]{40}$/u.test(commitSha)) throw new Error('GitHub commit kimliği doğrulanamadı.');
    const submission = await collectRepositorySubmission(cloneRoot, moduleId, exercises);
    return {
      ...submission,
      repositoryUrl: repository.htmlUrl,
      commitSha,
    };
  } catch (error) {
    if (error instanceof Error && /GitHub|Beklenmeyen|eksik|Teslim|depo|dosya|bağlantı/u.test(error.message)) throw error;
    throw new Error('Public GitHub deposu çekilemedi. Bağlantıyı ve deponun herkese açık olduğunu kontrol et.');
  } finally {
    await rm(cloneRoot, { recursive: true, force: true });
  }
}
