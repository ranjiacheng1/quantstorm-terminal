const { fetchMultiSourceIntel } = require('./adapters');
const {
  normalizeDateTime,
  cleanTextWithStats,
  makeContentHash,
  computeHotScore,
} = require('./cleaner');
const { saveIntelItems, queryIntelItems } = require('./db');

/**
 * 执行完整「多源抓取 -> 清洗去噪 -> SHA-256 幂等去重 -> SQLite 结构化入库」流水线
 * 严格区分：全源失败 (ok: false, ALL_SOURCES_FAILED) / 部分源失败 (ok: true, partial: true, warnings) / 全部成功
 */
async function ingestStockIntel(rawQuery) {
  const query = String(rawQuery || '').trim();
  if (!query) {
    return {
      ok: false,
      error: 'EMPTY_QUERY',
      message: '请输入 A 股股票代码（如 600519、300750、000001）或检索关键词（如 贵州茅台、人工智能）',
    };
  }

  const t0 = performance.now();
  const { target, rawItems, sourceBreakdown, attemptedSources, failedSources, errors } =
    await fetchMultiSourceIntel(query);
  const nowStr = normalizeDateTime(new Date());
  const elapsedMs = Number((performance.now() - t0).toFixed(1));

  // 修复问题 2：全部已请求的数据源均失败时，严禁返回 ok: true，必须明确报错
  if (attemptedSources > 0 && failedSources >= attemptedSources) {
    return {
      ok: false,
      error: 'ALL_SOURCES_FAILED',
      message: `全部 ${attemptedSources} 个场外数据源抓取失败，请检查网络连接或稍后重试`,
      query,
      stock_code: target.stockCode,
      stock_name: target.stockName,
      fetched: 0,
      inserted: 0,
      skipped: 0,
      source_breakdown: sourceBreakdown,
      latencyMs: elapsedMs,
      synced_at: nowStr,
      warnings: errors,
    };
  }

  const seenBatch = new Set();
  const batchDuplicateSkipped = { count: 0 };
  const preparedRecords = [];

  for (const raw of rawItems) {
    const titleStats = cleanTextWithStats(raw.raw_title);
    const bodyStats = cleanTextWithStats(raw.raw_content);
    const pubAt = normalizeDateTime(raw.published_at);
    const stockCode = raw.stock_code || target.stockCode;
    const hash = makeContentHash(stockCode, titleStats.cleanText, pubAt);

    if (seenBatch.has(hash)) {
      batchDuplicateSkipped.count += 1;
      continue;
    }
    seenBatch.add(hash);

    // 真实统计从接口原文中剥离的标签与空白/噪点字数（绝不包含人工拼接）
    const totalTagsRemoved =
      raw.content_kind === 'raw_text'
        ? titleStats.tagsRemoved + bodyStats.tagsRemoved
        : titleStats.tagsRemoved;
    const totalRemovedChars =
      raw.content_kind === 'raw_text'
        ? titleStats.removedChars + bodyStats.removedChars
        : titleStats.removedChars;

    const hotScore = computeHotScore({
      title: titleStats.cleanText,
      cleanContent: raw.structured_summary || bodyStats.cleanText,
      source: raw.source,
      publishedAt: pubAt,
      stockCode,
      stockName: target.stockName,
      keyword: query,
    });

    preparedRecords.push({
      stock_code: stockCode,
      query_keyword: target.stockName ? `${query}|${target.stockName}` : query,
      source: raw.source,
      source_label: raw.source_label,
      content_kind: raw.content_kind || 'raw_text',
      raw_title: raw.raw_title,
      title: titleStats.cleanText,
      raw_content: raw.raw_content,
      clean_content: bodyStats.cleanText,
      structured_summary: raw.structured_summary || '',
      raw_payload: raw.raw_payload || '',
      removed_chars: totalRemovedChars,
      tags_removed: totalTagsRemoved,
      hot_score: hotScore,
      url: raw.url,
      content_hash: hash,
      published_at: pubAt,
      fetched_at: nowStr,
    });
  }

  const dbResult = saveIntelItems(preparedRecords);

  return {
    ok: true,
    partial: failedSources > 0,
    query,
    stock_code: target.stockCode,
    stock_name: target.stockName,
    fetched: rawItems.length,
    inserted: dbResult.inserted,
    skipped: dbResult.skipped + batchDuplicateSkipped.count,
    source_breakdown: sourceBreakdown,
    attempted_sources: attemptedSources,
    failed_sources: failedSources,
    storage_engine: dbResult.engine,
    latencyMs: elapsedMs,
    synced_at: nowStr,
    warnings: errors,
  };
}

// ==================== 自由发挥 B：定时自动抓取调度器 ====================
const schedulerState = {
  enabled: false,
  intervalMinutes: 5,
  watchPool: ['600519', '300750', '000001'],
  lastRunAt: null,
  lastSummary: null,
  runCount: 0,
  timer: null,
};

async function runScheduledSync() {
  const results = [];
  let totalFetched = 0;
  let totalInserted = 0;
  let totalSkipped = 0;

  for (const code of schedulerState.watchPool) {
    try {
      const r = await ingestStockIntel(code);
      if (r.ok) {
        totalFetched += r.fetched;
        totalInserted += r.inserted;
        totalSkipped += r.skipped;
        results.push({ code, fetched: r.fetched, inserted: r.inserted, skipped: r.skipped, warnings: r.warnings });
      } else {
        results.push({ code, error: r.message, warnings: r.warnings });
      }
    } catch (err) {
      results.push({ code, error: err.message });
    }
  }

  schedulerState.lastRunAt = normalizeDateTime(new Date());
  schedulerState.runCount += 1;
  schedulerState.lastSummary = {
    fetched: totalFetched,
    inserted: totalInserted,
    skipped: totalSkipped,
    details: results,
  };

  console.log(
    `[IntelScheduler] #${schedulerState.runCount} Auto-sync @ ${schedulerState.lastRunAt} -> fetched=${totalFetched}, inserted=${totalInserted}, skipped=${totalSkipped}`
  );
  return schedulerState.lastSummary;
}

function startIntelScheduler(intervalMs = 5 * 60 * 1000) {
  if (schedulerState.timer) clearInterval(schedulerState.timer);
  schedulerState.enabled = true;
  schedulerState.intervalMinutes = Math.round(intervalMs / 60000);
  schedulerState.timer = setInterval(() => {
    runScheduledSync().catch((err) => console.error('[IntelScheduler] Error:', err.message));
  }, intervalMs);
  if (schedulerState.timer.unref) schedulerState.timer.unref();
}

function stopIntelScheduler() {
  if (schedulerState.timer) {
    clearInterval(schedulerState.timer);
    schedulerState.timer = null;
  }
  schedulerState.enabled = false;
}

function getSchedulerStatus() {
  return {
    enabled: schedulerState.enabled,
    intervalMinutes: schedulerState.intervalMinutes,
    watchPool: schedulerState.watchPool,
    lastRunAt: schedulerState.lastRunAt,
    runCount: schedulerState.runCount,
    lastSummary: schedulerState.lastSummary,
  };
}

module.exports = {
  ingestStockIntel,
  queryIntelItems,
  startIntelScheduler,
  stopIntelScheduler,
  runScheduledSync,
  getSchedulerStatus,
};
