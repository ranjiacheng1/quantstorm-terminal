import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import PriceChart from './components/PriceChart.jsx';
import OffMarketIntelPanel from './components/OffMarketIntelPanel.jsx';

const API_BASE = import.meta.env.VITE_API_BASE || '';

/**
 * 飓风卡片网格内的微型 Sparkline 走势图
 */
function CardSparkline({ points = [], color = '#00d26a' }) {
  if (!points.length) return null;
  const w = 180;
  const h = 42;
  const max = Math.max(...points);
  const min = Math.min(...points);
  const span = Math.max(0.01, max - min);
  const step = points.length > 1 ? w / (points.length - 1) : w;
  const line = points
    .map((v, i) => `${i === 0 ? 'M' : 'L'}${(i * step).toFixed(1)},${(h - 4 - ((v - min) / span) * (h - 8)).toFixed(1)}`)
    .join(' ');
  const area = `${line} L${w},${h} L0,${h} Z`;
  const gradId = `sp-${color.replace('#', '')}`;

  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="card-spark-svg" preserveAspectRatio="none">
      <defs>
        <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity="0.24" />
          <stop offset="100%" stopColor={color} stopOpacity="0.0" />
        </linearGradient>
      </defs>
      <path d={area} fill={`url(#${gradId})`} />
      <path d={line} fill="none" stroke={color} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export default function App() {
  const [inputCode, setInputCode] = useState('');
  const [activeSymbol, setActiveSymbol] = useState('NVDA');
  const [stockData, setStockData] = useState(null);
  const [watchlist, setWatchlist] = useState([]);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const stockRequest = useRef(null);
  const currentSymbol = useRef('NVDA');

  // 视图与交互状态
  const [chartMode, setChartMode] = useState('line'); // 'line' | 'candle'
  const [rangeDays, setRangeDays] = useState(30); // 5 | 15 | 30
  const [hoverPoint, setHoverPoint] = useState(null);
  const [sideTab, setSideTab] = useState('quant'); // 'quant' | 'book'
  const [cnColorMode, setCnColorMode] = useState(true); // 默认红涨绿跌，契合黑红飓风视觉与A股习惯
  const [autoPoll, setAutoPoll] = useState(true);
  const [showApiModal, setShowApiModal] = useState(false);
  const [marketFilter, setMarketFilter] = useState('ALL'); // ALL | US | CN | HK

  const [telemetry, setTelemetry] = useState({
    endpoint: '/api/stock/NVDA',
    status: 200,
    backendMs: 0,
    rttMs: 0,
    updatedAt: '--:--:--',
  });

  // 飓风红 #FF2424 / 监视器荧光绿 #00D26A
  const upColor = cnColorMode ? '#ff2424' : '#00d26a';
  const downColor = cnColorMode ? '#00d26a' : '#ff2424';

  const fetchWatchlist = useCallback(async () => {
    try {
      const res = await fetch(`${API_BASE}/api/stocks/trending`);
      const json = await res.json();
      if (json.ok) setWatchlist(json.data);
    } catch {
      // 忽略静默刷新异常
    }
  }, []);

  const fetchStock = useCallback(async (symbolToQuery, silent = false) => {
    const clean = String(symbolToQuery || '').trim();
    if (!clean) return;
    // Skip overlapping polls and obsolete timer callbacks; manual searches take priority.
    if (silent && (stockRequest.current || clean.toUpperCase() !== currentSymbol.current)) return;
    stockRequest.current?.abort();
    const controller = new AbortController();
    stockRequest.current = controller;

    if (!silent) setLoading(true);
    if (!silent) setErrorMsg('');

    const endpoint = `/api/stock/${encodeURIComponent(clean)}`;
    const t0 = performance.now();

    try {
      const res = await fetch(`${API_BASE}${endpoint}`, { signal: controller.signal });
      const rttMs = Number((performance.now() - t0).toFixed(1));
      const json = await res.json();
      if (controller.signal.aborted || stockRequest.current !== controller) return;

      setTelemetry({
        endpoint,
        status: res.status,
        backendMs: json.latencyMs ?? 0,
        rttMs,
        updatedAt: new Date().toLocaleTimeString('zh-CN', { hour12: false }),
      });

      if (!res.ok || !json.ok) {
        setErrorMsg(json.message || '未识别该股票代码，请输入如 NVDA、AAPL、600519、00700');
        return;
      }

      setStockData(json.data);
      currentSymbol.current = clean.toUpperCase();
      setActiveSymbol(clean.toUpperCase());
      setHoverPoint(null);
    } catch (err) {
      if (!controller.signal.aborted && stockRequest.current === controller) {
        setErrorMsg(`前后端通信异常: ${err.message}`);
      }
    } finally {
      if (stockRequest.current === controller) {
        stockRequest.current = null;
        if (!silent) setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    fetchWatchlist();
    fetchStock('NVDA');
    return () => {
      stockRequest.current?.abort();
      stockRequest.current = null;
    };
  }, [fetchWatchlist, fetchStock]);

  useEffect(() => {
    if (!autoPoll) return undefined;
    const timer = setInterval(() => {
      fetchStock(activeSymbol, true);
      fetchWatchlist();
    }, 3000);
    return () => clearInterval(timer);
  }, [autoPoll, activeSymbol, fetchStock, fetchWatchlist]);

  const handleSearch = (e) => {
    e.preventDefault();
    if (!inputCode.trim()) return;
    fetchStock(inputCode.trim());
    setInputCode('');
  };

  const slicedKlines = useMemo(() => {
    if (!stockData?.klines) return [];
    return stockData.klines.slice(-rangeDays);
  }, [stockData, rangeDays]);

  const quote = stockData?.quote;

  const displayStats = useMemo(() => {
    if (!quote || !slicedKlines.length) return null;
    if (hoverPoint) {
      const base = slicedKlines[0].close;
      const diff = Number((hoverPoint.close - base).toFixed(2));
      const pct = Number(((diff / Math.max(0.01, base)) * 100).toFixed(2));
      return {
        price: hoverPoint.close,
        change: diff,
        changePercent: pct,
        label: `FRAME ${hoverPoint.date}`,
      };
    }
    return {
      price: quote.price,
      change: quote.change,
      changePercent: quote.changePercent,
      label: autoPoll ? 'REC ● 3S LIVE SYNC' : 'STANDBY · PAUSED',
    };
  }, [quote, slicedKlines, hoverPoint, autoPoll]);

  const isPositive = (displayStats?.change ?? 0) >= 0;
  const activeAccent = isPositive ? upColor : downColor;

  const filteredWatchlist = useMemo(() => {
    if (marketFilter === 'ALL') return watchlist;
    return watchlist.filter((item) => {
      if (marketFilter === 'US') return item.market.includes('NASDAQ') || item.market.includes('NYSE');
      if (marketFilter === 'CN') return item.market.includes('A股') || item.market.includes('创业板');
      if (marketFilter === 'HK') return item.market.includes('HKEX');
      return true;
    });
  }, [watchlist, marketFilter]);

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
    <div className="ms-shell">
      {/* ==================== 1. 影视飓风风格扁平顶栏 ==================== */}
      <header className="ms-nav">
        <div className="ms-nav-inner">
          <div className="ms-brand" onClick={() => fetchStock('NVDA')}>
            {/* 标志性飓风红闪电几何徽标 */}
            <span className="ms-bolt" aria-hidden="true">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
                <path d="M13 2L4 14h7l-2 8 11-13h-7l0-7z" />
              </svg>
            </span>
            <span className="ms-brand-text">QUANTSTORM</span>
            <span className="ms-brand-sub">无限进步 · 量化监视器</span>
          </div>

          <nav className="ms-links">
            <a href="#monitor" className="active">行情监视器</a>
            <a href="#intel">A股场外情报</a>
            <a href="#specs">器材级规格</a>
            <a href="#library">自选标的库</a>
          </nav>

          <div className="ms-nav-right">
            <button
              type="button"
              className="ms-chip-btn"
              onClick={() => setCnColorMode((v) => !v)}
            >
              {cnColorMode ? '配色: 红涨绿跌' : '配色: 绿涨红跌'}
            </button>
            <button
              type="button"
              className={`ms-chip-btn ${autoPoll ? 'rec-on' : ''}`}
              onClick={() => setAutoPoll((v) => !v)}
            >
              <span className="rec-dot" />
              {autoPoll ? 'REC 3S' : 'PAUSED'}
            </button>
            <button
              type="button"
              className="ms-chip-btn api-chip"
              onClick={() => setShowApiModal((v) => !v)}
            >
              HTTP {telemetry.status} · {telemetry.backendMs}ms
            </button>
          </div>
        </div>
      </header>

      {/* ==================== 2. 电影宽银幕 Hero Banner（融合 Banana 主视觉） ==================== */}
      <section className="ms-hero">
        <div className="ms-hero-bg" />
        <div className="ms-hero-vignette" />
        {/* 电影监视器四角取景框线 */}
        <span className="vf-corner vf-tl" />
        <span className="vf-corner vf-tr" />
        <span className="vf-corner vf-bl" />
        <span className="vf-corner vf-br" />

        <div className="ms-hero-inner">
          <div className="ms-hero-left">
            <div className="ms-spec-badges mono">
              <span className="badge-red">
                {stockData?.meta?.isLive ? '实时行情 · LIVE MARKET' : '模拟行情 · MOCK FALLBACK'}
              </span>
              <span>{stockData?.market || 'NASDAQ'}</span>
              <span>{stockData?.currency || 'USD'}</span>
              <span>OHLCV · 30D</span>
            </div>

            {stockData && displayStats && (
              <>
                <div className="ms-hero-title-wrap">
                  <h1 className="ms-hero-title">{stockData.cnName}</h1>
                  <span className="ms-hero-sym mono">{stockData.symbol}</span>
                </div>
                <p className="ms-hero-subtitle">
                  {stockData.name} · {stockData.sector}
                </p>

                <div className="ms-hero-price-row mono">
                  <span className="ms-hero-price">
                    {stockData.currencySymbol}
                    {displayStats.price.toLocaleString('en-US', {
                      minimumFractionDigits: 2,
                      maximumFractionDigits: 2,
                    })}
                  </span>
                  <span className="ms-hero-delta" style={{ color: activeAccent }}>
                    {isPositive ? '▲ +' : '▼ '}
                    {displayStats.change.toFixed(2)} ({isPositive ? '+' : ''}
                    {displayStats.changePercent.toFixed(2)}%)
                  </span>
                  <span className="ms-hero-time">{displayStats.label}</span>
                </div>
              </>
            )}

            {/* 硬核工业风股票代码查询输入条 */}
            <form className="ms-search-bar" onSubmit={handleSearch}>
              <span className="ms-search-tag mono">TICKER</span>
              <input
                type="text"
                value={inputCode}
                onChange={(e) => setInputCode(e.target.value)}
                placeholder="输入任意股票代码或中文简称（如 000725、京东方A、600519、NVDA、00700）..."
                aria-label="股票代码输入框"
              />
              <button type="submit" className="ms-btn-red" disabled={loading}>
                {loading ? '同步中...' : '立即检索 →'}
              </button>
            </form>
          </div>
        </div>
      </section>

      {/* 按需展开的 API 通信报文检查器 */}
      {showApiModal && stockData && (
        <div className="ms-container">
          <div className="ms-telemetry-drawer">
            <div className="td-header mono">
              <span>API TELEMETRY // GET {telemetry.endpoint} · HTTP {telemetry.status} · ENGINE {telemetry.backendMs}ms / RTT {telemetry.rttMs}ms</span>
              <button type="button" onClick={() => setShowApiModal(false)}>CLOSE ✕</button>
            </div>
            <pre className="td-body mono">
              {JSON.stringify(
                {
                  symbol: stockData.symbol,
                  name: stockData.cnName,
                  quote: stockData.quote,
                  quantSignals: stockData.quantSignals,
                  klinesReturned: stockData.klines.length,
                  meta: stockData.meta,
                },
                null,
                2
              )}
            </pre>
          </div>
        </div>
      )}

      {errorMsg && (
        <div className="ms-container">
          <div className="ms-error" role="alert">
            <span>SIGNAL LOST // {errorMsg}</span>
          </div>
        </div>
      )}

      {/* ==================== 3. 主体监视器工作台 ==================== */}
      {stockData && quote && (
        <main className="ms-container">
          <section id="monitor" className="ms-monitor-grid">
            {/* 左侧：广播级宽幅主图监视器 */}
            <div className="ms-panel monitor-main">
              <div className="panel-topbar">
                <div className="panel-title-group">
                  <span className="panel-bar-accent" />
                  <h2 className="panel-title">主波形监视器 · PRICE MONITOR</h2>
                  <span className="mono micro-tag">{rangeDays}D</span>
                  <span className="mono micro-tag">{chartMode === 'line' ? 'AREA' : 'OHLCV + MA'}</span>
                </div>

                <div className="monitor-controls">
                  <div className="seg-group mono">
                    {[
                      { d: 5, lbl: '5D' },
                      { d: 15, lbl: '15D' },
                      { d: 30, lbl: '30D' },
                    ].map((r) => (
                      <button
                        key={r.d}
                        type="button"
                        className={rangeDays === r.d ? 'active' : ''}
                        onClick={() => setRangeDays(r.d)}
                      >
                        {r.lbl}
                      </button>
                    ))}
                  </div>
                  <div className="seg-group">
                    <button
                      type="button"
                      className={chartMode === 'line' ? 'active' : ''}
                      onClick={() => setChartMode('line')}
                    >
                      曲线
                    </button>
                    <button
                      type="button"
                      className={chartMode === 'candle' ? 'active' : ''}
                      onClick={() => setChartMode('candle')}
                    >
                      K线均线
                    </button>
                  </div>
                </div>
              </div>

              <div className="monitor-canvas">
                <PriceChart
                  klines={slicedKlines}
                  mode={chartMode}
                  currencySymbol={stockData.currencySymbol}
                  accentColor={activeAccent}
                  upColor={upColor}
                  downColor={downColor}
                  onHoverPoint={setHoverPoint}
                />
              </div>
            </div>

            {/* 右侧：量化仪表 / 五档盘口监视器 */}
            <aside className="ms-panel monitor-side">
              <div className="side-tab-bar">
                <button
                  type="button"
                  className={sideTab === 'quant' ? 'active' : ''}
                  onClick={() => setSideTab('quant')}
                >
                  量化因子 · QUANT
                </button>
                <button
                  type="button"
                  className={sideTab === 'book' ? 'active' : ''}
                  onClick={() => setSideTab('book')}
                >
                  五档盘口 · BOOK
                </button>
              </div>

              {sideTab === 'quant' ? (
                <div className="ms-quant-body">
                  <div className="ms-score-box">
                    <div>
                      <div className="ms-label-sm">QUANT RATING // 综合信号</div>
                      <div className="ms-rating-val" style={{ color: activeAccent }}>
                        {stockData.quantSignals.rating}
                      </div>
                    </div>
                    <div className="ms-score-num mono">
                      {stockData.quantSignals.sentimentScore}
                      <span>/100</span>
                    </div>
                  </div>

                  <div className="ms-meter-block">
                    <div className="meter-head mono">
                      <span>RSI (14) 相对强弱</span>
                      <strong>{stockData.quantSignals.rsi14}</strong>
                    </div>
                    <div className="meter-track">
                      <div
                        className="meter-fill"
                        style={{ width: `${stockData.quantSignals.rsi14}%`, background: activeAccent }}
                      />
                    </div>
                  </div>

                  <div className="ms-macd-grid mono">
                    <div className="macd-cell">
                      <span>DIF</span>
                      <strong>{stockData.quantSignals.macd.dif}</strong>
                    </div>
                    <div className="macd-cell">
                      <span>DEA</span>
                      <strong>{stockData.quantSignals.macd.dea}</strong>
                    </div>
                    <div className="macd-cell">
                      <span>HIST</span>
                      <strong style={{ color: stockData.quantSignals.macd.hist >= 0 ? upColor : downColor }}>
                        {stockData.quantSignals.macd.hist >= 0 ? '+' : ''}
                        {stockData.quantSignals.macd.hist}
                      </strong>
                    </div>
                  </div>

                  <div className="ms-kv-list">
                    <div className="ms-kv">
                      <span>均线趋势结构</span>
                      <strong>{stockData.quantSignals.trendMa20}</strong>
                    </div>
                    <div className="ms-kv">
                      <span>数据引擎模式</span>
                      <strong className="mono">HYBRID-CALIBRATED</strong>
                    </div>
                    <div className="ms-kv">
                      <span>通信链路延迟</span>
                      <strong className="mono">{telemetry.backendMs} ms / 200 OK</strong>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="ms-book-body mono">
                  <div className="ms-book-head">
                    <span>LVL</span>
                    <span>PRICE ({stockData.currency})</span>
                    <span>SIZE</span>
                  </div>
                  <div className="ms-book-list">
                    {stockData.OrderBook.asks.map((row) => (
                      <div key={row.level} className="ms-book-row">
                        <div
                          className="ms-book-depth"
                          style={{ width: `${(row.size / maxOrderSize) * 100}%`, background: `${downColor}20` }}
                        />
                        <span className="bk-lvl">{row.level}</span>
                        <span className="bk-px" style={{ color: downColor }}>{row.price.toFixed(2)}</span>
                        <span className="bk-sz">{row.size}</span>
                      </div>
                    ))}
                  </div>

                  <div className="ms-book-mid">
                    <span>LAST {stockData.currencySymbol}{quote.price.toFixed(2)}</span>
                    <span className="bk-spread">
                      SPREAD {(stockData.OrderBook.asks[4].price - stockData.OrderBook.bids[0].price).toFixed(2)}
                    </span>
                  </div>

                  <div className="ms-book-list">
                    {stockData.OrderBook.bids.map((row) => (
                      <div key={row.level} className="ms-book-row">
                        <div
                          className="ms-book-depth"
                          style={{ width: `${(row.size / maxOrderSize) * 100}%`, background: `${upColor}20` }}
                        />
                        <span className="bk-lvl">{row.level}</span>
                        <span className="bk-px" style={{ color: upColor }}>{row.price.toFixed(2)}</span>
                        <span className="bk-sz">{row.size}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </aside>
          </section>

          {/* ==================== 3.5 Phase 2：A股真实场外信息源聚合、清洗与原始对比面板 ==================== */}
          <OffMarketIntelPanel activeStockSymbol={stockData.symbol} />

          {/* ==================== 4. 器材规格表风格核心财务参数 ==================== */}
          <section id="specs" className="ms-panel ms-specs-panel">
            <div className="panel-topbar">
              <div className="panel-title-group">
                <span className="panel-bar-accent" />
                <h2 className="panel-title">核心财务规格 · TECHNICAL SPECS</h2>
              </div>
              <div className="mono spec-52w-inline">
                <span>52W LOW {stockData.currencySymbol}{quote.low52w.toFixed(2)}</span>
                <div className="inline-track">
                  <div className="inline-fill" style={{ width: `${range52Percent}%` }} />
                </div>
                <span>52W HIGH {stockData.currencySymbol}{quote.high52w.toFixed(2)}</span>
              </div>
            </div>

            <div className="ms-spec-grid mono">
              <div className="spec-cell">
                <span>OPEN / 今开</span>
                <strong>{stockData.currencySymbol}{quote.open.toFixed(2)}</strong>
              </div>
              <div className="spec-cell">
                <span>HIGH / 最高</span>
                <strong style={{ color: upColor }}>{stockData.currencySymbol}{quote.high.toFixed(2)}</strong>
              </div>
              <div className="spec-cell">
                <span>LOW / 最低</span>
                <strong style={{ color: downColor }}>{stockData.currencySymbol}{quote.low.toFixed(2)}</strong>
              </div>
              <div className="spec-cell">
                <span>PREV / 昨收</span>
                <strong>{stockData.currencySymbol}{quote.prevClose.toFixed(2)}</strong>
              </div>
              <div className="spec-cell">
                <span>TURNOVER / 成交额</span>
                <strong>{quote.turnover} 亿</strong>
              </div>
              <div className="spec-cell">
                <span>PE (TTM) / 市盈率</span>
                <strong>{quote.peRatio}x</strong>
              </div>
              <div className="spec-cell">
                <span>PB / 市净率</span>
                <strong>{quote.pbRatio}x</strong>
              </div>
              <div className="spec-cell">
                <span>MKT CAP / 总市值</span>
                <strong>{quote.marketCap}</strong>
              </div>
              <div className="spec-cell">
                <span>TURNOVER RATE / 换手</span>
                <strong>{quote.turnoverRate}%</strong>
              </div>
              <div className="spec-cell">
                <span>DIVIDEND / 股息率</span>
                <strong>{quote.dividendYield}%</strong>
              </div>
            </div>
          </section>

          {/* ==================== 5. 影视飓风素材库风格 · 4列自选标的卡片网格 ==================== */}
          <section id="library" className="ms-library-section">
            <div className="lib-header">
              <div className="panel-title-group">
                <span className="panel-bar-accent" />
                <h2 className="panel-title">全球标的素材库 · MARKET LIBRARY</h2>
                <span className="mono micro-tag">{filteredWatchlist.length} ASSETS</span>
              </div>

              <div className="seg-group mono">
                {[
                  { id: 'ALL', lbl: '全部' },
                  { id: 'US', lbl: '美股 US' },
                  { id: 'CN', lbl: 'A股 CN' },
                  { id: 'HK', lbl: '港股 HK' },
                ].map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    className={marketFilter === f.id ? 'active' : ''}
                    onClick={() => setMarketFilter(f.id)}
                  >
                    {f.lbl}
                  </button>
                ))}
              </div>
            </div>

            <div className="ms-card-grid">
              {filteredWatchlist.map((item) => {
                const up = item.change >= 0;
                const col = up ? upColor : downColor;
                const isActive = activeSymbol === item.key || stockData.symbol === item.symbol;
                return (
                  <button
                    key={item.key}
                    type="button"
                    className={`ms-asset-card ${isActive ? 'active' : ''}`}
                    onClick={() => {
                      fetchStock(item.key);
                      window.scrollTo({ top: 0, behavior: 'smooth' });
                    }}
                  >
                    <div className="asset-top">
                      <div>
                        <div className="asset-sym mono">{item.symbol}</div>
                        <div className="asset-cn">{item.cnName}</div>
                      </div>
                      <span className="asset-market mono">
                        {item.market.split(' ')[0]}
                      </span>
                    </div>

                    <div className="asset-spark">
                      <CardSparkline points={item.sparkline} color={col} />
                    </div>

                    <div className="asset-bottom mono">
                      <span className="asset-price">
                        {item.currencySymbol}
                        {item.price.toFixed(2)}
                      </span>
                      <span className="asset-chg" style={{ color: col }}>
                        {up ? '+' : ''}
                        {item.changePercent.toFixed(2)}%
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </section>
        </main>
      )}

      {/* 极简底部工业页脚 */}
      <footer className="ms-footer mono">
        <div className="ms-container ms-footer-inner">
          <span>QUANTSTORM // INFINITE PROGRESS · 影视飓风美学风格量化工作站</span>
          <span>REACT 18 + EXPRESS · RESTFUL API ZERO-ERROR LINK</span>
        </div>
      </footer>
    </div>
  );
}
