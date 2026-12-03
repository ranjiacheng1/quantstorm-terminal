import React, { useState } from 'react';

/**
 * 方案 B · 极简现代金融双模图表组件
 * 支持：1) Robinhood / Apple Stocks 风格无边框流体曲线图  2) 专业蜡烛 K 线 + MA均线 + 成交量图
 * 悬停时通过 onHoverPoint 实时联动顶部超大现价
 */
export default function PriceChart({
  klines = [],
  mode = 'line', // 'line' | 'candle'
  currencySymbol = '$',
  accentColor = '#00c805',
  upColor = '#00c805',
  downColor = '#ff5000',
  onHoverPoint,
}) {
  const [hoverIdx, setHoverIdx] = useState(null);

  if (!klines.length) {
    return <div className="chart-empty">暂无行情序列</div>;
  }

  const width = 840;
  const height = mode === 'candle' ? 360 : 320;
  const padX = 6;
  const padTop = 18;
  const padBottom = mode === 'candle' ? 92 : 28;
  const plotW = width - padX * 2;
  const plotH = height - padTop - padBottom;

  const prices =
    mode === 'candle'
      ? klines.flatMap((d) => [d.high, d.low, d.ma5 || d.high, d.ma10 || d.high, d.ma20 || d.high])
      : klines.map((d) => d.close);

  const rawMax = Math.max(...prices);
  const rawMin = Math.min(...prices);
  const span = Math.max(0.01, rawMax - rawMin);
  const maxP = rawMax + span * 0.08;
  const minP = Math.max(0, rawMin - span * 0.08);
  const totalSpan = Math.max(0.01, maxP - minP);

  const stepX = klines.length > 1 ? plotW / (klines.length - 1) : plotW;
  const candleStepX = plotW / klines.length;
  const candleW = Math.max(6, Math.min(16, candleStepX * 0.58));

  const getLineX = (idx) => padX + idx * stepX;
  const getCandleX = (idx) => padX + idx * candleStepX + candleStepX / 2;
  const getY = (p) => padTop + ((maxP - p) / totalSpan) * plotH;

  const firstClose = klines[0].close;
  const baselineY = getY(firstClose);

  // 构建平滑曲线与面积填充路径
  const linePath = klines
    .map((d, idx) => `${idx === 0 ? 'M' : 'L'}${getLineX(idx).toFixed(1)},${getY(d.close).toFixed(1)}`)
    .join(' ');

  const areaPath = `${linePath} L${getLineX(klines.length - 1).toFixed(1)},${(padTop + plotH).toFixed(1)} L${getLineX(0).toFixed(1)},${(padTop + plotH).toFixed(1)} Z`;

  const buildMaPath = (key) => {
    const pts = [];
    klines.forEach((d, idx) => {
      if (d[key] != null) {
        pts.push(`${pts.length === 0 ? 'M' : 'L'}${getCandleX(idx).toFixed(1)},${getY(d[key]).toFixed(1)}`);
      }
    });
    return pts.join(' ');
  };

  const maxVol = Math.max(...klines.map((d) => d.volume), 1);
  const volTop = padTop + plotH + 20;
  const volH = 54;
  const getVolY = (v) => volTop + volH - (v / maxVol) * volH;

  const handleEnter = (idx) => {
    setHoverIdx(idx);
    if (onHoverPoint) onHoverPoint(klines[idx]);
  };

  const handleLeave = () => {
    setHoverIdx(null);
    if (onHoverPoint) onHoverPoint(null);
  };

  const activeBar = hoverIdx !== null && klines[hoverIdx] ? klines[hoverIdx] : null;
  const lastIdx = klines.length - 1;
  const lastX = getLineX(lastIdx);
  const lastY = getY(klines[lastIdx].close);

  return (
    <div className="minimal-chart-wrap" onMouseLeave={handleLeave}>
      {/* K线模式下展示精简均线数值条 */}
      {mode === 'candle' && (
        <div className="candle-meta-bar">
          {(() => {
            const b = activeBar || klines[lastIdx];
            return (
              <>
                <span className="meta-date">{b.date}</span>
                <span>开 {currencySymbol}{b.open.toFixed(2)}</span>
                <span>高 {currencySymbol}{b.high.toFixed(2)}</span>
                <span>低 {currencySymbol}{b.low.toFixed(2)}</span>
                <span>收 {currencySymbol}{b.close.toFixed(2)}</span>
                <span className="ma5-c">MA5 {b.ma5 ? b.ma5.toFixed(2) : '--'}</span>
                <span className="ma10-c">MA10 {b.ma10 ? b.ma10.toFixed(2) : '--'}</span>
                <span className="ma20-c">MA20 {b.ma20 ? b.ma20.toFixed(2) : '--'}</span>
              </>
            );
          })()}
        </div>
      )}

      <svg viewBox={`0 0 ${width} ${height}`} className="minimal-chart-svg">
        <defs>
          <linearGradient id="areaGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={accentColor} stopOpacity="0.22" />
            <stop offset="100%" stopColor={accentColor} stopOpacity="0.0" />
          </linearGradient>
        </defs>

        {mode === 'line' ? (
          <>
            {/* 区间起始价虚线基准线 */}
            <line
              x1={padX}
              y1={baselineY}
              x2={width - padX}
              y2={baselineY}
              stroke="rgba(255, 255, 255, 0.16)"
              strokeDasharray="3 5"
              strokeWidth="1"
            />
            {/* 柔和面积阴影 */}
            <path d={areaPath} fill="url(#areaGrad)" />
            {/* 主走势曲线 */}
            <path
              d={linePath}
              fill="none"
              stroke={accentColor}
              strokeWidth="2.4"
              strokeLinejoin="round"
              strokeLinecap="round"
            />
            {/* 尾端实时脉动光点 */}
            {hoverIdx === null && (
              <g>
                <circle cx={lastX} cy={lastY} r="8" fill={accentColor} opacity="0.22">
                  <animate attributeName="r" values="5;10;5" dur="2.2s" repeatCount="indefinite" />
                  <animate attributeName="opacity" values="0.32;0.06;0.32" dur="2.2s" repeatCount="indefinite" />
                </circle>
                <circle cx={lastX} cy={lastY} r="3.8" fill={accentColor} />
              </g>
            )}
          </>
        ) : (
          <>
            {/* 极淡水平参考线 */}
            {[0.2, 0.5, 0.8].map((r) => (
              <line
                key={r}
                x1={padX}
                y1={padTop + plotH * r}
                x2={width - padX}
                y2={padTop + plotH * r}
                stroke="rgba(255,255,255,0.06)"
              />
            ))}

            {/* 蜡烛与成交量 */}
            {klines.map((bar, idx) => {
              const cx = getCandleX(idx);
              const isUp = bar.close >= bar.open;
              const col = isUp ? upColor : downColor;
              const yO = getY(bar.open);
              const yC = getY(bar.close);
              const yH = getY(bar.high);
              const yL = getY(bar.low);
              const vY = getVolY(bar.volume);
              const vBarH = Math.max(2, volTop + volH - vY);
              return (
                <g key={bar.date}>
                  <line x1={cx} y1={yH} x2={cx} y2={yL} stroke={col} strokeWidth="1.4" />
                  <rect
                    x={cx - candleW / 2}
                    y={Math.min(yO, yC)}
                    width={candleW}
                    height={Math.max(2, Math.abs(yC - yO))}
                    fill={col}
                    rx="1.5"
                  />
                  <rect
                    x={cx - candleW / 2}
                    y={vY}
                    width={candleW}
                    height={vBarH}
                    fill={col}
                    opacity={hoverIdx === idx ? 0.9 : 0.32}
                    rx="1"
                  />
                </g>
              );
            })}

            <path d={buildMaPath('ma5')} fill="none" stroke="#f59e0b" strokeWidth="1.4" />
            <path d={buildMaPath('ma10')} fill="none" stroke="#38bdf8" strokeWidth="1.4" />
            <path d={buildMaPath('ma20')} fill="none" stroke="#a78bfa" strokeWidth="1.4" />
          </>
        )}

        {/* 悬停极简垂直光标与日期气泡 */}
        {hoverIdx !== null && klines[hoverIdx] && (() => {
          const hx = mode === 'line' ? getLineX(hoverIdx) : getCandleX(hoverIdx);
          const hy = getY(klines[hoverIdx].close);
          const labelX = Math.min(width - 48, Math.max(48, hx));
          return (
            <g pointerEvents="none">
              <line
                x1={hx}
                y1={padTop}
                x2={hx}
                y2={height - 18}
                stroke="rgba(255, 255, 255, 0.28)"
                strokeWidth="1"
              />
              <circle
                cx={hx}
                cy={hy}
                r="4.5"
                fill={accentColor}
                stroke="#000000"
                strokeWidth="2"
              />
              <text
                x={labelX}
                y={height - 4}
                textAnchor="middle"
                fill="#8e8e93"
                fontSize="11"
                fontFamily="JetBrains Mono, ui-monospace, monospace"
              >
                {klines[hoverIdx].date}
              </text>
            </g>
          );
        })()}

        {/* 透明热区覆盖 */}
        {klines.map((bar, idx) => {
          const rx =
            mode === 'line'
              ? idx === 0
                ? 0
                : getLineX(idx) - stepX / 2
              : padX + idx * candleStepX;
          const rw = mode === 'line' ? stepX : candleStepX;
          return (
            <rect
              key={`hit-${bar.date}`}
              x={rx}
              y={0}
              width={rw}
              height={height}
              fill="transparent"
              style={{ cursor: 'crosshair' }}
              onMouseEnter={() => handleEnter(idx)}
            />
          );
        })}
      </svg>
    </div>
  );
}
