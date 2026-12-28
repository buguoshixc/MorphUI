import React, { useState } from 'react';
import type { ChartType } from '@shared/a2ui';
import type { EvaluatedChartData } from '@shared/runtime';
import { formatCompact, niceAxisRange, niceMax } from '@shared/formula';

interface SvgChartProps {
  chartType: ChartType;
  data: EvaluatedChartData;
  height?: number;
  stacked?: boolean;
}

const DONUT_COLORS = ['#059669', '#2563eb', '#d97706', '#7c3aed', '#e11d48', '#0891b2', '#64748b'];

function truncate(text: string, max = 14): string {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

export const SvgChart: React.FC<SvgChartProps> = ({ chartType, data, height = 260, stacked = false }) => {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  if (!data.categories.length || !data.series.length) {
    return (
      <div className="flex h-44 items-center justify-center rounded-lg border border-dashed border-line text-sm text-muted">
        暂无可视化数据
      </div>
    );
  }

  if (chartType === 'donut') {
    const s = data.series[0];
    const absVals = s.values.map((v) => Math.max(0, v));
    const total = absVals.reduce((acc, v) => acc + v, 0) || 1;
    const radius = 78;
    const strokeWidth = 26;
    const circumference = 2 * Math.PI * radius;
    let offset = 0;

    return (
      <div className="flex flex-col items-center gap-6 py-2 sm:flex-row sm:justify-around">
        <div className="relative flex items-center justify-center">
          <svg width="210" height="210" viewBox="0 0 210 210" className="-rotate-90">
            <circle cx="105" cy="105" r={radius} fill="none" stroke="rgb(var(--c-border))" strokeWidth={strokeWidth} />
            {data.categories.map((cat, idx) => {
              const val = absVals[idx] ?? 0;
              const frac = val / total;
              const dash = frac * circumference;
              const segOffset = offset;
              offset += dash;
              const isHover = hoverIdx === idx;
              return (
                <circle
                  key={`${cat}-${idx}`}
                  cx="105"
                  cy="105"
                  r={radius}
                  fill="none"
                  stroke={DONUT_COLORS[idx % DONUT_COLORS.length]}
                  strokeWidth={isHover ? strokeWidth + 5 : strokeWidth}
                  strokeDasharray={`${dash} ${circumference - dash}`}
                  strokeDashoffset={-segOffset}
                  className="cursor-pointer transition-all duration-150"
                  onMouseEnter={() => setHoverIdx(idx)}
                  onMouseLeave={() => setHoverIdx(null)}
                />
              );
            })}
          </svg>
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
            <span className="text-[11px] font-medium text-muted">
              {hoverIdx !== null ? truncate(data.categories[hoverIdx], 10) : '总计'}
            </span>
            <span className="font-mono text-lg font-bold text-ink">
              {hoverIdx !== null ? formatCompact(s.values[hoverIdx] ?? 0) : formatCompact(total)}
            </span>
          </div>
        </div>
        <div className="grid w-full max-w-xs grid-cols-1 gap-2">
          {data.categories.map((cat, idx) => {
            const val = s.values[idx] ?? 0;
            const pct = Math.round((Math.max(0, val) / total) * 1000) / 10;
            return (
              <div
                key={`${cat}-${idx}`}
                onMouseEnter={() => setHoverIdx(idx)}
                onMouseLeave={() => setHoverIdx(null)}
                className={`flex items-center justify-between rounded-lg px-2.5 py-1.5 text-xs transition-colors ${
                  hoverIdx === idx ? 'bg-panel-2' : ''
                }`}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className="h-2.5 w-2.5 shrink-0 rounded-full"
                    style={{ backgroundColor: DONUT_COLORS[idx % DONUT_COLORS.length] }}
                  />
                  <span className="truncate font-medium text-ink">{cat}</span>
                </div>
                <span className="ml-3 shrink-0 font-mono text-muted">
                  {formatCompact(val)} <span className="text-faint">({pct}%)</span>
                </span>
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  if (chartType === 'horizontal-bar') {
    const s = data.series[0];
    const maxAbs = Math.max(...s.values.map((v) => Math.abs(v)), 1);
    const { max } = niceMax(maxAbs, 4);

    return (
      <div className="space-y-3 py-1">
        {data.categories.map((cat, idx) => {
          const val = s.values[idx] ?? 0;
          const isNeg = val < 0;
          const pct = Math.max(2, Math.min(100, (Math.abs(val) / max) * 100));
          return (
            <div
              key={`${cat}-${idx}`}
              onMouseEnter={() => setHoverIdx(idx)}
              onMouseLeave={() => setHoverIdx(null)}
              className="group space-y-1"
            >
              <div className="flex items-center justify-between text-xs">
                <span className="truncate font-medium text-ink">{cat}</span>
                <span className={`ml-2 font-mono font-semibold ${isNeg ? 'text-rose-600 dark:text-rose-400' : 'text-ink'}`}>
                  {formatCompact(val)}
                </span>
              </div>
              <div className="h-3 w-full overflow-hidden rounded-full bg-panel-2">
                <div
                  className="h-full rounded-full transition-all duration-300"
                  style={{
                    width: `${pct}%`,
                    backgroundColor: isNeg ? '#e11d48' : s.color,
                    opacity: hoverIdx === null || hoverIdx === idx ? 1 : 0.45,
                  }}
                />
              </div>
            </div>
          );
        })}
      </div>
    );
  }

  // Vertical Bar & Line charts (with full negative + stacked support)
  const n = data.categories.length;
  let minRaw = 0;
  let maxRaw = 0;

  if (chartType === 'bar' && stacked && data.series.length > 1) {
    for (let i = 0; i < n; i++) {
      let posSum = 0;
      let negSum = 0;
      for (const s of data.series) {
        const v = s.values[i] ?? 0;
        if (v >= 0) posSum += v;
        else negSum += v;
      }
      if (posSum > maxRaw) maxRaw = posSum;
      if (negSum < minRaw) minRaw = negSum;
    }
  } else {
    const allValues = data.series.flatMap((s) => s.values);
    minRaw = Math.min(0, ...allValues);
    maxRaw = Math.max(0, ...allValues);
  }

  const { min, max, step } = niceAxisRange(minRaw, maxRaw, 4);
  const ticks: number[] = [];
  for (let v = min; v <= max + step * 0.001; v += step) {
    const rounded = Math.round(v * 1000) / 1000;
    ticks.push(Object.is(rounded, -0) ? 0 : rounded);
  }

  const W = 720;
  const H = Math.max(220, height);
  const pad = { top: 20, right: 20, bottom: 38, left: 60 };
  const plotW = W - pad.left - pad.right;
  const plotH = H - pad.top - pad.bottom;
  const span = Math.max(1e-9, max - min);

  const yPos = (val: number) => pad.top + plotH - ((val - min) / span) * plotH;
  const zeroY = yPos(0);

  if (chartType === 'line') {
    const xPos = (i: number) => (n <= 1 ? pad.left + plotW / 2 : pad.left + (i / (n - 1)) * plotW);
    const labelStride = n > 12 ? Math.ceil(n / 8) : 1;

    return (
      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex flex-wrap items-center gap-4">
            {data.series.map((s) => (
              <div key={s.id} className="flex items-center gap-1.5 text-muted">
                <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: s.color }} />
                <span className="font-medium text-ink">{s.label}</span>
              </div>
            ))}
          </div>
          {hoverIdx !== null && (
            <div className="flex flex-wrap items-center gap-3 rounded-md bg-panel-2 px-2.5 py-1 font-mono text-[11px] text-ink">
              <span className="font-semibold">{data.categories[hoverIdx]}</span>
              {data.series.map((s) => (
                <span key={s.id} style={{ color: s.color }}>
                  {s.label}: {formatCompact(s.values[hoverIdx] ?? 0)}
                </span>
              ))}
            </div>
          )}
        </div>
        <svg viewBox={`0 0 ${W} ${H}`} className="w-full overflow-visible">
          {ticks.map((t) => {
            const y = yPos(t);
            const isZero = t === 0 && min < 0;
            return (
              <g key={t}>
                <line
                  x1={pad.left}
                  y1={y}
                  x2={W - pad.right}
                  y2={y}
                  stroke={isZero ? 'rgb(var(--c-muted))' : 'rgb(var(--c-border))'}
                  strokeWidth={isZero ? 1.4 : 1}
                  strokeDasharray={isZero ? undefined : '3 3'}
                />
                <text x={pad.left - 8} y={y + 4} textAnchor="end" className="fill-muted font-mono text-[11px]">
                  {formatCompact(t)}
                </text>
              </g>
            );
          })}

          {hoverIdx !== null && (
            <line
              x1={xPos(hoverIdx)}
              y1={pad.top}
              x2={xPos(hoverIdx)}
              y2={pad.top + plotH}
              stroke="rgb(var(--c-accent))"
              strokeWidth={1.2}
              strokeDasharray="4 3"
              opacity={0.7}
            />
          )}

          {data.series.map((s, sIdx) => {
            const pts = s.values.map((v, i) => `${xPos(i)},${yPos(v)}`).join(' ');
            const areaPath =
              sIdx === 0 && n > 1
                ? `M ${xPos(0)},${yPos(s.values[0])} ${s.values
                    .map((v, i) => `L ${xPos(i)},${yPos(v)}`)
                    .join(' ')} L ${xPos(n - 1)},${zeroY} L ${xPos(0)},${zeroY} Z`
                : null;
            return (
              <g key={s.id}>
                {areaPath && <path d={areaPath} fill={s.color} opacity={0.09} />}
                <polyline fill="none" stroke={s.color} strokeWidth={2.5} strokeLinejoin="round" strokeLinecap="round" points={pts} />
                {s.values.map((v, i) => (
                  <circle
                    key={i}
                    cx={xPos(i)}
                    cy={yPos(v)}
                    r={hoverIdx === i ? 5 : 3}
                    fill={s.color}
                    stroke="rgb(var(--c-panel))"
                    strokeWidth={1.5}
                  />
                ))}
              </g>
            );
          })}

          {data.categories.map((cat, i) => (
            <g key={`${cat}-${i}`}>
              {i % labelStride === 0 || i === n - 1 ? (
                <text x={xPos(i)} y={H - 10} textAnchor="middle" className="fill-muted text-[11px]">
                  {truncate(cat, 10)}
                </text>
              ) : null}
              <rect
                x={xPos(i) - plotW / Math.max(n * 2, 4)}
                y={pad.top}
                width={plotW / Math.max(n, 2)}
                height={plotH}
                fill="transparent"
                className="cursor-crosshair"
                onMouseEnter={() => setHoverIdx(i)}
                onMouseLeave={() => setHoverIdx(null)}
              />
            </g>
          ))}
        </svg>
      </div>
    );
  }

  // Vertical Bar chart (grouped or stacked, with negative value baseline)
  const groupW = plotW / Math.max(n, 1);
  const seriesCount = data.series.length;
  const barGap = 4;
  const maxBarW = stacked ? Math.min(52, groupW * 0.65) : Math.min(44, (groupW * 0.72) / seriesCount);

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-4">
          {data.series.map((s) => (
            <div key={s.id} className="flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: s.color }} />
              <span className="font-medium text-ink">{s.label}</span>
            </div>
          ))}
        </div>
        {hoverIdx !== null && (
          <div className="flex flex-wrap items-center gap-3 rounded-md bg-panel-2 px-2.5 py-1 font-mono text-[11px] text-ink">
            <span className="font-semibold">{data.categories[hoverIdx]}</span>
            {data.series.map((s) => (
              <span key={s.id} style={{ color: s.color }}>
                {s.label}: {formatCompact(s.values[hoverIdx] ?? 0)}
              </span>
            ))}
          </div>
        )}
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full overflow-visible">
        {ticks.map((t) => {
          const y = yPos(t);
          const isZero = t === 0 && min < 0;
          return (
            <g key={t}>
              <line
                x1={pad.left}
                y1={y}
                x2={W - pad.right}
                y2={y}
                stroke={isZero ? 'rgb(var(--c-muted))' : 'rgb(var(--c-border))'}
                strokeWidth={isZero ? 1.4 : 1}
                strokeDasharray={isZero ? undefined : '3 3'}
              />
              <text x={pad.left - 8} y={y + 4} textAnchor="end" className="fill-muted font-mono text-[11px]">
                {formatCompact(t)}
              </text>
            </g>
          );
        })}

        {data.categories.map((cat, idx) => {
          const gx = pad.left + idx * groupW + groupW / 2;
          const totalBarsW = stacked ? maxBarW : seriesCount * maxBarW + (seriesCount - 1) * barGap;
          const startX = gx - totalBarsW / 2;
          let posBase = 0;
          let negBase = 0;

          return (
            <g
              key={`${cat}-${idx}`}
              onMouseEnter={() => setHoverIdx(idx)}
              onMouseLeave={() => setHoverIdx(null)}
              className="cursor-pointer"
            >
              {data.series.map((s, sIdx) => {
                const val = s.values[idx] ?? 0;
                if (stacked) {
                  const fromVal = val >= 0 ? posBase : negBase;
                  const toVal = fromVal + val;
                  if (val >= 0) posBase = toVal;
                  else negBase = toVal;
                  const yTop = Math.min(yPos(fromVal), yPos(toVal));
                  const barH = Math.max(2, Math.abs(yPos(toVal) - yPos(fromVal)));
                  return (
                    <rect
                      key={s.id}
                      x={startX}
                      y={yTop}
                      width={maxBarW}
                      height={barH}
                      rx={3}
                      fill={s.color}
                      opacity={hoverIdx === null || hoverIdx === idx ? 0.92 : 0.45}
                      className="transition-opacity duration-150"
                    />
                  );
                }
                const yVal = yPos(val);
                const yTop = Math.min(zeroY, yVal);
                const barH = Math.max(2, Math.abs(yVal - zeroY));
                return (
                  <rect
                    key={s.id}
                    x={startX + sIdx * (maxBarW + barGap)}
                    y={yTop}
                    width={maxBarW}
                    height={barH}
                    rx={4}
                    fill={val < 0 ? '#e11d48' : s.color}
                    opacity={hoverIdx === null || hoverIdx === idx ? 0.92 : 0.45}
                    className="transition-opacity duration-150"
                  />
                );
              })}
              <text x={gx} y={H - 10} textAnchor="middle" className="fill-muted text-[11px]">
                {truncate(cat, n > 7 ? 8 : 12)}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
};
