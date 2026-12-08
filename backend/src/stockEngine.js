/**
 * QuantPulse Stock Data & Quantitative Simulation Engine
 * 支持主流美股/A股/港股高精度预设标的 + 任意股票代码的确定性仿真生成
 */

const { fetchLiveStockQuote } = require('./liveMarketService');

const PRESET_STOCKS = {
  NVDA: {
    symbol: 'NVDA',
    name: 'NVIDIA Corporation',
    cnName: '英伟达',
    market: 'NASDAQ',
    currency: 'USD',
    currencySymbol: '$',
    sector: 'Semiconductors & AI',
    basePrice: 142.85,
    peRatio: 54.2,
    pbRatio: 46.8,
    marketCap: '3.50T',
    turnoverRate: 2.84,
    dividendYield: 0.03,
    volatility: 0.026,
    drift: 0.0035,
  },
  AAPL: {
    symbol: 'AAPL',
    name: 'Apple Inc.',
    cnName: '苹果公司',
    market: 'NASDAQ',
    currency: 'USD',
    currencySymbol: '$',
    sector: 'Consumer Electronics',
    basePrice: 234.60,
    peRatio: 35.8,
    pbRatio: 52.1,
    marketCap: '3.56T',
    turnoverRate: 1.12,
    dividendYield: 0.44,
    volatility: 0.015,
    drift: 0.0018,
  },
  TSLA: {
    symbol: 'TSLA',
    name: 'Tesla, Inc.',
    cnName: '特斯拉',
    market: 'NASDAQ',
    currency: 'USD',
    currencySymbol: '$',
    sector: 'Autonomous & EV',
    basePrice: 348.20,
    peRatio: 88.5,
    pbRatio: 15.4,
    marketCap: '1.11T',
    turnoverRate: 4.35,
    dividendYield: 0.00,
    volatility: 0.034,
    drift: 0.0028,
  },
  MSFT: {
    symbol: 'MSFT',
    name: 'Microsoft Corp.',
    cnName: '微软',
    market: 'NASDAQ',
    currency: 'USD',
    currencySymbol: '$',
    sector: 'Cloud & Enterprise AI',
    basePrice: 428.90,
    peRatio: 34.6,
    pbRatio: 11.9,
    marketCap: '3.19T',
    turnoverRate: 0.89,
    dividendYield: 0.72,
    volatility: 0.014,
    drift: 0.0015,
  },
  '600519': {
    symbol: '600519.SH',
    name: 'Kweichow Moutai',
    cnName: '贵州茅台',
    market: 'SSE · 沪市A股',
    currency: 'CNY',
    currencySymbol: '¥',
    sector: '高端消费 · 白酒',
    basePrice: 1568.00,
    peRatio: 23.4,
    pbRatio: 8.6,
    marketCap: '1.97万亿',
    turnoverRate: 0.42,
    dividendYield: 3.15,
    volatility: 0.016,
    drift: 0.0012,
  },
  '300750': {
    symbol: '300750.SZ',
    name: 'CATL Co., Ltd.',
    cnName: '宁德时代',
    market: 'SZSE · 创业板',
    currency: 'CNY',
    currencySymbol: '¥',
    sector: '新能源 · 动力电池',
    basePrice: 268.50,
    peRatio: 21.8,
    pbRatio: 5.4,
    marketCap: '1.18万亿',
    turnoverRate: 1.96,
    dividendYield: 1.88,
    volatility: 0.025,
    drift: 0.0022,
  },
  '000001': {
    symbol: '000001.SZ',
    name: 'Ping An Bank',
    cnName: '平安银行',
    market: 'SZSE · 深市A股',
    currency: 'CNY',
    currencySymbol: '¥',
    sector: '金融 · 股份制银行',
    basePrice: 11.86,
    peRatio: 5.2,
    pbRatio: 0.56,
    marketCap: '2301亿',
    turnoverRate: 1.34,
    dividendYield: 5.82,
    volatility: 0.013,
    drift: 0.0008,
  },
  '00700': {
    symbol: '00700.HK',
    name: 'Tencent Holdings',
    cnName: '腾讯控股',
    market: 'HKEX · 港股主板',
    currency: 'HKD',
    currencySymbol: 'HK$',
    sector: '互联网 · AI大模型',
    basePrice: 416.80,
    peRatio: 19.6,
    pbRatio: 4.1,
    marketCap: '3.86万亿',
    turnoverRate: 0.78,
    dividendYield: 0.95,
    volatility: 0.021,
    drift: 0.0019,
  },
};

/**
 * 字符串确定性哈希与伪随机数生成器 (Mulberry32)
 * 确保同一股票代码在同一时间窗口返回一致且真实的K线形态，同时带微幅实时盘口跳动
 */
function hashString(str) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function createPRNG(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function roundPrice(val) {
  return Number(val.toFixed(2));
}

/**
 * 规范化用户输入的股票代码
 */
function normalizeInputSymbol(rawInput) {
  const cleaned = String(rawInput || '')
    .trim()
    .toUpperCase()
    .replace(/\s+/g, '');

  if (!cleaned) return null;

  // 支持 SH600519 / 600519.SH / HK00700 / 00700.HK 等输入格式
  const stripped = cleaned
    .replace(/^(SH|SZ|HK|US)/, '')
    .replace(/\.(SH|SZ|HK|US|SS)$/, '');

  if (PRESET_STOCKS[cleaned]) return { key: cleaned, preset: PRESET_STOCKS[cleaned] };
  if (PRESET_STOCKS[stripped]) return { key: stripped, preset: PRESET_STOCKS[stripped] };

  // 校验合理股票代码格式（1~12位字母、数字、点号或短横线）
  if (!/^[A-Z0-9.-]{1,12}$/.test(cleaned)) {
    return null;
  }

  // 为任意未预设代码生成确定性标的画像
  const seed = hashString(cleaned);
  const rand = createPRNG(seed);
  const isAShare = /^\d{6}$/.test(stripped);
  const isHKShare = /^\d{4,5}$/.test(stripped);

  const market = isAShare
    ? stripped.startsWith('6')
      ? 'SSE · 沪市A股'
      : 'SZSE · 深市A股'
    : isHKShare
      ? 'HKEX · 港股主板'
      : 'NYSE / NASDAQ';

  const currency = isAShare ? 'CNY' : isHKShare ? 'HKD' : 'USD';
  const currencySymbol = isAShare ? '¥' : isHKShare ? 'HK$' : '$';
  const basePrice = roundPrice(18 + rand() * 260);

  return {
    key: cleaned,
    preset: {
      symbol: isAShare
        ? `${stripped}.${stripped.startsWith('6') ? 'SH' : 'SZ'}`
        : isHKShare
          ? `${stripped.padStart(5, '0')}.HK`
          : cleaned,
      name: `${cleaned} Quantitative Equity`,
      cnName: `${cleaned} 量化标的`,
      market,
      currency,
      currencySymbol,
      sector: isAShare ? 'A股综合板块' : isHKShare ? '港股科技消费' : 'Global Tech & Equity',
      basePrice,
      peRatio: roundPrice(12 + rand() * 45),
      pbRatio: roundPrice(1.4 + rand() * 12),
      marketCap: `${roundPrice(50 + rand() * 850)}B`,
      turnoverRate: roundPrice(0.6 + rand() * 3.5),
      dividendYield: roundPrice(rand() * 2.8),
      volatility: 0.018 + rand() * 0.018,
      drift: (rand() - 0.46) * 0.004,
    },
  };
}

/**
 * 生成最近 N 个交易日日期序列（跳过周末）
 */
function getTradingDates(days = 40) {
  const dates = [];
  const cursor = new Date();
  while (dates.length < days) {
    const day = cursor.getDay();
    if (day !== 0 && day !== 6) {
      const yyyy = cursor.getFullYear();
      const mm = String(cursor.getMonth() + 1).padStart(2, '0');
      const dd = String(cursor.getDate()).padStart(2, '0');
      dates.unshift(`${yyyy}-${mm}-${dd}`);
    }
    cursor.setDate(cursor.getDate() - 1);
  }
  return dates;
}

/**
 * 计算简单移动平均线 SMA
 */
function calcSMA(series, windowSize, index) {
  if (index < windowSize - 1) return null;
  let sum = 0;
  for (let i = index - windowSize + 1; i <= index; i++) {
    sum += series[i].close;
  }
  return roundPrice(sum / windowSize);
}

/**
 * 计算 RSI-14 指标
 */
function calcRSI(closes, period = 14) {
  if (closes.length <= period) return 50;
  let gains = 0;
  let losses = 0;
  for (let i = closes.length - period; i < closes.length; i++) {
    const diff = closes[i] - closes[i - 1];
    if (diff >= 0) gains += diff;
    else losses -= diff;
  }
  if (losses === 0) return 100;
  const rs = gains / period / (losses / period);
  return roundPrice(100 - 100 / (1 + rs));
}

/**
 * 核心查询函数：生成完整股票行情、30日K线、盘口五档与量化指标
 */
function getSimulatedStockQuote(rawInput) {
  const normalized = normalizeInputSymbol(rawInput);
  if (!normalized) {
    return {
      error: 'INVALID_SYMBOL',
      message: '请输入有效的股票代码（如 NVDA、AAPL、TSLA、600519、300750、00700）',
    };
  }

  const { key, preset } = normalized;
  const dates = getTradingDates(48); // 多取18天用于计算MA20等均线预热
  const baseSeed = hashString(`QUANTPULSE_${key}_2026`);
  const rand = createPRNG(baseSeed);

  // 叠加秒级微幅实时跳动，体现鲜活盘口体验
  const liveBucket = Math.floor(Date.now() / 3000);
  const liveRand = createPRNG(baseSeed ^ liveBucket);
  const microTick = (liveRand() - 0.49) * preset.basePrice * 0.0025;

  const rawKlines = [];
  let prevClose = preset.basePrice * (0.91 + rand() * 0.12);

  for (let i = 0; i < dates.length; i++) {
    const isLast = i === dates.length - 1;
    const shock = (rand() + rand() + rand() - 1.5) * 1.35; // 近似正态分布冲击
    const dailyReturn = preset.drift + shock * preset.volatility;
    const openGap = (rand() - 0.5) * preset.volatility * 0.6;

    const open = roundPrice(prevClose * (1 + openGap));
    let close = roundPrice(prevClose * (1 + dailyReturn));
    if (isLast) {
      close = roundPrice(Math.max(0.5, close + microTick));
    }

    const intraSpread = Math.max(open, close) * preset.volatility * (0.35 + rand() * 0.85);
    const high = roundPrice(Math.max(open, close) + intraSpread * (0.4 + rand() * 0.6));
    const low = roundPrice(Math.max(0.1, Math.min(open, close) - intraSpread * (0.4 + rand() * 0.6)));
    const volume = Math.round((18_000_000 + rand() * 55_000_000) * (1 + Math.abs(dailyReturn) * 14));

    rawKlines.push({
      date: dates[i],
      open,
      high,
      low,
      close,
      volume,
    });
    prevClose = close;
  }

  // 附加 MA5 / MA10 / MA20 均线并截取最近 30 个交易日返回前端
  const enriched = rawKlines.map((bar, idx) => ({
    ...bar,
    ma5: calcSMA(rawKlines, 5, idx),
    ma10: calcSMA(rawKlines, 10, idx),
    ma20: calcSMA(rawKlines, 20, idx),
  }));

  const klines = enriched.slice(-30);
  const latest = klines[klines.length - 1];
  const yesterday = klines[klines.length - 2];

  const change = roundPrice(latest.close - yesterday.close);
  const changePercent = roundPrice((change / yesterday.close) * 100);
  const high52w = roundPrice(Math.max(...enriched.map((d) => d.high)) * 1.06);
  const low52w = roundPrice(Math.min(...enriched.map((d) => d.low)) * 0.94);

  // 生成五档买卖盘口 Order Book
  const tickStep = latest.close >= 100 ? 0.05 : latest.close >= 20 ? 0.02 : 0.01;
  const asks = [];
  const bids = [];
  for (let level = 1; level <= 5; level++) {
    asks.push({
      level: `卖${level}`,
      price: roundPrice(latest.close + tickStep * level),
      size: Math.round(120 + liveRand() * 1800),
    });
    bids.push({
      level: `买${level}`,
      price: roundPrice(Math.max(0.01, latest.close - tickStep * level)),
      size: Math.round(120 + liveRand() * 1800),
    });
  }

  // 计算量化技术指标
  const closes = enriched.map((d) => d.close);
  const rsi14 = calcRSI(closes, 14);
  const ma5Now = latest.ma5 || latest.close;
  const ma20Now = latest.ma20 || latest.close;
  const macdDiff = roundPrice(ma5Now - ma20Now);
  const macdSignal = roundPrice(macdDiff * 0.82);
  const macdHist = roundPrice((macdDiff - macdSignal) * 2);

  let rating = 'NEUTRAL · 震荡观望';
  let sentimentScore = 56;
  if (latest.close > ma20Now && rsi14 < 72 && changePercent >= 0) {
    rating = 'BULLISH · 量化看多';
    sentimentScore = Math.min(92, Math.round(68 + changePercent * 3.2));
  } else if (latest.close < ma20Now && changePercent < -0.5) {
    rating = 'BEARISH · 防御警戒';
    sentimentScore = Math.max(18, Math.round(42 + changePercent * 3.5));
  }

  return {
    symbol: preset.symbol,
    queryKey: key,
    name: preset.name,
    cnName: preset.cnName,
    market: preset.market,
    sector: preset.sector,
    currency: preset.currency,
    currencySymbol: preset.currencySymbol,
    quote: {
      price: latest.close,
      change,
      changePercent,
      open: latest.open,
      high: latest.high,
      low: latest.low,
      prevClose: yesterday.close,
      volume: latest.volume,
      turnover: roundPrice((latest.volume * latest.close) / 1e8), // 亿为单位
      peRatio: preset.peRatio,
      pbRatio: preset.pbRatio,
      marketCap: preset.marketCap,
      turnoverRate: preset.turnoverRate,
      dividendYield: preset.dividendYield,
      high52w,
      low52w,
    },
    OrderBook: {
      asks: asks.reverse(), // 卖5 -> 卖1 由上至下排列
      bids,                 // 买1 -> 买5 由上至下排列
    },
    quantSignals: {
      rsi14,
      macd: {
        dif: macdDiff,
        dea: macdSignal,
        hist: macdHist,
      },
      trendMa20: latest.close >= ma20Now ? '站上20日均线' : '跌破20日均线',
      sentimentScore,
      rating,
    },
    klines,
    meta: {
      isLive: false,
      source: PRESET_STOCKS[key] ? 'QuantPulse Hybrid Engine (Preset Calibrated)' : 'QuantPulse Deterministic Sim Engine',
      timestamp: new Date().toISOString(),
    },
  };
}

/**
 * 优先获取全市场真实行情（支持任意A股/港股/美股代码或中文简称），断网时无缝回退仿真引擎
 */
async function getStockQuote(rawInput) {
  const cleaned = String(rawInput || '').trim();
  if (!cleaned || !/^[A-Za-z0-9.\u4e00-\u9fa5_-]{1,16}$/.test(cleaned)) {
    return {
      error: 'INVALID_SYMBOL',
      message: '请输入有效的股票代码或简称（如 000725、600519、NVDA、00700、京东方A）',
    };
  }

  try {
    const liveData = await fetchLiveStockQuote(cleaned);
    if (liveData) {
      // 若预设表里有更丰富的英文名与板块描述，保留补充
      const preset = PRESET_STOCKS[liveData.queryKey] || PRESET_STOCKS[cleaned.toUpperCase()];
      if (preset) {
        liveData.name = preset.name;
        liveData.sector = preset.sector;
      }
      return liveData;
    }
  } catch {
    // 网络受限时平滑降级到本地确定性引擎
  }

  return getSimulatedStockQuote(cleaned);
}

let trendingCache = { ts: 0, data: null };
const TRENDING_CACHE_TTL_MS = 5000;

/**
 * 获取热门自选股实时快照（并发拉取真实行情，带 5 秒缓存避免高频轮询拥塞）
 */
async function getTrendingStocks() {
  if (trendingCache.data && Date.now() - trendingCache.ts < TRENDING_CACHE_TTL_MS) {
    return trendingCache.data;
  }
  const keys = Object.keys(PRESET_STOCKS);
  const results = await Promise.all(keys.map((key) => getStockQuote(key)));
  const items = results.map((data, idx) => ({
    key: keys[idx],
    symbol: data.symbol,
    name: data.name,
    cnName: data.cnName,
    market: data.market,
    currencySymbol: data.currencySymbol,
    price: data.quote.price,
    change: data.quote.change,
    changePercent: data.quote.changePercent,
    sector: data.sector,
    sparkline: data.klines.slice(-12).map((k) => k.close),
  }));
  trendingCache = { ts: Date.now(), data: items };
  return items;
}

module.exports = {
  PRESET_STOCKS,
  getStockQuote,
  getTrendingStocks,
};
