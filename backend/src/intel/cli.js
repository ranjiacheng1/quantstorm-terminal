/**
 * CP1 & CP2 命令行强制断言验收脚本
 * 用法: node backend/src/intel/cli.js 600519
 * 强制验收标准（任一不满足均打印失败原因并以 exit code 1 退出）：
 *   1) CP1: 首次抓取 ok === true 且 fetched >= 10，数据库可读出 >= 10 条含原始与清洗双字段的真实记录
 *   2) CP2-A (确定性同批重复入库测试): 将刚入库的同一批数据再次写入 SQLite，强制断言 inserted === 0 且 skipped === batch.length
 *   3) CP2-B (连续在线抓取验证): 再次在线抓取 ok === true 且已有记录被正确去重拦截
 *   4) 关键词保真测试: 输入宽泛词“人工智能”不得被误转为单个 ETF 代码
 */
const { ingestStockIntel, queryIntelItems } = require('./service');
const { saveIntelItems } = require('./db');
const { resolveTarget } = require('./adapters');

function assertCheck(condition, message) {
  if (!condition) {
    console.error(`\n[ASSERTION FAILED] ${message}`);
    process.exit(1);
  }
  console.log(`[ASSERT PASS] ${message}`);
}

async function main() {
  const query = process.argv[2] || '600519';

  console.log('\n========== [CHECK 0] 关键词意图保真检查 ==========');
  const kwTarget = await resolveTarget('人工智能');
  assertCheck(
    kwTarget.isSixDigitCode === false && kwTarget.stockCode === '人工智能',
    `宽泛关键词 "人工智能" 保持为关键词检索（实际解析: stockCode=${kwTarget.stockCode}, isSixDigitCode=${kwTarget.isSixDigitCode}）`
  );
  const exactTarget = await resolveTarget('贵州茅台');
  assertCheck(
    exactTarget.isSixDigitCode === true && exactTarget.stockCode === '600519',
    `精确证券简称 "贵州茅台" 正确解析为 600519（实际解析: ${exactTarget.stockCode}）`
  );

  console.log(`\n========== [CP1] 第一次抓取真实场外信息: "${query}" ==========`);
  const first = await ingestStockIntel(query);
  console.log('[Run #1 Summary]', JSON.stringify(first, null, 2));

  assertCheck(first.ok === true, 'Run #1 返回 ok === true（数据源可用）');
  assertCheck(first.fetched >= 10, `Run #1 抓回真实记录 >= 10 条（实测 ${first.fetched} 条）`);

  const stored = queryIntelItems({ query: first.stock_code || query, source: 'all', sort: 'time', limit: 30 });
  assertCheck(stored.total >= 10, `数据库持久化记录数 >= 10 条（实测 ${stored.total} 条）`);

  const hasRawAndClean = stored.items.every(
    (item) =>
      typeof item.raw_content === 'string' &&
      item.raw_content.length > 0 &&
      typeof item.clean_content === 'string' &&
      item.clean_content.length > 0 &&
      typeof item.raw_payload === 'string' &&
      item.raw_payload.length > 0
  );
  assertCheck(hasRawAndClean, '所有入库记录均完整保存 raw_content、clean_content 与 raw_payload');

  console.log('\n========== [CP2-A] 同一批数据确定性重复入库测试（不受盘中新快讯干扰） ==========');
  const replayResult = saveIntelItems(stored.items);
  console.log('[Replay Same Batch Summary]', JSON.stringify(replayResult, null, 2));
  assertCheck(
    replayResult.inserted === 0 && replayResult.skipped === stored.items.length,
    `同批 ${stored.items.length} 条记录重复入库：inserted=${replayResult.inserted} (应为 0), skipped=${replayResult.skipped}`
  );

  await new Promise((r) => setTimeout(r, 1500));
  console.log(`\n========== [CP2-B] 连续第二次在线抓取验证: "${query}" ==========`);
  const second = await ingestStockIntel(query);
  console.log('[Run #2 Summary]', JSON.stringify(second, null, 2));

  assertCheck(second.ok === true, 'Run #2 在线抓取返回 ok === true');
  assertCheck(second.fetched >= 10, `Run #2 抓回真实记录 >= 10 条（实测 ${second.fetched} 条）`);
  assertCheck(
    second.skipped >= Math.max(1, second.fetched - 3),
    `Run #2 已有在线记录被幂等去重拦截（实测 skipped=${second.skipped} / fetched=${second.fetched}, inserted=${second.inserted}）`
  );

  console.log('\n[ALL CHECKS PASSED] 关键词保真、CP1 真实抓取、CP2-A 同批确定性去重与 CP2-B 连续在线验收全部通过！');
}

main().catch((err) => {
  console.error('[CLI Fatal Error]', err);
  process.exit(1);
});
