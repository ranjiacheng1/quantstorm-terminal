const express = require('express');
const cors = require('cors');
const path = require('path');
const fs = require('fs');
const { getStockQuote, getTrendingStocks } = require('./stockEngine');
const {
  ingestStockIntel,
  queryIntelItems,
  startIntelScheduler,
  stopIntelScheduler,
  runScheduledSync,
  getSchedulerStatus,
} = require('./intel/service');

const app = express();

app.use(cors());
app.use(express.json());

const apiRouter = express.Router();

/**
 * API 健康检查接口
 */
apiRouter.get('/health', (req, res) => {
  res.json({
    status: 'ok',
    service: 'QuantStorm Financial & Off-Market Intel API',
    version: '2.0.0',
    timestamp: new Date().toISOString(),
    uptimeSeconds: Math.round(process.uptime()),
    intelScheduler: getSchedulerStatus(),
  });
});

/**
 * 获取热门股票跑马灯与快捷列表
 */
apiRouter.get('/stocks/trending', async (req, res) => {
  const start = performance.now();
  const items = await getTrendingStocks();
  const latencyMs = Number((performance.now() - start).toFixed(2));
  res.json({
    ok: true,
    count: items.length,
    latencyMs,
    data: items,
  });
});

/**
 * 核心链路接口：接收股票代码 -> 返回实时行情、30日K线、五档盘口与量化指标
 */
apiRouter.get('/stock/:symbol', async (req, res) => {
  const start = performance.now();
  const rawSymbol = req.params.symbol;
  const result = await getStockQuote(rawSymbol);
  const latencyMs = Number((performance.now() - start).toFixed(2));

  if (result.error) {
    return res.status(400).json({
      ok: false,
      error: result.error,
      message: result.message,
      latencyMs,
    });
  }

  return res.json({
    ok: true,
    latencyMs,
    data: result,
  });
});

/**
 * 支持查询参数形式 GET /api/stock?symbol=NVDA
 */
apiRouter.get('/stock', async (req, res) => {
  const symbol = req.query.symbol || 'NVDA';
  const start = performance.now();
  const result = await getStockQuote(symbol);
  const latencyMs = Number((performance.now() - start).toFixed(2));

  if (result.error) {
    return res.status(400).json({
      ok: false,
      error: result.error,
      message: result.message,
      latencyMs,
    });
  }

  return res.json({
    ok: true,
    latencyMs,
    data: result,
  });
});

// ==================== Phase 2：A股真实场外信息源抓取、清洗与结构化存储接口 ====================

/**
 * 1) 触发多源真实抓取、清洗去噪与 SQLite 幂等入库
 * POST /api/intel/fetch  Body: { "query": "600519" }
 */
apiRouter.post('/intel/fetch', async (req, res) => {
  try {
    const query = req.body?.query || req.query?.query || '';
    const result = await ingestStockIntel(query);
    if (!result.ok) {
      const statusCode = result.error === 'ALL_SOURCES_FAILED' ? 502 : 400;
      return res.status(statusCode).json(result);
    }
    return res.json(result);
  } catch (err) {
    return res.status(500).json({
      ok: false,
      error: 'INTEL_FETCH_ERROR',
      message: `场外信息抓取异常: ${err.message}`,
    });
  }
});

/**
 * 2) 查询已结构化入库的场外文本列表（支持来源筛选与时间/热度排序）
 * GET /api/intel?query=600519&source=all&sort=time&limit=40
 */
apiRouter.get('/intel', (req, res) => {
  try {
    const { query = '', source = 'all', sort = 'time', limit = 40 } = req.query;
    const data = queryIntelItems({ query, source, sort, limit });
    return res.json({
      ok: true,
      query,
      source,
      sort,
      ...data,
      scheduler: getSchedulerStatus(),
    });
  } catch (err) {
    return res.status(500).json({
      ok: false,
      error: 'INTEL_QUERY_ERROR',
      message: `读取场外信息库异常: ${err.message}`,
    });
  }
});

/**
 * 3) 定时自动抓取任务状态查询与控制（自由发挥 B）
 */
apiRouter.get('/intel/scheduler', (req, res) => {
  res.json({ ok: true, scheduler: getSchedulerStatus() });
});

apiRouter.post('/intel/scheduler/toggle', async (req, res) => {
  const enable = req.body?.enabled;
  if (enable === false) {
    stopIntelScheduler();
  } else {
    startIntelScheduler(5 * 60 * 1000);
    if (req.body?.runImmediate) {
      await runScheduledSync();
    }
  }
  res.json({ ok: true, scheduler: getSchedulerStatus() });
});

// 同时挂载 /api 与根路径，兼容本地 Express 独立进程与 Vercel Serverless Rewrite
app.use('/api', apiRouter);

// 生产环境下托管前端构建产物（兼容 Render / Docker / 云主机单实例部署）
const distPath = path.resolve(__dirname, '../../frontend/dist');
if (fs.existsSync(distPath)) {
  app.use(express.static(distPath));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api')) return next();
    res.sendFile(path.join(distPath, 'index.html'));
  });
}

module.exports = app;
