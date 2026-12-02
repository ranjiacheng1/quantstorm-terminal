import React, { useState, useEffect, useCallback } from 'react';
import CandlestickChart from './components/CandlestickChart.jsx';

const API_BASE = import.meta.env.VITE_API_BASE || '';

const QUICK_SYMBOLS = [
  { code: 'NVDA', label: 'NVDA · 英伟达' },
  { code: 'AAPL', label: 'AAPL · 苹果' },
  { code: 'TSLA', label: 'TSLA · 特斯拉' },
  { code: 'MSFT', label: 'MSFT · 微软' },
  { code: '600519', label: '600519 · 贵州茅台' },
  { code: '300750', label: '300750 · 宁德时代' },
  { code: '000001', label: '000001 · 平安银行' },
  { code: '00700', label: '00700 · 腾讯控股' },
];

export default function App() {
  const [inputCode, setInputCode] = useState('NVDA');
  const [activeSymbol, setActiveSymbol] = useState('NVDA');
  const [stockData, setStockData] = useState(null);
  const [trending, setTrending] = useState([]);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [cnColorMode, setCnColorMode] = useState(false); // false: 绿涨红跌(国际), true: 红涨绿跌(A股)
  const [autoPoll, setAutoPoll] = useState(true);
  const [showRawJson, setShowRawJson] = useState(false);
  const [telemetry, setTelemetry] = useState({
    endpoint: '/api/stock/NVDA',
    status: 200,
    backendMs: 0,
    rttMs: 0,
    updatedAt: '--:--:--',
  });

  const upColor = cnColorMode ? '#f43f5e' : '#10b981';
  const downColor = cnColorMode ? '#10b981' : '#f43f5e';

  const fetchTrending = useCallback(async () => {
    try {
      const res = await fetch(`${API_BASE}/api/stocks/trending`);
      const json = await res.json();
      if (json.ok) {
        setTrending(json.data);
      }
    } catch {
      // 忽略静默背景跑马灯刷新异常
    }
  }, []);

  const fetchStock = useCallback(async (symbolToQuery, silent = false) => {
    const clean = String(symbolToQuery || '').trim();
    if (!clean) {
      setErrorMsg('请输入股票代码，例如 NVDA、AAPL、600519、00700');
      return;
    }

    if (!silent) setLoading(true);
    setErrorMsg('');

    const endpoint = `/api/stock/${encodeURIComponent(clean)}`;
    const t0 = performance.now();

    try {
      const res = await fetch(`${API_BASE}${endpoint}`);
      const rttMs = Number((performance.now() - t0).toFixed(1));
      const json = await res.json();

      if (!res.ok || !json.ok) {
        setErrorMsg(json.message || '未查询到该股票代码，请检查格式');
        setTelemetry({
          endpoint,
          status: res.status,
          backendMs: json.latencyMs ?? 0,
          rttMs,
          updatedAt: new Date().toLocaleTimeString('zh-CN', { hour12: false }),
        });
        return;
      }

      setStockData(json.data);
      setActiveSymbol(clean.toUpperCase());
      setTelemetry({
        endpoint,
        status: res.status,
        backendMs: json.latencyMs ?? 0,
        rttMs,
        updatedAt: new Date().toLocaleTimeString('zh-CN', { hour12: false }),
      });
    } catch (err) {
      setErrorMsg(`前后端通信异常: ${err.message}`);
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchTrending();
    fetchStock('NVDA');
  }, [fetchTrending, fetchStock]);

  useEffect(() => {
    if (!autoPoll) return undefined;
    const timer = setInterval(() => {
      fetchStock(activeSymbol, true);
      fetchTrending();
    }, 3000);
    return () => clearInterval(timer);
  }, [autoPoll, activeSymbol, fetchStock, fetchTrending]);

  const handleSubmit = (e) => {
    e.preventDefault();
    fetchStock(inputCode);
  };

  const handleQuickSelect = (code) => {
    setInputCode(code);
    fetchStock(code);
  };

  const quote = stockData?.quote;
  const isPositive = (quote?.change ?? 0) >= 0;
  const accentPriceColor = isPositive ? upColor : downColor;

  const maxOrderSize = stockData
    ? Math.max(
        ...stockData.OrderBook.asks.map((a) => a.size),
        ...stockData.OrderBook.bids.map((b) => b.size),
        1
      )
    : 1;

  const range52Percent = quote
    ? Math.min(100, Math.max(0, ((quote.price - quote.low52w) / Math.max(0.01, quote.high52w - quote.low52w)) * 100))
    : 50;

  return (
    <div className="terminal-shell">
      {/* 顶部全球热门行情跑马灯 */}
      <div className="ticker-ribbon">
        <div className="ticker-badge">
          <span className="pulse-dot" />
          LIVE FEED
        </div>
        <div className="ticker-items">
          {trending.map((item) => {
            const up = item.change >= 0;
            return (
              <button
                key={item.key}
                type="button"
                className={`ticker-chip ${activeSymbol === item.key ? 'active' : ''}`}
                onClick={() => handleQuickSelect(item.key)}
              >
                <span className="chip-symbol">{item.symbol}</span>
                <span className="chip-price">
                  {item.currencySymbol}
                  {item.price.toFixed(2)}
                </span>
                <span
                  className="chip-chg"
                  style={{ color: up ? upColor : downColor }}
                >
                  {up ? '+' : ''}
                  {item.changePercent.toFixed(2)}%
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* 导航头与股票代码查询中心 */}
      <header className="topbar">
        <div className="brand-group">
          <div className="brand-logo">QP</div>
          <div>
            <h1 className="brand-title">QuantPulse Terminal</h1>
            <p className="brand-sub">暗黑量化金融行情工作站 · React + Express 前后端分离架构</p>
          </div>
        </div>

        <form className="search-bar" onSubmit={handleSubmit}>
          <span className="search-prefix">TICKER //</span>
          <input
            type="text"
            value={inputCode}
            onChange={(e) => setInputCode(e.target.value)}
            placeholder="输入股票代码 (如 NVDA, AAPL, 600519, 00700 或任意代码)..."
            aria-label="股票代码输入框"
          />
          <button type="submit" className="btn-query" disabled={loading}>
            {loading ? '查询中...' : '查询行情 ↵'}
          </button>
        </form>

        <div className="toolbar-controls">
          <button
            type="button"
            className={`btn-toggle ${autoPoll ? 'on' : ''}`}
            onClick={() => setAutoPoll((v) => !v)}
            title="每3秒向后端轮询最新盘口快照"
          >
            {autoPoll ? '● 实时轮询 3s' : '○ 暂停轮询'}
          </button>
          <button
            type="button"
            className="btn-toggle"
            onClick={() => setCnColorMode((v) => !v)}
          >
            {cnColorMode ? '配色: 红涨绿跌' : '配色: 绿涨红跌'}
          </button>
        </div>
      </header>

      {/* 热门股票一键胶囊 */}
      <div className="quick-pills">
        <span className="quick-label">快捷标的:</span>
        {QUICK_SYMBOLS.map((item) => (
          <button
            key={item.code}
            type="button"
            className={`pill-btn ${activeSymbol === item.code ? 'selected' : ''}`}
            onClick={() => handleQuickSelect(item.code)}
          >
            {item.label}
          </button>
        ))}
      </div>

      {errorMsg && (
        <div className="error-banner" role="alert">
          <span>⚠ {errorMsg}</span>
        </div>
      )}

      {/* 主体三栏金融网格 */}
      {stockData && quote && (
        <main className="dashboard-grid">
          {/* 左侧主区：核心报价头 + 30日交互式K线图 + 关键财务指标 */}
          <section className="main-panel glass-card">
            <div className="quote-hero">
              <div className="quote-identity">
                <div className="symbol-row">
                  <h2 className="hero-symbol">{stockData.symbol}</h2>
                  <span className="tag-market">{stockData.market}</span>
                  <span className="tag-sector">{stockData.sector}</span>
                </div>
                <p className="hero-name">
                  {stockData.cnName} · <span>{stockData.name}</span>
                </p>
              </div>

              <div className="quote-price-box">
                <div className="hero-price" style={{ color: accentPriceColor }}>
                  <span className="currency">{stockData.currencySymbol}</span>
                  {quote.price.toFixed(2)}
                </div>
                <div className="hero-delta" style={{ color: accentPriceColor }}>
                  <span>
                    {isPositive ? '▲ +' : '▼ '}
                    {quote.change.toFixed(2)}
                  </span>
                  <span className="delta-pill" style={{ background: `${accentPriceColor}22`, color: accentPriceColor }}>
                    {isPositive ? '+' : ''}
                    {quote.changePercent.toFixed(2)}%
                  </span>
                </div>
              </div>
            </div>

            {/* 核心日内与估值矩阵 */}
            <div className="metrics-strip">
              <div className="metric-cell">
                <span className="m-label">今开 OPEN</span>
                <span className="m-val">{stockData.currencySymbol}{quote.open.toFixed(2)}</span>
              </div>
              <div className="metric-cell">
                <span className="m-label">最高 HIGH</span>
                <span className="m-val" style={{ color: upColor }}>{stockData.currencySymbol}{quote.high.toFixed(2)}</span>
              </div>
              <div className="metric-cell">
                <span className="m-label">最低 LOW</span>
                <span className="m-val" style={{ color: downColor }}>{stockData.currencySymbol}{quote.low.toFixed(2)}</span>
              </div>
              <div className="metric-cell">
                <span className="m-label">昨收 PREV</span>
                <span className="m-val">{stockData.currencySymbol}{quote.prevClose.toFixed(2)}</span>
              </div>
              <div className="metric-cell">
                <span className="m-label">成交额 TURNOVER</span>
                <span className="m-val">{quote.turnover}亿</span>
              </div>
              <div className="metric-cell">
                <span className="m-label">市盈率 PE(TTM)</span>
                <span className="m-val">{quote.peRatio}</span>
              </div>
              <div className="metric-cell">
                <span className="m-label">市净率 PB</span>
                <span className="m-val">{quote.pbRatio}</span>
              </div>
              <div className="metric-cell">
                <span className="m-label">总市值 MKT CAP</span>
                <span className="m-val">{quote.marketCap}</span>
              </div>
            </div>

            {/* K线图表容器 */}
            <div className="chart-section">
              <div className="section-header">
                <h3>30D 日K线走势与均线系统 (OHLCV · MA5 / MA10 / MA20)</h3>
                <span className="hint-text">移动鼠标悬停查看单日十字准星明细</span>
              </div>
              <CandlestickChart
                klines={stockData.klines}
                currencySymbol={stockData.currencySymbol}
                upColor={upColor}
                downColor={downColor}
              />
            </div>

            {/* 52周价格区间条 */}
            <div className="range-bar-box">
              <div className="range-labels">
                <span>52周最低: {stockData.currencySymbol}{quote.low52w.toFixed(2)}</span>
                <span>换手率: {quote.turnoverRate}% · 股息率: {quote.dividendYield}%</span>
                <span>52周最高: {stockData.currencySymbol}{quote.high52w.toFixed(2)}</span>
              </div>
              <div className="range-track">
                <div className="range-fill" style={{ width: `${range52Percent}%` }} />
                <div className="range-thumb" style={{ left: `${range52Percent}%` }} />
              </div>
            </div>
          </section>

          {/* 右侧边栏：五档买卖盘口 + 量化技术指标 + 前后端通信遥测 */}
          <aside className="side-column">
            {/* 五档盘口深度 */}
            <div className="glass-card side-card">
              <div className="section-header">
                <h3>ORDER BOOK · 五档盘口</h3>
                <span className="mono-tag">{stockData.currency}</span>
              </div>

              <div className="orderbook-table">
                <div className="ob-head">
                  <span>档位</span>
                  <span>价格</span>
                  <span>挂单量(手)</span>
                </div>

                <div className="ob-asks">
                  {stockData.OrderBook.asks.map((row) => (
                    <div key={row.level} className="ob-row">
                      <div
                        className="ob-depth"
                        style={{
                          width: `${(row.size / maxOrderSize) * 100}%`,
                          background: `${downColor}1f`,
                        }}
                      />
                      <span className="ob-lvl">{row.level}</span>
                      <span className="ob-px" style={{ color: downColor }}>
                        {row.price.toFixed(2)}
                      </span>
                      <span className="ob-sz">{row.size}</span>
                    </div>
                  ))}
                </div>

                <div className="ob-mid" style={{ color: accentPriceColor }}>
                  <span>最新成交 {stockData.currencySymbol}{quote.price.toFixed(2)}</span>
                  <span className="mid-spread">点差 {(stockData.OrderBook.asks[4].price - stockData.OrderBook.bids[0].price).toFixed(2)}</span>
                </div>

                <div className="ob-bids">
                  {stockData.OrderBook.bids.map((row) => (
                    <div key={row.level} className="ob-row">
                      <div
                        className="ob-depth"
                        style={{
                          width: `${(row.size / maxOrderSize) * 100}%`,
                          background: `${upColor}1f`,
                        }}
                      />
                      <span className="ob-lvl">{row.level}</span>
                      <span className="ob-px" style={{ color: upColor }}>
                        {row.price.toFixed(2)}
                      </span>
                      <span className="ob-sz">{row.size}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* 量化因子信号面板 */}
            <div className="glass-card side-card">
              <div className="section-header">
                <h3>QUANT SIGNALS · 量化因子</h3>
                <span className="signal-badge">{stockData.quantSignals.rating}</span>
              </div>

              <div className="quant-grid">
                <div className="quant-item">
                  <span className="q-label">RSI (14) 强弱指标</span>
                  <div className="q-bar-wrap">
                    <div className="q-bar" style={{ width: `${stockData.quantSignals.rsi14}%` }} />
                  </div>
                  <span className="q-val">{stockData.quantSignals.rsi14}</span>
                </div>

                <div className="quant-metrics-row">
                  <div>
                    <span className="q-sub">MACD DIF</span>
                    <strong>{stockData.quantSignals.macd.dif}</strong>
                  </div>
                  <div>
                    <span className="q-sub">MACD DEA</span>
                    <strong>{stockData.quantSignals.macd.dea}</strong>
                  </div>
                  <div>
                    <span className="q-sub">MACD 柱</span>
                    <strong
                      style={{
                        color: stockData.quantSignals.macd.hist >= 0 ? upColor : downColor,
                      }}
                    >
                      {stockData.quantSignals.macd.hist}
                    </strong>
                  </div>
                </div>

                <div className="quant-footer">
                  <span>均线结构：{stockData.quantSignals.trendMa20}</span>
                  <span>多空情绪指数：{stockData.quantSignals.sentimentScore}/100</span>
                </div>
              </div>
            </div>

            {/* 前后端分离通信遥测监视器 */}
            <div className="glass-card side-card telemetry-card">
              <div className="section-header">
                <h3>API TELEMETRY · 链路监控</h3>
                <span className="status-ok">HTTP {telemetry.status} OK</span>
              </div>
              <div className="telemetry-rows">
                <div>
                  <span>请求端点</span>
                  <code>GET {telemetry.endpoint}</code>
                </div>
                <div>
                  <span>后端引擎耗时 / RTT</span>
                  <code>{telemetry.backendMs} ms / {telemetry.rttMs} ms</code>
                </div>
                <div>
                  <span>最后同步时间</span>
                  <code>{telemetry.updatedAt}</code>
                </div>
              </div>
              <button
                type="button"
                className="btn-json-preview"
                onClick={() => setShowRawJson((v) => !v)}
              >
                {showRawJson ? '收起后端返回 JSON 报文 ▲' : '查看后端返回 JSON 报文 ▼'}
              </button>
              {showRawJson && (
                <pre className="json-drawer">
                  {JSON.stringify(
                    {
                      symbol: stockData.symbol,
                      name: stockData.cnName,
                      quote: stockData.quote,
                      quantSignals: stockData.quantSignals,
                      klineCount: stockData.klines.length,
                      meta: stockData.meta,
                    },
                    null,
                    2
                  )}
                </pre>
              )}
            </div>
          </aside>
        </main>
      )}
    </div>
  );
}
