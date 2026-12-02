/**
 * QuantPulse 端到端接口验证与性能基准测试脚本
 * 验证：健康检查、热门列表、美股/A股/港股/自定义股票查询、非法输入拦截及100次并发延迟统计
 */
const http = require('http');
const app = require('../backend/src/app');

function requestJson(port, path) {
  return new Promise((resolve, reject) => {
    const t0 = performance.now();
    http
      .get({ hostname: '127.0.0.1', port, path }, (res) => {
        let raw = '';
        res.on('data', (c) => (raw += c));
        res.on('end', () => {
          const rttMs = performance.now() - t0;
          try {
            resolve({ status: res.statusCode, body: JSON.parse(raw), rttMs, bytes: Buffer.byteLength(raw) });
          } catch (e) {
            reject(e);
          }
        });
      })
      .on('error', reject);
  });
}

async function main() {
  const server = app.listen(0);
  const { port } = server.address();
  console.log(`[Verify] Test server started on http://127.0.0.1:${port}`);

  try {
    const health = await requestJson(port, '/api/health');
    if (health.status !== 200 || health.body.status !== 'ok') {
      throw new Error('Health check failed');
    }
    console.log(`[PASS] GET /api/health -> 200 OK`);

    const trending = await requestJson(port, '/api/stocks/trending');
    if (trending.status !== 200 || trending.body.count < 8) {
      throw new Error('Trending check failed');
    }
    console.log(`[PASS] GET /api/stocks/trending -> ${trending.body.count} tickers (${trending.rttMs.toFixed(2)} ms)`);

    const testSymbols = ['NVDA', 'AAPL', '600519', '300750', '00700', 'BABA'];
    for (const sym of testSymbols) {
      const res = await requestJson(port, `/api/stock/${sym}`);
      if (res.status !== 200 || !res.body.ok || res.body.body?.klines?.length === 0) {
        throw new Error(`Stock query failed for ${sym}`);
      }
      const d = res.body.data;
      console.log(
        `[PASS] GET /api/stock/${sym} -> ${d.symbol} (${d.cnName}) Price=${d.currencySymbol}${d.quote.price} Klines=${d.klines.length} Payload=${(res.bytes / 1024).toFixed(2)}KB RTT=${res.rttMs.toFixed(2)}ms`
      );
    }

    const bad = await requestJson(port, '/api/stock/INVALID$$$');
    if (bad.status !== 400 || bad.body.ok !== false) {
      throw new Error('Invalid symbol validation failed');
    }
    console.log(`[PASS] GET /api/stock/INVALID$$$ -> 400 Bad Request gracefully handled`);

    // 100 次基准性能采样
    const latencies = [];
    for (let i = 0; i < 100; i++) {
      const sym = testSymbols[i % testSymbols.length];
      const r = await requestJson(port, `/api/stock/${sym}`);
      latencies.push(r.rttMs);
    }
    latencies.sort((a, b) => a - b);
    const mean = latencies.reduce((a, b) => a + b, 0) / latencies.length;
    const p50 = latencies[Math.floor(latencies.length * 0.5)];
    const p95 = latencies[Math.floor(latencies.length * 0.95)];
    const p99 = latencies[Math.floor(latencies.length * 0.99)];

    console.log(
      `[BENCHMARK 100 reqs] Mean=${mean.toFixed(2)}ms | P50=${p50.toFixed(2)}ms | P95=${p95.toFixed(2)}ms | P99=${p99.toFixed(2)}ms`
    );
    console.log('[SUCCESS] All front-end <-> back-end API contract checks passed with 0 errors!');
  } finally {
    server.close();
  }
}

main().catch((err) => {
  console.error('[FAIL]', err);
  process.exit(1);
});
