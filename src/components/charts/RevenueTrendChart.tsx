import { useState } from 'react';
import type { RevenuePoint } from '../../services/dashboardAnalytics';
import { formatCompactINR, formatINR } from '../../utils/format';

export function RevenueTrendChart({ points }: { points: RevenuePoint[] }) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  if (points.length === 0) {
    return (
      <div className="h-60 flex items-center justify-center text-xs text-[var(--color-text-muted)]">
        No revenue data available for the selected date range.
      </div>
    );
  }

  const width = 640;
  const height = 220;
  const padLeft = 56;
  const padRight = 18;
  const padTop = 18;
  const padBottom = 30;
  const innerW = width - padLeft - padRight;
  const innerH = height - padTop - padBottom;

  const maxVal = Math.max(1000, ...points.map((p) => p.grossSales)) * 1.12;
  const yTicks = [0, 0.25, 0.5, 0.75, 1];

  const getX = (index: number) => {
    if (points.length === 1) return padLeft + innerW / 2;
    return padLeft + (index / (points.length - 1)) * innerW;
  };
  const getY = (val: number) => padTop + innerH - (val / maxVal) * innerH;

  const grossLine = points
    .map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${getX(idx).toFixed(1)} ${getY(p.grossSales).toFixed(1)}`)
    .join(' ');

  const netLine = points
    .map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${getX(idx).toFixed(1)} ${getY(p.netSales).toFixed(1)}`)
    .join(' ');

  const areaPath =
    points.length > 1
      ? `${grossLine} L ${getX(points.length - 1).toFixed(1)} ${(padTop + innerH).toFixed(1)} L ${getX(0).toFixed(1)} ${(padTop + innerH).toFixed(1)} Z`
      : '';

  const labelStep = points.length > 9 ? Math.ceil(points.length / 7) : 1;
  const activePoint = hoveredIdx !== null ? points[hoveredIdx] : null;

  return (
    <div className="relative">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-2 text-xs">
        <div className="flex items-center gap-4">
          <span className="inline-flex items-center gap-1.5 text-[var(--color-text-subtle)] font-medium">
            <span className="h-2 w-2 rounded-full bg-[var(--color-primary)]" />
            Gross Sales
          </span>
          <span className="inline-flex items-center gap-1.5 text-[var(--color-text-muted)]">
            <span className="h-2 w-2 rounded-full bg-[#7A9E89]" />
            Net Sales (ex-GST)
          </span>
        </div>

        <div className="h-5 text-xs tabular-nums text-[var(--color-text)]">
          {activePoint ? (
            <span>
              <span className="font-semibold">{activePoint.label}:</span>{' '}
              Gross {formatINR(activePoint.grossSales)} · Net{' '}
              {formatINR(activePoint.netSales)} ({activePoint.orders} orders)
            </span>
          ) : (
            <span className="text-[var(--color-text-muted)]">
              Hover a data point for interval breakdown
            </span>
          )}
        </div>
      </div>

      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-56 overflow-visible"
        role="img"
        aria-label="Revenue trend chart"
      >
        {/* Horizontal gridlines */}
        {yTicks.map((ratio) => {
          const val = maxVal * ratio;
          const y = getY(val);
          return (
            <g key={ratio}>
              <line
                x1={padLeft}
                x2={width - padRight}
                y1={y}
                y2={y}
                stroke="var(--color-border)"
                strokeWidth="1"
              />
              <text
                x={padLeft - 8}
                y={y + 3.5}
                textAnchor="end"
                fontSize="10"
                fill="var(--color-text-muted)"
                className="tabular-nums"
              >
                {formatCompactINR(val)}
              </text>
            </g>
          );
        })}

        {/* Subtle area tint under gross line */}
        {areaPath && (
          <path d={areaPath} fill="var(--color-primary)" fillOpacity="0.08" />
        )}

        {/* Net line */}
        <path
          d={netLine}
          fill="none"
          stroke="#7A9E89"
          strokeWidth="1.75"
          strokeDasharray="4 3"
        />

        {/* Gross line */}
        <path
          d={grossLine}
          fill="none"
          stroke="var(--color-primary)"
          strokeWidth="2.25"
        />

        {/* Hover guide line */}
        {hoveredIdx !== null && (
          <line
            x1={getX(hoveredIdx)}
            x2={getX(hoveredIdx)}
            y1={padTop}
            y2={padTop + innerH}
            stroke="var(--color-border-strong)"
            strokeDasharray="3 3"
          />
        )}

        {/* Data points and invisible wide hit targets */}
        {points.map((pt, idx) => {
          const cx = getX(idx);
          const cy = getY(pt.grossSales);
          const isHovered = hoveredIdx === idx;
          const showLabel = idx % labelStep === 0 || idx === points.length - 1;
          const colW = Math.max(16, innerW / Math.max(1, points.length));

          return (
            <g
              key={pt.label}
              onMouseEnter={() => setHoveredIdx(idx)}
              onMouseLeave={() => setHoveredIdx(null)}
              className="cursor-pointer"
            >
              <rect
                x={cx - colW / 2}
                y={padTop}
                width={colW}
                height={innerH + padBottom}
                fill="transparent"
              />
              <circle
                cx={cx}
                cy={cy}
                r={isHovered ? 4.5 : 3}
                fill={isHovered ? 'var(--color-primary)' : 'var(--color-surface)'}
                stroke="var(--color-primary)"
                strokeWidth="2"
              />
              {showLabel && (
                <text
                  x={cx}
                  y={height - 8}
                  textAnchor="middle"
                  fontSize="10"
                  fill={
                    isHovered
                      ? 'var(--color-text)'
                      : 'var(--color-text-muted)'
                  }
                  fontWeight={isHovered ? '600' : '400'}
                >
                  {pt.label}
                </text>
              )}
            </g>
          );
        })}
      </svg>
    </div>
  );
}
