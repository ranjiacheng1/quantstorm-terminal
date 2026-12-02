const express = require('express');
const cors = require('cors');
const path = require('path');
const fs = require('fs');
const { getStockQuote, getTrendingStocks } = require('./stockEngine');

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
    service: 'QuantPulse Financial API',
    version: '1.0.0',
    timestamp: new Date().toISOString(),
    uptimeSeconds: Math.round(process.uptime()),
  });
});

/**
 * 获取热门股票跑马灯与快捷列表
 */
apiRouter.get('/stocks/trending', (req, res) => {
  const start = performance.now();
  const items = getTrendingStocks();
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
apiRouter.get('/stock/:symbol', (req, res) => {
  const start = performance.now();
  const rawSymbol = req.params.symbol;
  const result = getStockQuote(rawSymbol);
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
apiRouter.get('/stock', (req, res) => {
  const symbol = req.query.symbol || 'NVDA';
  const start = performance.now();
  const result = getStockQuote(symbol);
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
