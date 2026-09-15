import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { runSandbox } from './sandbox.mjs';

const make = (id, title, file, cases) => ({ id, title, file, cases });
const outputCase = (setup, expected, input = '') => ({ setup, expected, input });

export function isGitLastFiveCommand(source) {
  const lines = source.toString('utf8').split('\n').map((line) => line.trim()).filter(Boolean);
  if (lines[0]?.startsWith('#!')) lines.shift();
  if (lines.length !== 1) return false;
  const command = lines[0].replace(/\s+/gu, ' ');
  return /^git rev-list --max-count(?:=| )5 HEAD$/u.test(command)
    || /^git log (?:-5|-n 5|--max-count(?:=| )5) --format(?:=| )(?:%H|'%H'|"%H")$/u.test(command);
}

function displayText(value, limit = 180) {
  if (!value.length) return '<boş çıktı>';
  const visible = value.replaceAll('\\', '\\\\').replaceAll('\r', '\\r').replaceAll('\n', '\\n').replaceAll('\t', '\\t');
  return visible.length > limit ? visible.slice(0, limit) + '…' : visible;
}

function caseFailure(exercise, test, index, actual = null) {
  const lines = [`Test: davranış senaryosu ${index + 1}/${exercise.cases.length}.`];
  if (test.input !== undefined) lines.push(`Standart girdi: "${displayText(test.input)}".`);
  if (test.expected !== undefined) lines.push(`Beklenen çıktı: "${displayText(test.expected)}".`);
  if (actual !== null) lines.push(`Alınan çıktı: "${displayText(actual)}".`);
  if (test.verify) lines.push('Dosya, dizin, izin veya bağlantı koşullarından en az biri sağlanmadı.');
  return lines.join('\n');
}

function capturedOutput(stderr) {
  const marker = '__CWORK_ACTUAL_HEX__';
  const index = stderr.lastIndexOf(marker);
  if (index < 0) return null;
  const bytes = stderr.slice(index + marker.length).match(/\b[0-9a-f]{2}\b/giu) ?? [];
  return Buffer.from(bytes.map((byte) => Number.parseInt(byte, 16))).toString('utf8');
}

export const shellTests = {
  shell00: [
    make('ex00', 'Z', 'z', []),
    make('ex01', 'Dosya ve izinler', 'permissions.sh', [
      { setup: 'umask 077', verify: '[ -d workspace ] && [ "$(stat -c %a workspace)" = 700 ] && [ -f workspace/message.txt ] && [ "$(stat -c %a workspace/message.txt)" = 640 ] && printf "42\\n" | cmp -s - workspace/message.txt' },
      { setup: 'umask 002', verify: '[ -d workspace ] && [ "$(stat -c %a workspace)" = 700 ] && [ "$(stat -c %a workspace/message.txt)" = 640 ] && printf "42\\n" | cmp -s - workspace/message.txt' },
    ]),
    make('ex02', 'Bağlantılar', 'links.sh', [
      { setup: ':', verify: '[ -f original.txt ] && [ ! -L original.hard ] && [ "$(stat -c %i original.txt)" = "$(stat -c %i original.hard)" ] && [ "$(readlink original.link)" = original.txt ] && printf "shell\\n" | cmp -s - original.txt' },
    ]),
    make('ex03', 'Dizin görünümü', 'list.sh', [
      outputCase('mkdir beta .hidden; touch alpha "two words" .secret beta/nested', 'alpha\nbeta/\ntwo words\n'),
      outputCase('mkdir Z a; touch B zzz', 'B\nZ/\na/\nzzz\n'),
      outputCase(':', ''),
    ]),
    { ...make('ex04', 'Son commitler', 'git_commit.sh', []), commandOnly: 'git-last-five' },
    make('ex05', 'Yedekleri bul', 'find_backups.sh', [
      outputCase('mkdir -p sub "folder~"; touch "draft~" "#memo#" "#one" normal sub/"a b~"; ln -s draft~ link~', './#memo#\n./draft~\n./sub/a b~\n'),
      outputCase('mkdir empty; touch safe', ''),
    ]),
  ],
  shell01: [
    make('ex00', 'Shell dosyalarını bul', 'find_sh.sh', [
      outputCase('mkdir sub; touch a.sh sub/a.sh sub/"two words.sh" .hidden.sh nope.sh.txt; ln -s a.sh link.sh', '.hidden\na\na\ntwo words\n'),
      outputCase('touch x.sh.sh a.SH plain', 'x.sh\n'),
      outputCase(':', ''),
    ]),
    make('ex01', 'Dosyaları say', 'count_files.sh', [
      outputCase('mkdir -p a/b .hidden; touch a/x .secret "two words"; ln -s a link', '7\n'),
      outputCase(':', '1\n'),
    ]),
    make('ex02', 'Bir satır atla', 'skip.sh', [
      outputCase(':', 'one\nthree\nfive\n', 'one\ntwo\nthree\nfour\nfive\n'),
      outputCase(':', '\nlast\n', '\nx\nlast\n'),
      outputCase(':', '', ''),
    ]),
    make('ex03', 'Kullanıcı adları', 'users.sh', [
      outputCase(':', 'amy\nzeta\n', '# comment\nzeta:x:2:2::/tmp:/bin/sh\n\namy:x:1:1::/tmp:/bin/sh\nzeta:x:3:3::/tmp:/bin/sh\n'),
      outputCase(':', 'Z\na\n', 'a:x:1\nZ:x:2\n#x\n'),
      outputCase(':', '', '# only comments\n\n'),
    ]),
    make('ex04', 'Aralık ve sıralama', 'range.sh', [
      outputCase('export FT_LINE1=2 FT_LINE2=3', 'charlie, bravo.\n', 'alpha\ncharlie\nbravo\ndelta\n'),
      outputCase('export FT_LINE1=1 FT_LINE2=1', 'z.\n', 'a\nz\nb\n'),
      outputCase('export FT_LINE1=2 FT_LINE2=2', 'a.\n', 'a\na\nb\n'),
    ]),
    make('ex05', 'Taban dönüşümü', 'add.sh', [
      outputCase('export FT_NBR1=101 FT_NBR2=11', '8\n'),
      outputCase('export FT_NBR1=0000 FT_NBR2=0', '0\n'),
      outputCase('export FT_NBR1=000101 FT_NBR2=000001', '6\n'),
      outputCase('export FT_NBR1=1111111111111111 FT_NBR2=1111111111111111', '131070\n'),
    ]),
  ],
};

export async function evaluateShellExercise(exercise, source, moduleDirectory) {
  const start = Date.now();
  const result = (passed, stage, message) => ({ id: exercise.id, title: exercise.title, status: passed ? 'passed' : 'failed', stage, message, durationMs: Date.now() - start });
  if (exercise.file === 'z') {
    return source.equals(Buffer.from('Z\n')) ? result(true, 'complete', '') : result(false, 'output', 'Test: z dosyasının tam bayt içeriği.\nBeklenen çıktı: "Z\\n".\nAlınan çıktı: "' + displayText(source.toString('utf8')) + '".');
  }
  if (source.includes(0) || source.includes(13) || source.subarray(0, 3).equals(Buffer.from([239, 187, 191]))) {
    return result(false, 'validation', 'Betiği UTF-8 (BOM olmadan), LF satır sonlarıyla kaydet.');
  }
  const directory = join(moduleDirectory, exercise.id);
  await mkdir(directory, { recursive: true });
  await writeFile(join(directory, 'answer.sh'), source);
  const syntax = await runSandbox(directory, ['/bin/sh', '-n', '/input/answer.sh']);
  if (syntax.code !== 0) return result(false, 'compile', syntax.stderr.toString('utf8').slice(0, 1500) || 'Shell sözdizimi doğrulanamadı.');
  if (exercise.commandOnly === 'git-last-five') {
    return isGitLastFiveCommand(source)
      ? result(true, 'complete', '')
      : result(false, 'output', 'git_commit.sh yalnızca son beş tam commit hash’ini isteyen tek Git komutunu içermeli.');
  }

  for (const [index, test] of exercise.cases.entries()) {
    await writeFile(join(directory, 'stdin.txt'), test.input ?? '');
    await writeFile(join(directory, 'expected.txt'), test.expected ?? '');
    const check = test.verify ?? `cmp -s ${test.dynamicExpected ? '/tmp/expected' : '/input/expected.txt'} /tmp/actual`;
    const command = `set -eu
mkdir /tmp/work
cd /tmp/work
${test.setup}
set +e
/bin/sh /input/answer.sh < /input/stdin.txt > /tmp/actual
program_status=$?
set -e
test_status=$program_status
if [ "$program_status" -eq 0 ]; then
  if ${check}; then test_status=0; else test_status=$?; fi
fi
if [ "$test_status" -ne 0 ]; then
  printf '__CWORK_ACTUAL_HEX__' >&2
  /usr/bin/od -An -v -tx1 /tmp/actual >&2
  exit "$test_status"
fi
`;
    const execution = await runSandbox(directory, ['/bin/sh', '-c', command], { seconds: 4 });
    if (process.env.CWORK_RUNNER_DEBUG && execution.code !== 0) {
      console.error(exercise.id, execution.code, execution.stderr.toString());
    }
    if (execution.timedOut || [124, 137].includes(execution.code)) return result(false, 'runtime', 'Betik süre sınırını aştı.');
    if (execution.outputLimited) return result(false, 'runtime', 'Betik çıktı sınırını aştı.');
    if (execution.code !== 0) return result(false, 'output', caseFailure(exercise, test, index, capturedOutput(execution.stderr.toString('utf8'))));
  }
  return result(true, 'complete', '');
}
