import React, { useState, useEffect, useCallback, useRef } from 'react';

const API_BASE = import.meta.env.VITE_API_BASE || '';

const QUICK_ASHARE_TARGETS = [
  { code: '600519', label: '600519 · 贵州茅台' },
  { code: '300750', label: '300750 · 宁德时代' },
  { code: '000001', label: '000001 · 平安银行' },
  { code: '002594', label: '002594 · 比亚迪' },
];

const SOURCE_TABS = [
  { id: 'all', label: '全部多源聚合' },
  { id: 'eastmoney_news', label: '财经新闻' },
  { id: 'cn_announcement', label: '上市公司公告' },
  { id: 'broker_report', label: '券商研报摘要' },
];

export default function OffMarketIntelPanel({ activeStockSymbol = '' }) {
  const [queryInput, setQueryInput] = useState('600519');
  const [currentQuery, setCurrentQuery] = useState('600519');
  const [sourceFilter, setSourceFilter] = useState('all');
  const [sortMode, setSortMode] = useState('time'); // 'time' | 'hot'
  const [viewMode, setViewMode] = useState('diff'); // 'clean' | 'diff' | 'raw'

  const [items, setItems] = useState([]);
  const [total, setTotal] = useState(0);
  const [dbTotal, setDbTotal] = useState(0);
  const [fetching, setFetching] = useState(false);
  const [loadingList, setLoadingList] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [syncStats, setSyncStats] = useState(null);
  const [scheduler, setScheduler] = useState(null);

  // 统一查询流程保护：单会话令牌 + 双 AbortController，股票/筛选/排序变化时让整个旧查询流程彻底失效
  const flowRef = useRef({ id: 0, listController: null, fetchController: null });
  const autoFetchTargetRef = useRef('600519'); // 仅在初始加载或主看板切换 A 股代码时允许空库自动抓取一次

  const invalidateFlow = useCallback(() => {
    flowRef.current.listController?.abort();
    flowRef.current.fetchController?.abort();
    flowRef.current.listController = null;
    flowRef.current.fetchController = null;
    flowRef.current.id += 1;
    setFetching(false);
    setLoadingList(false);
    return flowRef.current.id;
  }, []);

  useEffect(() => {
    return () => {
      invalidateFlow();
    };
  }, [invalidateFlow]);

  // 读取已入库的结构化场外信息：取消/过期/失败严格返回 null，仅成功且仍属当前流程时返回非负条数
  const loadStoredIntel = useCallback(async (targetQ, src, srt, flowId) => {
    flowRef.current.listController?.abort();
    const controller = new AbortController();
    flowRef.current.listController = controller;

    setLoadingList(true);
    try {
      const params = new URLSearchParams({
        query: targetQ,
        source: src,
        sort: srt,
        limit: '30',
      });
      const res = await fetch(`${API_BASE}/api/intel?${params.toString()}`, {
        signal: controller.signal,
      });
      const json = await res.json();
      if (controller.signal.aborted || flowRef.current.id !== flowId) return null;

      if (json.ok) {
        setItems(json.items || []);
        setTotal(json.total || 0);
        setDbTotal(json.dbTotalRecords || 0);
        if (json.scheduler) setScheduler(json.scheduler);
        return json.total || 0;
      }
      return null;
    } catch (err) {
      if (!controller.signal.aborted && flowRef.current.id === flowId) {
        setErrorMsg(`读取场外信息库失败: ${err.message}`);
      }
      return null;
    } finally {
      if (flowRef.current.id === flowId) {
        setLoadingList(false);
      }
    }
  }, []);

  // 触发后端实时多源抓取 + 清洗去噪 + SQLite 幂等入库（受同一 flowId 约束）
  const triggerLiveFetch = useCallback(
    async (targetQuery, inheritedFlowId = null) => {
      const q = String(targetQuery || '').trim();
      if (!q) return;

      const flowId = inheritedFlowId ?? invalidateFlow();
      if (flowRef.current.id !== flowId) return;

      flowRef.current.fetchController?.abort();
      const controller = new AbortController();
      flowRef.current.fetchController = controller;

      setFetching(true);
      setErrorMsg('');
      try {
        const res = await fetch(`${API_BASE}/api/intel/fetch`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ query: q }),
          signal: controller.signal,
        });
        const json = await res.json();
        if (controller.signal.aborted || flowRef.current.id !== flowId) return;

        if (!res.ok || !json.ok) {
          setSyncStats(null);
          const detail = Array.isArray(json.warnings) && json.warnings.length ? ` (${json.warnings.join('; ')})` : '';
          setErrorMsg(`${json.message || '抓取失败，请稍后重试'}${detail}`);
          return;
        }

        setSyncStats(json);
        const resolvedKey = json.stock_code || q;
        autoFetchTargetRef.current = null;
        if (resolvedKey !== currentQuery) {
          setCurrentQuery(resolvedKey);
        } else {
          await loadStoredIntel(resolvedKey, sourceFilter, sortMode, flowId);
        }
      } catch (err) {
        if (!controller.signal.aborted && flowRef.current.id === flowId) {
          setErrorMsg(`实时抓取通信异常: ${err.message}`);
        }
      } finally {
        if (flowRef.current.id === flowId) {
          setFetching(false);
        }
      }
    },
    [invalidateFlow, loadStoredIntel, currentQuery, sourceFilter, sortMode]
  );

  // 主工作站切换到 A 股 6 位代码时，仅更新目标查询并标记空库自动抓取，由下方单一 effect 统一调度
  useEffect(() => {
    const clean = String(activeStockSymbol || '')
      .toUpperCase()
      .replace(/^(SH|SZ|BJ)/, '')
      .replace(/\.(SH|SZ|BJ|SS)$/, '');
    if (/^\d{6}$/.test(clean) && clean !== currentQuery) {
      autoFetchTargetRef.current = clean;
      setQueryInput(clean);
      setCurrentQuery(clean);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeStockSymbol]);

  // 统一查询流程 Effect：任何股票/来源/排序变化都会先使旧流程失效，再发起新查询；仅当成功返回 0 条且仍属当前流程时才自动抓取
  useEffect(() => {
    const flowId = invalidateFlow();
    setFetching(false);

    (async () => {
      const count = await loadStoredIntel(currentQuery, sourceFilter, sortMode, flowId);
      if (flowRef.current.id !== flowId) return;
      if (count === 0 && sourceFilter === 'all' && autoFetchTargetRef.current === currentQuery) {
        autoFetchTargetRef.current = null;
        await triggerLiveFetch(currentQuery, flowId);
      }
    })();

    return () => {
      invalidateFlow();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentQuery, sourceFilter, sortMode]);

  const handleSubmit = (e) => {
    e.preventDefault();
    if (!queryInput.trim()) return;
    autoFetchTargetRef.current = null;
    triggerLiveFetch(queryInput.trim());
  };

  const handleToggleScheduler = async () => {
    try {
      const nextEnable = !scheduler?.enabled;
      const res = await fetch(`${API_BASE}/api/intel/scheduler/toggle`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled: nextEnable, runImmediate: false }),
      });
      const json = await res.json();
      if (json.ok) {
        setScheduler(json.scheduler);
      }
    } catch {
      // ignore
    }
  };

  const getSourceBadgeClass = (src) => {
    if (src === 'cn_announcement') return 'src-badge src-ann';
    if (src === 'broker_report') return 'src-badge src-rep';
    return 'src-badge src-news';
  };

  return (
    <section id="intel" className="ms-panel ms-intel-section">
      {/* 顶部标题栏 + 定时任务状态 */}
      <div className="panel-topbar intel-header-bar">
        <div className="panel-title-group">
          <span className="panel-bar-accent" />
          <h2 className="panel-title">A 股真实场外情报流 · OFF-MARKET INTEL PIPELINE</h2>
          <span className="mono micro-tag tag-live">REAL-TIME SCRAPER + SQLITE</span>
          <span className="mono micro-tag">当前检索: {currentQuery}</span>
        </div>

        <div className="intel-sched-box mono">
          <button
            type="button"
            className={`ms-chip-btn ${scheduler?.enabled ? 'rec-on' : ''}`}
            onClick={handleToggleScheduler}
            title="点击开启/暂停每5分钟后台自动轮询自选股场外信息"
          >
            <span className="rec-dot" />
            {scheduler?.enabled
              ? `定时自动抓取 ON (${scheduler.intervalMinutes}m)${
                  scheduler.lastRunAt ? ` · 上次 ${scheduler.lastRunAt.slice(11)}` : ''
                }`
              : '定时抓取 OFF'}
          </button>
          <span className="db-counter">SQLite 总库容: {dbTotal} 条</span>
        </div>
      </div>

      {/* 搜索抓取栏 + 快捷 A 股标的按钮 */}
      <div className="intel-query-deck">
        <form className="intel-search-form" onSubmit={handleSubmit}>
          <span className="ms-search-tag mono">A-SHARE // 场外源</span>
          <input
            type="text"
            value={queryInput}
            onChange={(e) => setQueryInput(e.target.value)}
            placeholder="输入 A 股代码或中文关键词（如 600519、000001、300750、比亚迪、人工智能）..."
            aria-label="场外情报检索输入框"
          />
          <button type="submit" className="ms-btn-red" disabled={fetching}>
            {fetching ? '正在抓取清洗...' : '⚡ 立即抓取入库'}
          </button>
        </form>

        <div className="intel-quick-targets">
          <span className="quick-lbl">快速实测标的:</span>
          {QUICK_ASHARE_TARGETS.map((t) => (
            <button
              key={t.code}
              type="button"
              className={`intel-pill ${currentQuery === t.code ? 'active' : ''}`}
              onClick={() => {
                setQueryInput(t.code);
                triggerLiveFetch(t.code);
              }}
              disabled={fetching}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {/* 去重与清洗统计反馈条（仅在 ok: true 时显示；部分源异常时额外展示告警） */}
      {syncStats && (
        <div className="intel-stats-strip mono">
          <span className="stat-highlight">
            {syncStats.partial ? '⚠ 部分源同步完成' : '✓ 同步完成'} [{syncStats.stock_code}
            {syncStats.stock_name ? ` · ${syncStats.stock_name}` : ''}]
          </span>
          <span>抓回原文: <strong>{syncStats.fetched}</strong> 条</span>
          <span className="stat-ins">新增入库: <strong>+{syncStats.inserted}</strong> 条</span>
          <span className="stat-skip">幂等去重跳过: <strong>{syncStats.skipped}</strong> 条</span>
          <span>
            多源分布: 新闻 {syncStats.source_breakdown?.eastmoney_news || 0} / 公告{' '}
            {syncStats.source_breakdown?.cn_announcement || 0} / 研报{' '}
            {syncStats.source_breakdown?.broker_report || 0}
          </span>
          <span>耗时: {syncStats.latencyMs} ms</span>
        </div>
      )}

      {syncStats?.warnings?.length > 0 && (
        <div className="intel-warn mono" role="status">
          ⚠ 部分数据源拉取异常（已降级保留其余可用源）：{syncStats.warnings.join(' | ')}
        </div>
      )}

      {errorMsg && (
        <div className="intel-err mono" role="alert">
          ✕ {errorMsg}
        </div>
      )}

      {/* 三维工具栏：多源筛选 + 排序切换 + 原始/清洗对比切换 */}
      <div className="intel-filter-bar">
        <div className="seg-group">
          {SOURCE_TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              className={sourceFilter === tab.id ? 'active' : ''}
              onClick={() => setSourceFilter(tab.id)}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="intel-right-toggles">
          <div className="seg-group">
            <button
              type="button"
              className={sortMode === 'time' ? 'active' : ''}
              onClick={() => setSortMode('time')}
            >
              按发布时间
            </button>
            <button
              type="button"
              className={sortMode === 'hot' ? 'active' : ''}
              onClick={() => setSortMode('hot')}
            >
              按相关热度 🔥
            </button>
          </div>

          <div className="seg-group view-mode-group">
            <button
              type="button"
              className={viewMode === 'clean' ? 'active' : ''}
              onClick={() => setViewMode('clean')}
            >
              清洗后净版
            </button>
            <button
              type="button"
              className={viewMode === 'diff' ? 'active' : ''}
              onClick={() => setViewMode('diff')}
            >
              原始 vs 清洗对比
            </button>
            <button
              type="button"
              className={viewMode === 'raw' ? 'active' : ''}
              onClick={() => setViewMode('raw')}
            >
              原始未清洗
            </button>
          </div>
        </div>
      </div>

      {/* 结构化情报列表（纯文本节点安全渲染，防 XSS） */}
      <div className="intel-feed-list">
        {loadingList && items.length === 0 ? (
          <div className="intel-empty mono">LOADING // 正在读取结构化场外文本库...</div>
        ) : items.length === 0 ? (
          <div className="intel-empty mono">
            暂无 [{currentQuery}] 在当前筛选条件下的记录，请点击上方「立即抓取入库」拉取真实场外数据。
          </div>
        ) : (
          items.map((item) => (
            <article key={item.id || item.content_hash} className="intel-card">
              <div className="intel-card-head">
                <div className="intel-meta-left">
                  <span className={getSourceBadgeClass(item.source)}>{item.source_label}</span>
                  <span className="intel-code mono">#{item.stock_code}</span>
                  <span className="intel-time mono">{item.published_at}</span>
                  <span className="intel-hot mono">热度 {item.hot_score}</span>
                </div>

                <div className="intel-meta-right mono">
                  {item.content_kind === 'metadata_summary' ? (
                    <span className="meta-kind-tag">接口元数据提炼 · 另存原始 JSON</span>
                  ) : (
                    <span className="clean-metric">
                      原文剥离标签 {item.tags_removed} 处 · 净除空白/噪点 {item.removed_chars} 字
                    </span>
                  )}
                  <span className="hash-tag" title={`SHA-256 content_hash: ${item.content_hash}`}>
                    HASH {String(item.content_hash || '').slice(0, 8)}
                  </span>
                </div>
              </div>

              <h3 className="intel-title">
                <a href={item.url} target="_blank" rel="noopener noreferrer">
                  {viewMode === 'raw' ? item.raw_title : item.title}
                  <span className="ext-arrow">↗</span>
                </a>
              </h3>

              {/* 三种展示视图：诚实区分「真实原文清洗」与「结构化元数据提炼」 */}
              {(() => {
                const isMetadata = item.content_kind === 'metadata_summary';
                const rawDisplay = isMetadata ? item.raw_payload || item.raw_content : item.raw_content;
                const cleanDisplay = isMetadata ? item.structured_summary || item.clean_content : item.clean_content;

                if (viewMode === 'clean') {
                  return <p className="intel-clean-text">{cleanDisplay}</p>;
                }
                if (viewMode === 'raw') {
                  return <pre className="intel-raw-text mono">{rawDisplay}</pre>;
                }
                return (
                  <div className="intel-diff-grid">
                    <div className="diff-pane diff-raw">
                      <div className="diff-pane-head mono">
                        <span>
                          {isMetadata
                            ? 'RAW API PAYLOAD // 接口原始 JSON 响应（未修改）'
                            : 'RAW API TEXT // 接口原始文本（含真实 <em> 与空白）'}
                        </span>
                        <span>{rawDisplay?.length || 0} chars</span>
                      </div>
                      <pre className="intel-raw-text mono">{rawDisplay}</pre>
                    </div>

                    <div className="diff-pane diff-clean">
                      <div className="diff-pane-head mono">
                        <span>
                          {isMetadata
                            ? 'STRUCTURED SUMMARY // 程序提取的结构化摘要（另存）'
                            : 'CLEANED & NORMALIZED // 剥离标签与噪点后的纯净正文'}
                        </span>
                        <span>{cleanDisplay?.length || 0} chars</span>
                      </div>
                      <p className="intel-clean-text">{cleanDisplay}</p>
                    </div>
                  </div>
                );
              })()}
            </article>
          ))
        )}
      </div>

      <div className="intel-footer-note mono">
        <span>当前筛选共 {total} 条结构化记录（展示最新 {items.length} 条）</span>
        <span>安全策略：React 纯文本节点转义渲染（零 innerHTML XSS 风险）· SHA-256 UNIQUE 幂等去重</span>
      </div>
    </section>
  );
}
