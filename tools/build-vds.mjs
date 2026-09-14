import { spawn } from 'node:child_process';
import { resolve } from 'node:path';

const cli = resolve('node_modules/vinext/dist/cli.js');
const child = spawn(process.execPath, [cli, 'build'], {
  stdio: 'inherit',
  env: { ...process.env, CWORK_STANDALONE: '1' },
  windowsHide: true,
});

child.on('error', (error) => {
  console.error('VDS derlemesi başlatılamadı:', error.message);
  process.exitCode = 1;
});
child.on('exit', (code) => {
  process.exitCode = code ?? 1;
});
