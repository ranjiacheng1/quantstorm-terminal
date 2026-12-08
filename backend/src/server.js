const app = require('./app');
const { startIntelScheduler, runScheduledSync } = require('./intel/service');

const PORT = process.env.PORT || 3001;

app.listen(PORT, () => {
  console.log(`[QuantStorm Backend] API server listening on http://localhost:${PORT}`);
  console.log(`[QuantStorm Backend] Health check: http://localhost:${PORT}/api/health`);

  // 启动每 5 分钟自动轮询自选 A 股场外情报任务，并在启动 2 秒后预热一次基础数据
  startIntelScheduler(5 * 60 * 1000);
  setTimeout(() => {
    runScheduledSync().catch((err) => console.warn('[IntelScheduler] Initial warmup skipped:', err.message));
  }, 2000);
});
