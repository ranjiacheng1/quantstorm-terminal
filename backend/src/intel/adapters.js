const fs = require('fs');
const path = require('path');
const { normalizeStockCode } = require('./cleaner');

const DEFAULT_HEADERS = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
  Accept: 'application/json, text/plain, */*',
  'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
};

const PRESET_NAME_MAP = {
  '600519': '贵州茅台',
  '300750': '宁德时代',
  '000001': '平安银行',
  '601318': '中国平安',
  '002594': '比亚迪',
  '600036': '招商银行',
};

const SNAPSHOT_FILE = path.resolve(__dirname, '../../data/sample_raw_snapshot.json');

/**
 * 解析用户输入（支持 6位A股代码、SH600519、600519.SH 或中文简称/行业关键词）
 */
async function resolveTarget(rawQuery) {
  const normalized = normalizeStockCode(rawQuery);
  if (/^\d{6}$/.test(normalized)) {
    let stockName = PRESET_NAME_MAP[normalized] || '';
    if (!stockName) {
      const resolved = await suggestEastmoneyStock(normalized);
      if (resolved?.name) stockName = resolved.name;
    }
    return {
      stockCode: normalized,
      stockName,
      searchKeyword: stockName ? `${normalized} ${stockName}` : normalized,
      rawQuery: normalized,
      isSixDigitCode: true,
    };
  }

  const resolved = await suggestEastmoneyStock(normalized);
  if (resolved && /^\d{6}$/.test(resolved.code)) {
    return {
      stockCode: resolved.code,
      stockName: resolved.name || normalized,
      searchKeyword: normalized,
      rawQuery: normalized,
      isSixDigitCode: true,
    };
  }

  return {
    stockCode: normalized,
    stockName: '',
    searchKeyword: normalized,
    rawQuery: normalized,
    isSixDigitCode: false,
  };
}

function normalizeEquityName(str) {
  return String(str || '')
    .trim()
    .replace(/Ａ/g, 'A')
    .replace(/Ｂ/g, 'B')
    .replace(/\s+/g, '')
    .toUpperCase();
}

async function suggestEastmoneyStock(keyword) {
  try {
    const cleanInput = String(keyword || '').trim();
    const isCodeQuery = /^\d{6}$/.test(cleanInput);
    const url = `https://searchadapter.eastmoney.com/api/suggest/get?input=${encodeURIComponent(
      cleanInput
    )}&type=14&count=5`;
    const res = await fetch(url, {
      headers: { ...DEFAULT_HEADERS, Referer: 'https://www.eastmoney.com/' },
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return null;
    const json = await res.json();
    const list = json?.QuotationCodeTable?.Data || [];

    if (isCodeQuery) {
      // 仅精确匹配 6 位代码本身
      const exactCode = list.find((item) => item.Code === cleanInput);
      return exactCode ? { code: exactCode.Code, name: exactCode.Name } : null;
    }

    // 非代码输入：仅当与 A 股证券简称精确匹配时才转换为单只证券，宽泛行业关键词（如“人工智能”）保留为关键词检索
    const targetName = normalizeEquityName(cleanInput);
    const exactName = list.find(
      (item) =>
        /^\d{6}$/.test(item.Code) &&
        item.Classify === 'AStock' &&
        normalizeEquityName(item.Name) === targetName
    );
    return exactName ? { code: exactName.Code, name: exactName.Name } : null;
  } catch {
    return null;
  }
}

/**
 * 适配器 1：东方财富个股/关键词财经新闻接口 (eastmoney_news)
 * 严格原样保存接口返回的真实原始文本（含真实 <em> 标签、全角空白等）及原始 JSON 响应
 */
async function fetchEastmoneyNews(target, limit = 10) {
  const keyword = target.stockName || target.rawQuery;
  const paramObj = {
    uid: '',
    keyword,
    type: ['cmsArticleWebOld'],
    client: 'web',
    clientType: 'web',
    clientVersion: 'curr',
    param: {
      cmsArticleWebOld: {
        searchScope: 'default',
        sort: 'default',
        pageIndex: 1,
        pageSize: limit,
        preTag: '<em>',
        postTag: '</em>',
      },
    },
  };

  const url = `https://search-api-web.eastmoney.com/search/jsonp?cb=jQuery&param=${encodeURIComponent(
    JSON.stringify(paramObj)
  )}`;

  const res = await fetch(url, {
    headers: { ...DEFAULT_HEADERS, Referer: 'https://so.eastmoney.com/' },
    signal: AbortSignal.timeout(12000),
  });
  if (!res.ok) throw new Error(`eastmoney_news HTTP ${res.status}`);

  const text = await res.text();
  const match = text.match(/^jQuery\(([\s\S]*)\)\s*;?\s*$/);
  if (!match) throw new Error('eastmoney_news invalid JSONP format');

  const parsed = JSON.parse(match[1]);
  const list = parsed?.result?.cmsArticleWebOld || [];

  return list.map((item) => {
    const media = item.mediaName || '东方财富财经';
    return {
      stock_code: target.stockCode,
      source: 'eastmoney_news',
      source_label: `财经新闻 · ${media}`,
      content_kind: 'raw_text', // 真实非结构化原文
      raw_title: item.title || '',
      raw_content: item.content || item.title || '', // 100% 原样保存接口返回文本，绝不人工包装
      structured_summary: '',
      raw_payload: JSON.stringify(item), // 原样保存接口单条 JSON 响应
      url: item.url || 'https://finance.eastmoney.com/',
      published_at: item.date || '',
    };
  });
}

/**
 * 适配器 2：A股上市公司监管公告接口 (cn_announcement)
 * 接口返回结构化公告元数据：raw_content 原样保存原始标题字段，结构化摘要另存 structured_summary
 */
async function fetchStockAnnouncements(target, limit = 8) {
  if (!target.isSixDigitCode) {
    return [];
  }

  const url = `https://np-anotice-stock.eastmoney.com/api/security/ann?sr=-1&page_size=${limit}&page_index=1&ann_type=A&client_source=web&stock_list=${encodeURIComponent(
    target.stockCode
  )}&f_node=0&s_node=0`;

  const res = await fetch(url, {
    headers: { ...DEFAULT_HEADERS, Referer: 'https://data.eastmoney.com/' },
    signal: AbortSignal.timeout(12000),
  });
  if (!res.ok) throw new Error(`cn_announcement HTTP ${res.status}`);

  const json = await res.json();
  const list = json?.data?.list || [];

  return list.map((item) => {
    const stockInfo = (item.codes && item.codes[0]) || {};
    const code = stockInfo.stock_code || target.stockCode;
    const shortName = stockInfo.short_name || target.stockName || code;
    const cols = (item.columns || []).map((c) => c.column_name).filter(Boolean);
    const categoryText = cols.length ? cols.join(' / ') : '未分类';
    const rawTitle = item.title_ch || item.title || '';
    const artCode = item.art_code || '';
    const detailUrl = artCode
      ? `https://data.eastmoney.com/notices/detail/${code}/${artCode}.html`
      : 'https://data.eastmoney.com/notices/';

    const summary = `证券代码：${code}（${shortName}）｜公告分类：${categoryText}｜公告编号：${artCode || '无'}｜披露标题：${rawTitle}`;

    return {
      stock_code: code,
      source: 'cn_announcement',
      source_label: `公司公告 · ${cols[0] || '法定披露'}`,
      content_kind: 'metadata_summary', // 明确标记为接口元数据提炼，而非伪造 HTML 原文
      raw_title: rawTitle,
      raw_content: rawTitle, // 原样保存接口返回的真实标题文本
      structured_summary: summary,
      raw_payload: JSON.stringify(item), // 原样保存接口原始 JSON 响应
      url: detailUrl,
      published_at: item.display_time || item.notice_date || '',
    };
  });
}

/**
 * 适配器 3：A股券商机构研报摘要接口 (broker_report)
 * 评级缺失时严格标注“未提供”；raw_content 原样保存真实研报标题，元数据摘要另存 structured_summary
 */
async function fetchBrokerReports(target, limit = 6) {
  if (!target.isSixDigitCode) {
    return [];
  }

  const url = `https://reportapi.eastmoney.com/report/list?cb=&pageNo=1&pageSize=${limit}&code=${encodeURIComponent(
    target.stockCode
  )}&industryCode=*&industry=*&rating=*&ratingchange=*&beginTime=2024-01-01&endTime=2027-12-31&fields=&qType=0`;

  const res = await fetch(url, {
    headers: { ...DEFAULT_HEADERS, Referer: 'https://data.eastmoney.com/' },
    signal: AbortSignal.timeout(12000),
  });
  if (!res.ok) throw new Error(`broker_report HTTP ${res.status}`);

  const json = await res.json();
  const list = json?.data || [];

  return list.map((item) => {
    const org = item.orgSName || item.orgName || '未提供';
    const rating = item.emRatingName || item.sRatingName || '未提供';
    const researcher = item.researcher || '未提供';
    const industry = item.indvInduName || '未提供';
    const epsThis = item.predictThisYearEps ? Number(item.predictThisYearEps).toFixed(2) : '未提供';
    const peThis = item.predictThisYearPe ? Number(item.predictThisYearPe).toFixed(2) : '未提供';
    const epsNext = item.predictNextYearEps ? Number(item.predictNextYearEps).toFixed(2) : '未提供';
    const infoCode = item.infoCode || '';
    const reportUrl = infoCode
      ? `https://data.eastmoney.com/report/zw_stock.jshtml?infocode=${infoCode}`
      : 'https://data.eastmoney.com/report/';

    const rawTitle = item.title || '';
    const summary = `机构：${org}｜评级：${rating}｜研究员：${researcher}｜行业：${industry}｜预测本年EPS/PE：${epsThis} / ${peThis}｜预测次年EPS：${epsNext}`;

    return {
      stock_code: item.stockCode || target.stockCode,
      source: 'broker_report',
      source_label: `券商研报 · ${org}`,
      content_kind: 'metadata_summary',
      raw_title: rawTitle,
      raw_content: rawTitle, // 原样保存接口真实标题字段
      structured_summary: summary,
      raw_payload: JSON.stringify(item), // 原样保存接口原始 JSON 响应
      url: reportUrl,
      published_at: item.publishDate || '',
    };
  });
}

/**
 * 多源并发聚合拉取（精确记录已尝试源数量与失败详情，避免静默吞错）
 */
async function fetchMultiSourceIntel(rawQuery) {
  const target = await resolveTarget(rawQuery);
  const errors = [];

  const tasks = [
    { name: 'eastmoney_news', run: () => fetchEastmoneyNews(target, 10) },
  ];
  if (target.isSixDigitCode) {
    tasks.push(
      { name: 'cn_announcement', run: () => fetchStockAnnouncements(target, 8) },
      { name: 'broker_report', run: () => fetchBrokerReports(target, 6) }
    );
  }

  const settled = await Promise.allSettled(tasks.map((t) => t.run()));
  const combined = [];
  const sourceBreakdown = {
    eastmoney_news: 0,
    cn_announcement: 0,
    broker_report: 0,
  };

  settled.forEach((res, idx) => {
    const name = tasks[idx].name;
    if (res.status === 'fulfilled') {
      combined.push(...res.value);
      sourceBreakdown[name] = res.value.length;
    } else {
      errors.push(`${name}: ${res.reason?.message || 'unknown error'}`);
    }
  });

  if (combined.length > 0) {
    try {
      fs.mkdirSync(path.dirname(SNAPSHOT_FILE), { recursive: true });
      fs.writeFileSync(
        SNAPSHOT_FILE,
        JSON.stringify({ savedAt: new Date().toISOString(), target, items: combined.slice(0, 15) }, null, 2),
        'utf8'
      );
    } catch {
      // 忽略快照落盘异常
    }
  }

  return {
    target,
    rawItems: combined,
    sourceBreakdown,
    attemptedSources: tasks.length,
    failedSources: errors.length,
    errors,
  };
}

module.exports = {
  resolveTarget,
  fetchEastmoneyNews,
  fetchStockAnnouncements,
  fetchBrokerReports,
  fetchMultiSourceIntel,
};
