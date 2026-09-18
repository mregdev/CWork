import { createServer } from 'node:http';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { join, resolve, sep } from 'node:path';
import { randomUUID } from 'node:crypto';
import { runSandbox, probeSandbox, windowsPathToWsl } from './runner/sandbox.mjs';
import { shellTests, evaluateShellExercise } from './runner/shell-tests.mjs';
import { archiveSubmission, deleteArchive, deletePiscineUserArchives, deleteUserArchives, readArchive, identity } from './runner/storage.mjs';
import { checkGeneration } from './runner/learning-checks.mjs';
import { c00Case } from './runner/c00-cases.mjs';
import { cTests, evaluateCExercise } from './runner/c-tests.mjs';
import { cloneGitHubSubmission } from './runner/github-submission.mjs';
import {
  GRADING_POLICY_VERSION,
  getGradingProfile,
  scoreAutomatedResults,
} from '../lib/grading-policy-data.mjs';

const HOST = '127.0.0.1';
const PORT = Number(process.env.CWORK_EVALUATOR_PORT ?? 43142);
const MAX_BODY_BYTES = 1024 * 1024;
const MAX_FILE_BYTES = 64 * 1024;
const exerciseFiles = (exercise) => exercise.files?.length ? exercise.files : [exercise.file];
const projectRoot = resolve(process.env.CWORK_DATA_ROOT ?? resolve(import.meta.dirname, '..'));
const temporaryRoot = resolve(projectRoot, '.runner-tmp');

const c00Exercises = [
  {
    id: 'ex00',
    title: 'ft_putchar',
    file: 'ft_putchar.c',
    expected: Buffer.from('A\n0'),
    harness: `void ft_putchar(char c);\nint main(void) { ft_putchar('A'); ft_putchar('\\n'); ft_putchar('0'); return (0); }\n`,
  },
  {
    id: 'ex01',
    title: 'ft_print_alphabet',
    file: 'ft_print_alphabet.c',
    expected: Buffer.from('abcdefghijklmnopqrstuvwxyz'),
    harness: `void ft_print_alphabet(void);\nint main(void) { ft_print_alphabet(); return (0); }\n`,
  },
  {
    id: 'ex02',
    title: 'ft_print_reverse_alphabet',
    file: 'ft_print_reverse_alphabet.c',
    expected: Buffer.from('zyxwvutsrqponmlkjihgfedcba'),
    harness: `void ft_print_reverse_alphabet(void);\nint main(void) { ft_print_reverse_alphabet(); return (0); }\n`,
  },
  {
    id: 'ex03',
    title: 'ft_print_numbers',
    file: 'ft_print_numbers.c',
    expected: Buffer.from('0123456789'),
    harness: `void ft_print_numbers(void);\nint main(void) { ft_print_numbers(); return (0); }\n`,
  },
  {
    id: 'ex04',
    title: 'ft_is_negative',
    file: 'ft_is_negative.c',
    expected: Buffer.from('NPPNP'),
    harness: `#include <limits.h>\nvoid ft_is_negative(int n);\nint main(void) { ft_is_negative(-42); ft_is_negative(0); ft_is_negative(42); ft_is_negative(INT_MIN); ft_is_negative(INT_MAX); return (0); }\n`,
  },
  {
    id: 'ex05',
    title: 'ft_print_comb',
    file: 'ft_print_comb.c',
    expected: Buffer.from(Array.from({ length: 10 }, (_, a) =>
      Array.from({ length: 10 }, (_, b) =>
        Array.from({ length: 10 }, (_, c) => (a < b && b < c ? `${a}${b}${c}` : null)),
      ).flat(),
    ).flat().filter(Boolean).join(', ')),
    harness: `void ft_print_comb(void);\nint main(void) { ft_print_comb(); return (0); }\n`,
  },
  {
    id: 'ex06',
    title: 'ft_print_comb2',
    file: 'ft_print_comb2.c',
    expected: Buffer.from(Array.from({ length: 100 }, (_, left) =>
      Array.from({ length: 100 }, (_, right) => (left < right
        ? `${left.toString().padStart(2, '0')} ${right.toString().padStart(2, '0')}`
        : null)),
    ).flat().filter(Boolean).join(', ')),
    harness: `void ft_print_comb2(void);\nint main(void) { ft_print_comb2(); return (0); }\n`,
  },
  {
    id: 'ex07',
    title: 'ft_putnbr',
    file: 'ft_putnbr.c',
    expected: Buffer.from('-2147483648|-42|0|42|2147483647'),
    harness: `#include <limits.h>\n#include <unistd.h>\nvoid ft_putnbr(int nb);\nstatic void mark(void) { (void)write(1, "|", 1); }\nint main(void) { ft_putnbr(INT_MIN); mark(); ft_putnbr(-42); mark(); ft_putnbr(0); mark(); ft_putnbr(42); mark(); ft_putnbr(INT_MAX); return (0); }\n`,
  },
];

function cleanDiagnostic(buffer, workDirectory) {
  return buffer.toString('utf8')
    .replaceAll(windowsPathToWsl(workDirectory), '<teslim>')
    .replaceAll(workDirectory, '<teslim>')
    .trim()
    .slice(0, 1800);
}

function displayBytes(buffer, start = 0, length = 56) {
  if (!buffer.length) return '<boş çıktı>';
  const slice = buffer.subarray(Math.max(0, start), Math.min(buffer.length, Math.max(0, start) + length));
  const text = Array.from(slice, (byte) => {
    if (byte === 10) return '\\n';
    if (byte === 13) return '\\r';
    if (byte === 9) return '\\t';
    return byte >= 32 && byte <= 126 ? String.fromCharCode(byte) : `\\x${byte.toString(16).padStart(2, '0')}`;
  }).join('');
  return `${start > 0 ? '…' : ''}${text}${start + slice.length < buffer.length ? '…' : ''}`;
}

function firstDifference(expected, actual) {
  const shared = Math.min(expected.length, actual.length);
  for (let index = 0; index < shared; index++) if (expected[index] !== actual[index]) return index;
  return expected.length === actual.length ? -1 : shared;
}

function outputFailure(exercise, scenario, actual) {
  const difference = firstDifference(scenario.expected, actual);
  const lines = [`Test: ${scenario.name}.`];
  if (scenario.inputs && exercise.id === 'ex07') {
    const expectedParts = scenario.expected.toString('utf8').split('|');
    const actualParts = actual.toString('utf8').split('|');
    const part = expectedParts.findIndex((value, index) => value !== (actualParts[index] ?? ''));
    if (part >= 0 && part < scenario.inputs.length) {
      lines.push(`Başarısız girdi: ${scenario.inputs[part]}.`);
      lines.push(`Beklenen çıktı: "${expectedParts[part]}".`);
      lines.push(`Alınan çıktı: "${actualParts[part] || '<boş çıktı>'}".`);
      return lines.join('\n');
    }
  }
  if (scenario.inputs && ['ex00', 'ex04'].includes(exercise.id) && difference >= 0 && difference < scenario.inputs.length) {
    lines.push(`Başarısız girdi: ${scenario.inputs[difference]}.`);
  } else if (difference >= 0) {
    lines.push(`İlk ayrışma: ${difference + 1}. çıktı baytı.`);
  }
  const contextStart = Math.max(0, difference - 12);
  lines.push(`Beklenen çıktı: "${displayBytes(scenario.expected, contextStart)}".`);
  lines.push(`Alınan çıktı: "${displayBytes(actual, contextStart)}".`);
  return lines.join('\n');
}

function json(response, status = 200) {
  return new Response(JSON.stringify(response), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8' },
  });
}

async function readRequest(request) {
  const declaredLength = Number(request.headers['content-length'] ?? 0);
  if (declaredLength > MAX_BODY_BYTES) throw new Error('Teslim boyutu 1 MB sınırını aşıyor.');

  const chunks = [];
  let length = 0;
  for await (const chunk of request) {
    length += chunk.length;
    if (length > MAX_BODY_BYTES) throw new Error('Teslim boyutu 1 MB sınırını aşıyor.');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}


async function parseSubmission(request) {
  const body = await readRequest(request);
  const webRequest = new Request(`http://${HOST}:${PORT}/evaluate`, {
    method: 'POST',
    headers: { 'content-type': request.headers['content-type'] ?? '' },
    body,
  });
  const form = await webRequest.formData();
  const moduleEntry = form.get('module');
  const moduleId = typeof moduleEntry === 'string' ? moduleEntry.toLowerCase() : '';
  const exercises = moduleId === 'c00' ? c00Exercises : cTests[moduleId] ?? shellTests[moduleId];
  if (!exercises) throw new Error('Bu modül için otomatik sınav henüz hazır değil.');
  const grading = getGradingProfile(moduleId);
  if (!grading || grading.weights.length !== exercises.length) throw new Error('Bu modülün değerlendirme ölçeği hazır değil.');

  const files = new Map();
  for (const entry of form.getAll('files')) {
    if (typeof entry === 'string') throw new Error('Geçersiz teslim dosyası.');
    const safeName = entry.name.replaceAll('\\', '/');
    if (!exercises.some((exercise) => exerciseFiles(exercise).some((name) => safeName === exercise.id + '/' + name))) {
      throw new Error('Beklenmeyen teslim yolu: ' + safeName);
    }
    if (files.has(safeName)) throw new Error(`Aynı isimde birden fazla dosya var: ${safeName}`);
    if (entry.size > MAX_FILE_BYTES) throw new Error(`${safeName} dosyası 64 KB sınırını aşıyor.`);
    files.set(safeName, Buffer.from(await entry.arrayBuffer()));
  }

  if (!files.size) throw new Error('Teslimde en az ex00 bulunmalı.');
  const partialExercise = exercises.find((exercise) => {
    const names = exerciseFiles(exercise);
    return names.some((name) => files.has(exercise.id + '/' + name))
      && names.some((name) => !files.has(exercise.id + '/' + name));
  });
  if (partialExercise) {
    const missing = exerciseFiles(partialExercise).find((name) => !files.has(partialExercise.id + '/' + name));
    throw new Error(`${partialExercise.id}/${missing} eksik. Egzersizin bütün dosyaları birlikte teslim edilmeli.`);
  }
  const submittedExercises = exercises.filter((exercise) => exerciseFiles(exercise).every((name) => files.has(exercise.id + '/' + name)));
  const lastSubmitted = exercises.findLastIndex((exercise) => exerciseFiles(exercise).some((name) => files.has(exercise.id + '/' + name)));
  const gap = exercises.find((exercise, index) => index <= lastSubmitted && !submittedExercises.includes(exercise));
  if (gap) throw new Error(`${gap.id}/${gap.file} eksik. Egzersizler ex00'dan başlayarak arada boşluk bırakmadan teslim edilmeli.`);
  const expectedFileCount = submittedExercises.reduce((sum, exercise) => sum + exerciseFiles(exercise).length, 0);
  if (files.size !== expectedFileCount) throw new Error('Teslimde yalnızca subjectte belirtilen dosyalar bulunmalı.');
  return { module: moduleId, files, exercises: submittedExercises, allExercises: exercises, grading };
}

async function parseGitHubSubmission(request) {
  let body;
  try { body = JSON.parse((await readRequest(request)).toString('utf8')); }
  catch { throw new Error('GitHub teslim isteği okunamadı.'); }
  const moduleId = typeof body.module === 'string' ? body.module.toLowerCase() : '';
  const exercises = moduleId === 'c00' ? c00Exercises : cTests[moduleId] ?? shellTests[moduleId];
  if (!exercises) throw new Error('Bu modül için otomatik sınav henüz hazır değil.');
  const grading = getGradingProfile(moduleId);
  if (!grading || grading.weights.length !== exercises.length)
    throw new Error('Bu modülün değerlendirme ölçeği hazır değil.');
  const submission = await cloneGitHubSubmission(body.repositoryUrl, moduleId, exercises, temporaryRoot);
  return { module: moduleId, ...submission, allExercises: exercises, grading };
}

async function evaluateExercise(exercise, source, moduleDirectory) {
  const scenario = c00Case(exercise);
  const startedAt = Date.now();
  const exerciseDirectory = resolve(moduleDirectory, exercise.id);
  const sourcePath = join(exerciseDirectory, exercise.file);
  const harnessPath = join(exerciseDirectory, 'cwork_harness.c');

  await mkdir(exerciseDirectory, { recursive: true });
  if (source.includes(0)) {
    return { id: exercise.id, title: exercise.title, status: 'failed', stage: 'validation', message: 'Kaynak dosyada geçersiz ikili veri var.', durationMs: Date.now() - startedAt };
  }

  await Promise.all([
    writeFile(sourcePath, source),
    writeFile(harnessPath, scenario.harness, 'utf8'),
  ]);

  const compileFlags = ['-std=c17', '-Wall', '-Wextra', '-Werror', '-fno-stack-protector'];
  const objectCompile = await runSandbox(exerciseDirectory,
    ['/usr/bin/gcc', ...compileFlags, '-c', '/input/' + exercise.file, '-o', '/input/student.o'],
    { writable: true, seconds: 6, memory: 512 });
  if (objectCompile.code !== 0) {
    return { id: exercise.id, title: exercise.title, status: 'failed', stage: 'compile', message: cleanDiagnostic(objectCompile.stderr, exerciseDirectory) || 'Derleme başarısız.', durationMs: Date.now() - startedAt };
  }

  const symbols = await runSandbox(exerciseDirectory, ['/usr/bin/nm', '-u', '/input/student.o']);
  const unknownSymbols = symbols.stdout.toString('utf8').split(/\r?\n/u)
    .map((line) => line.trim().split(/\s+/u).at(-1))
    .filter((symbol) => symbol && symbol !== 'write');
  if (symbols.code !== 0 || unknownSymbols.length > 0) {
    return { id: exercise.id, title: exercise.title, status: 'failed', stage: 'rules', message: unknownSymbols.length > 0 ? `İzin verilmeyen çağrı: ${unknownSymbols.join(', ')}` : 'Kullanılan fonksiyonlar doğrulanamadı.', durationMs: Date.now() - startedAt };
  }

  const link = await runSandbox(exerciseDirectory, ['/usr/bin/gcc', ...compileFlags, '/input/student.o', '/input/cwork_harness.c', '-o', '/input/program'], { writable: true, seconds: 6, memory: 512 });
  if (link.code !== 0) {
    return { id: exercise.id, title: exercise.title, status: 'failed', stage: 'link', message: cleanDiagnostic(link.stderr, exerciseDirectory) || 'Test programı oluşturulamadı.', durationMs: Date.now() - startedAt };
  }

  const execution = await runSandbox(exerciseDirectory, ['/input/program']);
  if (execution.timedOut || execution.code === 124 || execution.code === 137) {
    return { id: exercise.id, title: exercise.title, status: 'failed', stage: 'runtime', message: 'Program süre sınırını aştı.', durationMs: Date.now() - startedAt };
  }
  if (execution.outputLimited) {
    return { id: exercise.id, title: exercise.title, status: 'failed', stage: 'runtime', message: 'Program izin verilenden fazla çıktı üretti.', durationMs: Date.now() - startedAt };
  }
  if (execution.code !== 0) {
    return { id: exercise.id, title: exercise.title, status: 'failed', stage: 'runtime', message: cleanDiagnostic(execution.stderr, exerciseDirectory) || `Program ${execution.code} koduyla kapandı.`, durationMs: Date.now() - startedAt };
  }
  if (!execution.stdout.equals(scenario.expected)) {
    return { id: exercise.id, title: exercise.title, status: 'failed', stage: 'output', message: outputFailure(exercise, scenario, execution.stdout), durationMs: Date.now() - startedAt };
  }

  const learning = await checkGeneration(exerciseDirectory, exercise);
  if (learning) return { id: exercise.id, title: exercise.title, status: 'failed', ...learning, durationMs: Date.now() - startedAt };
  return { id: exercise.id, title: exercise.title, status: 'passed', stage: 'complete', message: '', durationMs: Date.now() - startedAt };
}

async function evaluateSubmission(submission) {
  await mkdir(temporaryRoot, { recursive: true });
  const workDirectory = resolve(temporaryRoot, randomUUID());
  if (!workDirectory.startsWith(`${temporaryRoot}${sep}`)) throw new Error('Geçici test klasörü oluşturulamadı.');
  await mkdir(workDirectory, { recursive: true });

  try {
    const results = [];
    for (const exercise of submission.exercises) {
      const evaluate = submission.module === 'c00'
        ? evaluateExercise
        : submission.module in cTests ? evaluateCExercise : evaluateShellExercise;
      const names = exerciseFiles(exercise);
      const sources = new Map(names.map((name) => [name, submission.files.get(exercise.id + '/' + name)]));
      results.push(await evaluate(exercise, names.length === 1 ? sources.get(names[0]) : sources, workDirectory));
    }
    const passed = results.filter((result) => result.status === 'passed').length;
    const grade = scoreAutomatedResults(
      submission.module,
      submission.allExercises.map((exercise) => exercise.id),
      results,
    );
    if (!grade) throw new Error('Değerlendirme ölçeği uygulanamadı.');
    return {
      module: submission.module,
      ...(submission.repositoryUrl ? { repositoryUrl: submission.repositoryUrl } : {}),
      ...(submission.commitSha ? { commitSha: submission.commitSha } : {}),
      policyVersion: GRADING_POLICY_VERSION,
      outcome: grade.outcome,
      score: grade.score,
      passScore: submission.grading.passScore,
      maxScore: submission.grading.maxScore,
      submitted: results.length,
      passed,
      total: submission.allExercises.length,
      results,
    };
  }
  finally {
    await rm(workDirectory, { recursive: true, force: true });
  }
}

let activeEvaluations = 0;
await mkdir(temporaryRoot, { recursive: true });
let sandboxReady = await probeSandbox(temporaryRoot);
let checkedAt = Date.now();
let healthCheck = null;
async function checkSandbox(force = false) {
  if (!force && Date.now() - checkedAt < 5000) return sandboxReady;
  if (!healthCheck) {
    healthCheck = probeSandbox(temporaryRoot).then(async (ready) => ready || await probeSandbox(temporaryRoot)).then((ready) => {
      sandboxReady = ready;
      checkedAt = Date.now();
      return ready;
    }).finally(() => { healthCheck = null; });
  }
  return healthCheck;
}

const server = createServer(async (request, response) => {
  const send = async (webResponse) => {
    if (response.destroyed || response.writableEnded) return;
    response.writeHead(webResponse.status, Object.fromEntries(webResponse.headers));
    response.end(Buffer.from(await webResponse.arrayBuffer()));
  };

  try {
    if (request.method === 'GET' && request.url === '/health') {
      // Health checks must respond immediately. Refresh a stale sandbox state
      // in the background so the VDS startup command can never hang on WSL.
      void checkSandbox().catch(() => {});
      await send(json({ ready: sandboxReady, modules: ['c00', ...Object.keys(cTests), 'shell00', 'shell01'], activeEvaluations, sandbox: 'wsl2-bubblewrap' }, sandboxReady ? 200 : 503));
      return;
    }
    if (request.method !== 'POST' || !['/evaluate', '/evaluate/github', '/storage/read', '/storage/delete', '/storage/delete-piscine-users', '/storage/delete-users'].includes(request.url)) {
      await send(json({ error: 'Bulunamadı.' }, 404));
      return;
    }
    if (request.headers['x-cwork-runner'] !== 'local-site-v1') {
      await send(json({ error: 'Yetkisiz yerel istek.' }, 403));
      return;
    }
    if (request.url.startsWith('/storage/')) {
      try {
        const body = JSON.parse((await readRequest(request)).toString('utf8'));
        if (request.url === '/storage/delete-users') {
          await deleteUserArchives(body.userIds);
          await send(json({ ok: true }));
        } else if (request.url === '/storage/delete-piscine-users') {
          await deletePiscineUserArchives(body.userIds);
          await send(json({ ok: true }));
        } else if (request.url === '/storage/delete') {
          await deleteArchive(body.userId, body.scope, body.projectId, body.attemptId);
          await send(json({ ok: true }));
        } else {
          const result = await readArchive(body.userId, body.scope, body.projectId, body.attemptId);
          await send(json(result));
        }
      } catch { await send(json({ error: 'Yerel arşiv işlemi tamamlanamadı.' }, 400)); }
      return;
    }

    if (activeEvaluations >= 2) { await send(json({ error: 'İki teslim değerlendiriliyor. Kısa süre sonra tekrar dene; puan kaydedilmedi.' }, 429)); return; }
    activeEvaluations++;
    try {
      let submission;
      try { submission = request.url === '/evaluate/github'
        ? await parseGitHubSubmission(request)
        : await parseSubmission(request); }
      catch (error) {
        await send(json({ error: error instanceof Error ? error.message : 'Teslim okunamadı.' }, 400));
        return;
      }
      if (!await checkSandbox(true)) {
        await send(json({ error: 'Test ortamı hazır değil. Puan kaydedilmedi; site.cmd panelinden yeniden başlat.' }, 503));
        return;
      }
      const userId = request.headers['x-cwork-user'];
      const attemptId = request.headers['x-cwork-attempt'];
      if (userId || attemptId) identity(userId, 'piscine', submission.module, attemptId);
      const result = await evaluateSubmission(submission);
      if (userId && attemptId) await archiveSubmission(userId, attemptId, submission);
      await send(json(result));
    } finally {
      activeEvaluations--;
    }
  }
  catch (error) {
    console.error('Evaluation infrastructure error:', error);
    sandboxReady = false;
    checkedAt = 0;
    await send(json({ error: 'Test motorunda bir sorun oluştu. Puan kaydedilmedi; site.cmd panelini kontrol et.' }, 503));
  }
});

server.requestTimeout = 30_000;
server.headersTimeout = 10_000;
server.listen(PORT, HOST);
