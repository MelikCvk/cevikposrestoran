// POS, merkez ve sync client'ı birlikte başlatır.
import { spawn } from 'node:child_process';

const root = new URL('..', import.meta.url);
const children = ['src/central/server.js', 'src/local/server.js', 'src/local/sync-client.js'].map((file) =>
  spawn(process.execPath, ['--env-file=.env', file], { stdio: 'inherit', cwd: root }));
const stop = () => children.forEach((c) => c.kill());
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
children.forEach((c) => c.on('exit', (code) => { if (code) process.exitCode = code; stop(); }));
