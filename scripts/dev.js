const { spawn } = require('child_process');
const path = require('path');

const rootDir = path.resolve(__dirname, '..');
const isWin = process.platform === 'win32';

function startProcess(label, color, cmd, args) {
  const child = spawn(cmd, args, {
    cwd: rootDir,
    shell: isWin,
    stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, FORCE_COLOR: '1' },
  });

  const prefix = `\x1b[${color}m[${label}]\x1b[0m `;
  child.stdout.on('data', (chunk) => {
    chunk
      .toString()
      .split(/\r?\n/)
      .filter(Boolean)
      .forEach((line) => console.log(`${prefix}${line}`));
  });

  child.stderr.on('data', (chunk) => {
    chunk
      .toString()
      .split(/\r?\n/)
      .filter(Boolean)
      .forEach((line) => console.error(`${prefix}${line}`));
  });

  return child;
}

console.log('\x1b[36m========================================================\x1b[0m');
console.log('\x1b[36m  QuantPulse Financial Terminal · 前后端分离联调启动中  \x1b[0m');
console.log('\x1b[36m  Backend API : http://localhost:3001/api/health        \x1b[0m');
console.log('\x1b[36m  Frontend UI : http://localhost:5173                   \x1b[0m');
console.log('\x1b[36m========================================================\x1b[0m');

const backend = startProcess('BACKEND', '33', 'node', ['backend/src/server.js']);
const frontend = startProcess('FRONTEND', '32', 'npm', ['--workspace=frontend', 'run', 'dev']);

function shutdown() {
  backend.kill();
  frontend.kill();
  process.exit(0);
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
