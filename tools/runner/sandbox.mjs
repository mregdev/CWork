import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';

const modernWsl = process.env.ProgramFiles ? join(process.env.ProgramFiles, 'WSL', 'wsl.exe') : '';
const wslCommand = modernWsl && existsSync(modernWsl) ? modernWsl : 'wsl.exe';
const requestedWslUser = process.env.CWORK_WSL_USER?.trim() ?? '';
const wslUser = /^[a-z_][a-z0-9_-]*$/u.test(requestedWslUser) ? requestedWslUser : 'cwork';

export function windowsPathToWsl(path) {
  const match = /^([a-zA-Z]):\\(.*)$/u.exec(resolve(path));
  if (!match) throw new Error('Test klasörü WSL tarafından okunamıyor.');
  return `/mnt/${match[1].toLowerCase()}/${match[2].split('\\').join('/')}`;
}

export function runCommand(command, args, timeoutMs = 15000) {
  return new Promise((resolveResult) => {
    const child = spawn(command, args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    const stdout = [], stderr = [];
    let bytes = 0, timedOut = false, outputLimited = false, settled = false;
    const finish = (code, error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolveResult({ code: code ?? -1, stdout: Buffer.concat(stdout), stderr: error ? Buffer.from(error.message) : Buffer.concat(stderr), timedOut, outputLimited });
    };
    const timer = setTimeout(() => {
      timedOut = true;
      // Killing only wsl.exe can leave its Linux child and inherited pipes alive.
      // End the full Windows process tree, close our streams and settle even if
      // WSL never emits a close event.
      if (process.platform === 'win32' && child.pid) {
        const killer = spawn('taskkill.exe', ['/pid', String(child.pid), '/t', '/f'], {
          windowsHide: true,
          stdio: 'ignore',
        });
        killer.unref();
      } else {
        child.kill('SIGKILL');
      }
      child.stdout.destroy();
      child.stderr.destroy();
      finish(-1, new Error('Komut zaman asimina ugradi.'));
    }, timeoutMs);
    const collect = (target) => (chunk) => {
      bytes += chunk.length;
      if (bytes > 256 * 1024) { outputLimited = true; return; }
      target.push(chunk);
    };
    // Drain excess output; the Linux timeout owns and terminates the full process group.
    child.stdout.on('data', collect(stdout));
    child.stderr.on('data', collect(stderr));
    child.on('error', (error) => finish(-1, error));
    child.on('close', (code) => finish(code));
  });
}

export class SandboxUnavailableError extends Error {
  constructor() {
    super('Test ortamı çalıştırılamadı. Puan kaydedilmedi; site.cmd panelinden yeniden başlat.');
    this.name = 'SandboxUnavailableError';
  }
}

export async function runSandbox(directory, command, { writable = false, seconds = 3, memory = 256 } = {}) {
  const marker = '__CWORK_SANDBOX_STARTED__\n';
  const result = await runCommand(wslCommand, [
    '-d', 'Ubuntu', '-u', wslUser, '--exec', '/usr/bin/timeout', '--signal=KILL', `${seconds}s`,
    '/usr/bin/bwrap', '--unshare-all', '--die-with-parent', '--new-session', '--cap-drop', 'ALL',
    '--ro-bind', '/usr', '/usr', '--symlink', 'usr/bin', '/bin',
    '--ro-bind', '/etc/alternatives', '/etc/alternatives',
    '--symlink', 'usr/lib', '/lib', '--symlink', 'usr/lib64', '/lib64',
    '--proc', '/proc', '--dev', '/dev', '--tmpfs', '/tmp', '--tmpfs', '/run',
    writable ? '--bind' : '--ro-bind', windowsPathToWsl(directory), '/input', '--chdir', '/tmp',
    '--clearenv', '--setenv', 'PATH', '/usr/bin', '--setenv', 'LANG', 'C', '--setenv', 'LC_ALL', 'C',
    '--setenv', 'HOME', '/tmp', '--setenv', 'TMPDIR', '/tmp',
    '/usr/bin/prlimit', `--cpu=${seconds}`, `--as=${memory * 1024 * 1024}`, '--nproc=128', '--fsize=8388608', '--',
    // The trusted wrapper confirms WSL, bwrap and resource limits were entered.
    // Without this marker an infrastructure failure must never become a grade.
    '/bin/sh', '-c', 'printf "__CWORK_SANDBOX_STARTED__\\n" >&2; exec "$@"', 'cwork-sandbox',
    ...command,
  ], (seconds + 5) * 1000);
  const markerBytes = Buffer.from(marker);
  if (result.timedOut || !result.stderr.subarray(0, markerBytes.length).equals(markerBytes)) {
    throw new SandboxUnavailableError();
  }
  return { ...result, stderr: result.stderr.subarray(markerBytes.length) };
}

export async function probeSandbox(directory) {
  try {
  const result = await runSandbox(directory, ['/bin/sh', '-c',
    'command -v gcc clang nm ar make git find sort awk sed stat readlink cmp >/dev/null && gcc --version >/dev/null && make --version >/dev/null && awk "BEGIN {printf \\"ready\\"}"'], { seconds: 5 });
  return result.code === 0 && result.stdout.toString() === 'ready';
  } catch { return false; }
}
