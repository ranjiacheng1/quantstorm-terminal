const { spawn } = require('child_process');
const path = require('path');
const net = require('net');

const rootDir = path.resolve(__dirname, '..');
const children = new Set();
let stopping = false;

function shutdown(code = 0) {
  if (stopping) return;
  stopping = true;
  process.exitCode = code;
  for (const child of children) child.kill();
}

function checkPort(port) {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once('error', error => reject(new Error(`端口 ${port} 不可用 (${error.code})。请停止已有服务后重试。`)));
    server.listen({ port, exclusive: true }, () => server.close(resolve));
  });
}

function startProcess(label, args, env = {}) {
  const child = spawn(process.execPath, args, {
    cwd: rootDir,
    stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, ...env },
  });
  children.add(child);
  for (const stream of [child.stdout, child.stderr]) {
    stream.on('data', chunk => {
      for (const line of chunk.toString().split(/\r?\n/).filter(Boolean)) {
        console.log(`[${label}] ${line}`);
      }
    });
  }
  child.on('error', error => {
    console.error(`[${label}] 启动失败: ${error.message}`);
    shutdown(1);
  });
  child.on('exit', (code, signal) => {
    children.delete(child);
    if (!stopping) {
      console.error(`[${label}] 意外退出 (code=${code}, signal=${signal})，停止联调。`);
      shutdown(1);
    }
  });
}

async function main() {
  await checkPort(3001);
  await checkPort(5173);
  if (stopping) return;
  const viteCli = path.join(path.dirname(require.resolve('vite/package.json')), 'bin/vite.js');
  console.log('正在启动：后端 http://localhost:3001 · 前端 http://localhost:5173');
  startProcess('BACKEND', ['backend/src/server.js'], { PORT: '3001' });
  startProcess('FRONTEND', [viteCli, 'frontend', '--port', '5173', '--strictPort']);
}

process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));
main().catch(error => {
  console.error(`[启动失败] ${error.message}`);
  shutdown(1);
});
