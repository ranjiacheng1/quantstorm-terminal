import React, { useState } from 'react';

/**
 * 原生高性能交互式 SVG 蜡烛图 + MA均线 + 成交量副图组件
 */
export default function CandlestickChart({ klines = [], currencySymbol = '$', upColor = '#10b981', downColor = '#f43f5e' }) {
  const [hoverIdx, setHoverIdx] = useState(null);

  if (!klines.length) {
    return <div className="chart-empty">暂无 K 线数据</div>;
  }

  const width = 860;
  const height = 370;
  const padLeft = 14;
  const padRight = 64;
  const padTop = 18;
  const priceHeight = 232;
  const volTop = 274;
  const volHeight = 68;
  const plotWidth = width - padLeft - padRight;

  const allHighs = klines.map((d) => Math.max(d.high, d.ma5 || d.high, d.ma10 || d.high, d.ma20 || d.high));
  const allLows = klines.map((d) => Math.min(d.low, d.ma5 || d.low, d.ma10 || d.low, d.ma20 || d.low));
  const maxPrice = Math.max(...allHighs);
  const minPrice = Math.min(...allLows);
  const priceRange = Math.max(0.01, maxPrice - minPrice);
  const paddedMax = maxPrice + priceRange * 0.06;
  const paddedMin = Math.max(0, minPrice - priceRange * 0.06);
  const totalPriceSpan = Math.max(0.01, paddedMax - paddedMin);

  const maxVol = Math.max(...klines.map((d) => d.volume), 1);
  const stepX = plotWidth / klines.length;
  const candleWidth = Math.max(6, Math.min(16, stepX * 0.62));

  const getX = (idx) => padLeft + stepX * idx + stepX / 2;
  const getY = (price) => padTop + ((paddedMax - price) / totalPriceSpan) * priceHeight;
  const getVolY = (vol) => volTop + volHeight - (vol / maxVol) * volHeight;

  const buildLinePath = (key) => {
    const pts = [];
    klines.forEach((d, idx) => {
      if (d[key] != null) {
        pts.push(`${pts.length === 0 ? 'M' : 'L'}${getX(idx).toFixed(1)},${getY(d[key]).toFixed(1)}`);
      }
    });
    return pts.join(' ');
  };

  const activeIndex = hoverIdx !== null && klines[hoverIdx] ? hoverIdx : klines.length - 1;
  const activeBar = klines[activeIndex];
  const activeUp = activeBar.close >= activeBar.open;

  const gridLevels = [0, 0.25, 0.5, 0.75, 1].map((ratio) => {
    const val = paddedMax - totalPriceSpan * ratio;
    return {
      y: padTop + priceHeight * ratio,
      label: val.toFixed(2),
    };
  });

  const formatVol = (v) => {
    if (v >= 1e8) return `${(v / 1e8).toFixed(2)}亿`;
    if (v >= 1e4) return `${(v / 1e4).toFixed(0)}万`;
    return String(v);
  };

  return (
    <div className="kline-wrapper">
      {/* 顶部动态十字光标数值栏 */}
      <div className="kline-legend">
        <span className="legend-date">{activeBar.date}</span>
        <span>
          开 <strong style={{ color: activeUp ? upColor : downColor }}>{currencySymbol}{activeBar.open.toFixed(2)}</strong>
        </span>
        <span>
          高 <strong style={{ color: activeUp ? upColor : downColor }}>{currencySymbol}{activeBar.high.toFixed(2)}</strong>
        </span>
        <span>
          低 <strong style={{ color: activeUp ? upColor : downColor }}>{currencySymbol}{activeBar.low.toFixed(2)}</strong>
        </span>
        <span>
          收 <strong style={{ color: activeUp ? upColor : downColor }}>{currencySymbol}{activeBar.close.toFixed(2)}</strong>
        </span>
        <span>
          量 <strong>{formatVol(activeBar.volume)}</strong>
        </span>
        <span className="ma-tag ma5">MA5: {activeBar.ma5 ? activeBar.ma5.toFixed(2) : '--'}</span>
        <span className="ma-tag ma10">MA10: {activeBar.ma10 ? activeBar.ma10.toFixed(2) : '--'}</span>
        <span className="ma-tag ma20">MA20: {activeBar.ma20 ? activeBar.ma20.toFixed(2) : '--'}</span>
      </div>

      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="kline-svg"
        onMouseLeave={() => setHoverIdx(null)}
      >
        {/* 价格网格线与右侧坐标轴 */}
        {gridLevels.map((g, i) => (
          <g key={i}>
            <line
              x1={padLeft}
              y1={g.y}
              x2={width - padRight}
              y2={g.y}
              stroke="rgba(148, 163, 184, 0.1)"
              strokeDasharray="3 3"
            />
            <text
              x={width - padRight + 8}
              y={g.y + 4}
              fill="#64748b"
              fontSize="11"
              fontFamily="JetBrains Mono, Consolas, monospace"
            >
              {g.label}
            </text>
          </g>
        ))}

        {/* 成交量分隔线与标签 */}
        <line
          x1={padLeft}
          y1={volTop - 10}
          x2={width - padRight}
          y2={volTop - 10}
          stroke="rgba(56, 189, 248, 0.14)"
        />
        <text x={padLeft + 4} y={volTop + 4} fill="#64748b" fontSize="10">
          VOLUME · 成交量柱状分布
        </text>

        {/* 绘制蜡烛与成交量 */}
        {klines.map((bar, idx) => {
          const x = getX(idx);
          const isUp = bar.close >= bar.open;
          const color = isUp ? upColor : downColor;
          const yOpen = getY(bar.open);
          const yClose = getY(bar.close);
          const yHigh = getY(bar.high);
          const yLow = getY(bar.low);
          const bodyTop = Math.min(yOpen, yClose);
          const bodyHeight = Math.max(2, Math.abs(yClose - yOpen));
          const vY = getVolY(bar.volume);
          const vH = Math.max(2, volTop + volHeight - vY);

          return (
            <g key={bar.date}>
              {/* 上下影线 */}
              <line x1={x} y1={yHigh} x2={x} y2={yLow} stroke={color} strokeWidth="1.4" />
              {/* 实体蜡烛 */}
              <rect
                x={x - candleWidth / 2}
                y={bodyTop}
                width={candleWidth}
                height={bodyHeight}
                fill={color}
                rx="1"
              />
              {/* 成交量柱 */}
              <rect
                x={x - candleWidth / 2}
                y={vY}
                width={candleWidth}
                height={vH}
                fill={color}
                opacity={hoverIdx === idx ? 0.95 : 0.48}
                rx="1"
              />
            </g>
          );
        })}

        {/* MA5 / MA10 / MA20 均线 */}
        <path d={buildLinePath('ma5')} fill="none" stroke="#f59e0b" strokeWidth="1.6" />
        <path d={buildLinePath('ma10')} fill="none" stroke="#38bdf8" strokeWidth="1.6" />
        <path d={buildLinePath('ma20')} fill="none" stroke="#c084fc" strokeWidth="1.6" />

        {/* X轴日期刻度 */}
        {klines.map((bar, idx) => {
          if (idx % 6 !== 0 && idx !== klines.length - 1) return null;
          return (
            <text
              key={`lbl-${bar.date}`}
              x={getX(idx)}
              y={height - 8}
              textAnchor="middle"
              fill="#64748b"
              fontSize="10.5"
              fontFamily="JetBrains Mono, Consolas, monospace"
            >
              {bar.date.slice(5)}
            </text>
          );
        })}

        {/* 鼠标悬停十字准星 */}
        {hoverIdx !== null && klines[hoverIdx] && (
          <g pointerEvents="none">
            <line
              x1={getX(hoverIdx)}
              y1={padTop}
              x2={getX(hoverIdx)}
              y2={volTop + volHeight}
              stroke="rgba(226, 232, 240, 0.45)"
              strokeDasharray="4 3"
            />
            <line
              x1={padLeft}
              y1={getY(klines[hoverIdx].close)}
              x2={width - padRight}
              y2={getY(klines[hoverIdx].close)}
              stroke="rgba(226, 232, 240, 0.35)"
              strokeDasharray="4 3"
            />
            <circle
              cx={getX(hoverIdx)}
              cy={getY(klines[hoverIdx].close)}
              r="4"
              fill="#38bdf8"
              stroke="#0f172a"
              strokeWidth="1.5"
            />
          </g>
        )}

        {/* 透明交互热区 */}
        {klines.map((bar, idx) => (
          <rect
            key={`hit-${bar.date}`}
            x={padLeft + stepX * idx}
            y={padTop}
            width={stepX}
            height={volTop + volHeight - padTop}
            fill="transparent"
            style={{ cursor: 'crosshair' }}
            onMouseEnter={() => setHoverIdx(idx)}
          />
        ))}
      </svg>
    </div>
  );
}
