const crypto = require('crypto');

/**
 * 常见金融资讯噪点正则模板（剥离来源套话、免责声明、编辑署名与推广尾巴）
 */
const NOISE_PATTERNS = [
  /（文章来源[:：][^）]+）/g,
  /\(文章来源[:：][^\)]+\)/g,
  /（来源[:：][^）]+）/g,
  /\(来源[:：][^\)]+\)/g,
  /【来源[:：][^】]+】/g,
  /免责声明[:：][\s\S]*$/g,
  /风险提示[:：]市场有风险[\s\S]*$/g,
  /股市有风险[，,]投资需谨慎[。！!]*$/g,
  /点击查看原文[\s\S]*$/g,
  /（?责任编辑[:：][^）\s\n]+）?/g,
];

const HTML_ENTITIES = {
  '&nbsp;': ' ',
  '&amp;': '&',
  '&lt;': '<',
  '&gt;': '>',
  '&quot;': '"',
  '&#39;': "'",
  '&ldquo;': '“',
  '&rdquo;': '”',
  '&lsquo;': '‘',
  '&rsquo;': '’',
  '&mdash;': '—',
  '&hellip;': '…',
};

/**
 * 规范化股票代码或检索关键词
 * 例: "SH600519" / "600519.SH" / "sz000001" -> "600519" / "000001"
 */
function normalizeStockCode(rawInput) {
  const cleaned = String(rawInput || '').trim();
  if (!cleaned) return '';
  const upper = cleaned.toUpperCase();
  const m = upper.match(/^(?:SH|SZ|BJ)?(\d{6})(?:\.(?:SH|SZ|BJ|SS))?$/);
  if (m) return m[1];
  return cleaned;
}

/**
 * 规范化各种异构时间字符串为 YYYY-MM-DD HH:mm
 */
function normalizeDateTime(rawTime) {
  if (rawTime instanceof Date) {
    return formatDateObj(rawTime);
  }
  const str = String(rawTime || '').trim();
  if (!str) {
    return formatDateObj(new Date());
  }

  // 若是带 Z 或时区的 ISO 时间字符串，按本地时区解析格式化
  if (/^\d{4}-\d{2}-\d{2}T/.test(str)) {
    const parsedIso = new Date(str);
    if (!Number.isNaN(parsedIso.getTime())) {
      return formatDateObj(parsedIso);
    }
  }

  // 匹配 "2026-11-27 17:35:56:428" 或 "2026-12-04 10:33:00" 或 "2026-11-19 00:00:00.000"
  const m = str.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[\sT]+(\d{1,2}):(\d{1,2}))?/);
  if (m) {
    const yyyy = m[1];
    const mm = m[2].padStart(2, '0');
    const dd = m[3].padStart(2, '0');
    const hh = (m[4] || '00').padStart(2, '0');
    const min = (m[5] || '00').padStart(2, '0');
    return `${yyyy}-${mm}-${dd} ${hh}:${min}`;
  }

  const parsed = new Date(str);
  if (!Number.isNaN(parsed.getTime())) {
    return formatDateObj(parsed);
  }
  return str.slice(0, 16);
}

function formatDateObj(d) {
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const min = String(d.getMinutes()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd} ${hh}:${min}`;
}

function decodeHtmlEntities(str) {
  let out = str;
  for (const [entity, ch] of Object.entries(HTML_ENTITIES)) {
    out = out.split(entity).join(ch);
  }
  out = out.replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)));
  out = out.replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
  return out;
}

/**
 * 核心文本清洗函数：剥离 HTML 标签、解码实体、剔除免责/来源废话、折叠多余空白
 */
function cleanTextWithStats(raw) {
  const original = String(raw || '');
  const tagMatches = original.match(/<[^>]+>/g);
  const tagsRemoved = tagMatches ? tagMatches.length : 0;

  // 将块级标签换为换行，再剥离所有剩余 HTML 标签
  let text = original
    .replace(/<\s*(br|\/p|\/div|\/li)\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '');

  text = decodeHtmlEntities(text);

  for (const pat of NOISE_PATTERNS) {
    text = text.replace(pat, '');
  }

  // 压缩全角空格 \u3000、制表符与连续空白
  text = text
    .replace(/[\t\u3000\u00a0]+/g, ' ')
    .replace(/ {2,}/g, ' ')
    .replace(/\r\n/g, '\n')
    .replace(/\n[ \t]+/g, '\n')
    .replace(/\n{2,}/g, '\n')
    .trim();

  return {
    cleanText: text,
    rawLength: original.length,
    cleanLength: text.length,
    removedChars: Math.max(0, original.length - text.length),
    tagsRemoved,
  };
}

function cleanText(raw) {
  return cleanTextWithStats(raw).cleanText;
}

/**
 * 幂等去重哈希：仅由「规范化代码 + 清洗后标题 + 发布日期(YYYY-MM-DD)」生成
 * 确保同一交易日同一标题的不同转载或重复点击抓取均被唯一索引拦截
 */
function makeContentHash(stockCode, cleanTitle, publishedAt) {
  const datePart = String(publishedAt || '').slice(0, 10);
  const key = `${String(stockCode).trim()}|${String(cleanTitle).trim()}|${datePart}`;
  return crypto.createHash('sha256').update(key, 'utf8').digest('hex');
}

/**
 * 计算相关性与时间新鲜度综合热度分 (0 ~ 100)
 */
function computeHotScore({ title, cleanContent, source, publishedAt, stockCode, stockName, keyword }) {
  let score = 35;
  const hayTitle = String(title || '').toLowerCase();
  const hayBody = String(cleanContent || '').toLowerCase();

  const terms = [stockCode, stockName, keyword]
    .filter(Boolean)
    .map((t) => String(t).trim().toLowerCase())
    .filter((t) => t.length >= 2);

  for (const term of terms) {
    if (hayTitle.includes(term)) score += 16;
    if (hayBody.includes(term)) score += 6;
  }

  // 时间新鲜度权重
  const pubMs = new Date(String(publishedAt).replace(' ', 'T')).getTime();
  if (!Number.isNaN(pubMs)) {
    const ageHours = Math.max(0, (Date.now() - pubMs) / 3600000);
    if (ageHours <= 24) score += 26;
    else if (ageHours <= 72) score += 18;
    else if (ageHours <= 168) score += 10;
    else score += 4;
  }

  // 来源权威度与信息密度加成
  if (source === 'cn_announcement') score += 10;
  else if (source === 'broker_report') score += 12;
  else if (source === 'eastmoney_news') score += 8;

  if (cleanContent && cleanContent.length > 90) score += 5;

  return Math.min(99, Math.max(10, Math.round(score)));
}

module.exports = {
  normalizeStockCode,
  normalizeDateTime,
  cleanText,
  cleanTextWithStats,
  makeContentHash,
  computeHotScore,
};
