/**
 * SvgLineChart.tsx
 *
 * Precision Analytical SVG Chart for Quiet Broadcast.
 * Zero external chart dependencies (no Recharts, no D3).
 *
 * Features:
 * - Sparse time-series rendering (subsampled <=300 points)
 * - Interactive vertical crosshair guide line with snapping dots
 * - Precise timestamp & value floating readout
 * - Historical alert/event marker pins
 * - Optional capacity threshold reference line
 * - Keyboard arrow navigation (Left/Right to inspect points)
 * - Semantic accessibility structure
 */

import React, { useState, useMemo } from 'react';

export interface DataPoint {
  timestamp: string; // ISO string or time label
  value: number;
}

export interface SeriesConfig {
  name: string;
  color: string;
  data: DataPoint[];
}

export interface ChartMarker {
  timestamp: string;
  label: string;
  severity?: 'CRITICAL' | 'WARNING' | 'INFO';
}

export interface SvgLineChartProps {
  title: string;
  series: SeriesConfig[];
  height?: number;
  yUnit?: string;
  maxPoints?: number;
  markers?: ChartMarker[];
  capacityReference?: number;
}

export const SvgLineChart: React.FC<SvgLineChartProps> = ({
  title,
  series,
  height = 220,
  yUnit = '',
  maxPoints = 300,
  markers = [],
  capacityReference,
}) => {
  const [hoverIndex, setHoverIndex] = useState<number | null>(null);

  // Subsample series to maxPoints if needed
  const processedSeries = useMemo(() => {
    return series.map((s) => {
      if (s.data.length <= maxPoints) return s;
      const step = Math.ceil(s.data.length / maxPoints);
      const sampled = s.data.filter((_, idx) => idx % step === 0);
      return { ...s, data: sampled };
    });
  }, [series, maxPoints]);

  const totalPoints = Math.max(...processedSeries.map((s) => s.data.length), 0);

  // Calculate Y domain
  const { minY, maxY } = useMemo(() => {
    let min = 0;
    let max = 1;
    for (const s of processedSeries) {
      for (const p of s.data) {
        if (p.value > max) max = p.value;
        if (p.value < min) min = p.value;
      }
    }
    if (capacityReference && capacityReference > max) {
      max = capacityReference;
    }
    // Headroom
    const head = Math.ceil(max * 1.15) || 1;
    return { minY: min, maxY: head };
  }, [processedSeries, capacityReference]);

  if (totalPoints === 0) {
    return (
      <div
        className="w-full rounded border border-[#2A2825] bg-[#171614] p-5 flex flex-col items-center justify-center space-y-1.5 text-xs font-mono text-[#8A857D]"
        style={{ height }}
      >
        <span className="font-semibold text-[#A7A29A] uppercase tracking-wider">{title}</span>
        <span>No recorded timeline telemetry for this session</span>
      </div>
    );
  }

  // Single point: render explicit marker instead of invisible line
  if (totalPoints === 1) {
    const point = processedSeries[0]?.data[0];
    if (point) {
      return (
        <div className="w-full space-y-2.5 select-none" role="region" aria-label={`${title} chart`}>
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 text-xs font-mono">
            <div className="flex items-center space-x-2">
              <span className="w-1.5 h-1.5 rounded-full bg-[#D9A441]" />
              <span className="font-semibold text-[#E8E4DD] tracking-wider uppercase">
                {title}
              </span>
              <span className="text-[11px] text-[#8A857D]">(1 point)</span>
            </div>
          </div>
          <div
            className="relative rounded border border-[#2A2825] bg-[#171614] overflow-hidden flex items-center justify-center"
            style={{ height }}
          >
            <div className="flex flex-col items-center space-y-2">
              <div
                className="w-3 h-3 rounded-full"
                style={{ backgroundColor: processedSeries[0]?.color ?? '#D9A441' }}
              />
              <span className="text-xs font-mono text-[#E8E4DD] font-semibold tabular-nums">
                {point.value}{yUnit}
              </span>
              <span className="text-[10px] font-mono text-[#8A857D]">
                {point.timestamp.slice(11, 19)}
              </span>
            </div>
          </div>
        </div>
      );
    }
  }

  // SVG coordinate dimensions
  const svgW = 800;
  const svgH = height;
  const padL = 48;
  const padR = 24;
  const padT = 28;
  const padB = 32;

  const chartW = svgW - padL - padR;
  const chartH = svgH - padT - padB;

  // Coordinate mapping
  const getX = (index: number) => {
    if (totalPoints <= 1) return padL + chartW / 2;
    return padL + (index / (totalPoints - 1)) * chartW;
  };

  const getY = (val: number) => {
    const norm = (val - minY) / (maxY - minY || 1);
    return padT + chartH - norm * chartH;
  };

  // Map markers to nearest point index based on timestamp proximity
  const mappedMarkers = useMemo(() => {
    if (!markers.length || !processedSeries[0]?.data.length) return [];
    const baseData = processedSeries[0].data;

    return markers.map((m) => {
      const targetTs = new Date(m.timestamp).getTime();
      let bestIdx = 0;
      let minDiff = Infinity;

      for (let i = 0; i < baseData.length; i++) {
        const ptTs = new Date(baseData[i].timestamp).getTime();
        const diff = Math.abs(ptTs - targetTs);
        if (diff < minDiff) {
          minDiff = diff;
          bestIdx = i;
        }
      }

      return {
        ...m,
        x: getX(bestIdx),
        index: bestIdx,
      };
    });
  }, [markers, processedSeries]);

  const activePoint = hoverIndex !== null && hoverIndex < totalPoints ? processedSeries[0]?.data[hoverIndex] : null;
  const activeMarkers = hoverIndex !== null ? mappedMarkers.filter((m) => m.index === hoverIndex) : [];

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      setHoverIndex((prev) => (prev === null ? 0 : Math.min(prev + 1, totalPoints - 1)));
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      setHoverIndex((prev) => (prev === null ? totalPoints - 1 : Math.max(prev - 1, 0)));
    } else if (e.key === 'Escape') {
      setHoverIndex(null);
    }
  };

  return (
    <div className="w-full space-y-2.5 select-none" onKeyDown={handleKeyDown} tabIndex={0} role="region" aria-label={`${title} interactive chart`}>
      {/* Chart Header Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 text-xs font-mono">
        <div className="flex items-center space-x-2">
          <span className="w-1.5 h-1.5 rounded-full bg-[#D9A441]" />
          <span className="font-semibold text-[#E8E4DD] tracking-wider uppercase">
            {title}
          </span>
          <span className="text-[11px] text-[#8A857D]">
            ({totalPoints} points)
          </span>
        </div>

        {/* Legend */}
        <div className="flex items-center space-x-4 text-[11px] text-[#A7A29A]">
          {capacityReference && (
            <div className="flex items-center space-x-1.5">
              <span className="w-3 border-t border-dashed border-[#D9A441]" />
              <span>Cap: {capacityReference}</span>
            </div>
          )}
          {processedSeries.map((s) => (
            <div key={s.name} className="flex items-center space-x-1.5">
              <span className="w-2.5 h-1 rounded-sm" style={{ backgroundColor: s.color }} />
              <span className="text-[#E8E4DD]">{s.name}</span>
            </div>
          ))}
          {markers.length > 0 && (
            <div className="flex items-center space-x-1.5 text-[#C4553A]">
              <span className="w-1.5 h-1.5 rounded-full bg-[#C4553A]" />
              <span>{markers.length} {markers.length === 1 ? 'Alert' : 'Alerts'}</span>
            </div>
          )}
        </div>
      </div>

      {/* SVG Canvas Container */}
      <div className="relative rounded border border-[#2A2825] bg-[#171614] overflow-hidden focus:outline-hidden focus:border-[#D9A441]">
        <svg
          viewBox={`0 0 ${svgW} ${svgH}`}
          className="w-full block"
          style={{ height }}
          onMouseLeave={() => setHoverIndex(null)}
        >
          {/* Grid lines & Axis values — integer ticks only */}
          {(() => {
            // Generate integer ticks from minY to maxY, skip duplicates
            const ticks: number[] = [];
            const range = maxY - minY;
            const maxTicks = 6;
            const step = range <= maxTicks ? 1 : Math.ceil(range / maxTicks);
            for (let v = minY; v <= maxY; v += step) {
              ticks.push(v);
            }
            // Always include maxY as the last tick if not already present
            if (ticks[ticks.length - 1] !== maxY) {
              ticks.push(maxY);
            }
            return ticks.map((yVal) => {
              const yPos = minY === maxY ? padT + chartH / 2 : padT + chartH - ((yVal - minY) / (maxY - minY)) * chartH;
              return (
                <g key={`ytick-${yVal}`}>
                  <line
                    x1={padL}
                    y1={yPos}
                    x2={svgW - padR}
                    y2={yPos}
                    stroke="#2A2825"
                    strokeWidth="1"
                    strokeDasharray={yVal === minY ? undefined : '2 4'}
                  />
                  <text
                    x={padL - 8}
                    y={yPos + 3.5}
                    fill="#8A857D"
                    fontSize="10"
                    fontFamily="monospace"
                    textAnchor="end"
                  >
                    {yVal}
                    {yUnit}
                  </text>
                </g>
              );
            });
          })()}

          {/* Optional Capacity Threshold Line */}
          {capacityReference !== undefined && capacityReference <= maxY && (
            <g>
              <line
                x1={padL}
                y1={getY(capacityReference)}
                x2={svgW - padR}
                y2={getY(capacityReference)}
                stroke="#D9A441"
                strokeWidth="1"
                strokeDasharray="4 4"
              />
              <text
                x={svgW - padR}
                y={getY(capacityReference) - 4}
                fill="#D9A441"
                fontSize="9"
                fontFamily="monospace"
                textAnchor="end"
              >
                CAPACITY LIMIT ({capacityReference})
              </text>
            </g>
          )}

          {/* Series Curves */}
          {processedSeries.map((s) => {
            if (s.data.length === 0) return null;
            const points = s.data
              .map((d, i) => `${getX(i).toFixed(1)},${getY(d.value).toFixed(1)}`)
              .join(' ');

            return (
              <polyline
                key={s.name}
                fill="none"
                stroke={s.color}
                strokeWidth="1.75"
                strokeLinejoin="round"
                strokeLinecap="round"
                points={points}
              />
            );
          })}

          {/* Historical Alert Marker Pins */}
          {mappedMarkers.map((marker, mIdx) => {
            const isCrit = marker.severity === 'CRITICAL';
            const color = isCrit ? '#C4553A' : '#D9A441';
            return (
              <g key={`marker-${mIdx}`}>
                <line
                  x1={marker.x}
                  y1={padT}
                  x2={marker.x}
                  y2={padT + chartH}
                  stroke={color}
                  strokeWidth="1"
                  strokeDasharray="2 2"
                  opacity="0.7"
                />
                <circle cx={marker.x} cy={padT + 4} r="3" fill={color} />
              </g>
            );
          })}

          {/* Hover hit test invisible slices */}
          {processedSeries[0]?.data.map((_, i) => {
            const x = getX(i);
            const sliceW = Math.max(1, chartW / totalPoints);
            return (
              <rect
                key={`hit-${i}`}
                x={x - sliceW / 2}
                y={padT}
                width={sliceW}
                height={chartH}
                fill="transparent"
                onMouseEnter={() => setHoverIndex(i)}
                className="cursor-crosshair"
              />
            );
          })}

          {/* Active hover crosshair guide line */}
          {hoverIndex !== null && hoverIndex < totalPoints && (
            <g>
              <line
                x1={getX(hoverIndex)}
                y1={padT}
                x2={getX(hoverIndex)}
                y2={padT + chartH}
                stroke="#E8E4DD"
                strokeWidth="1"
                strokeDasharray="2 2"
                opacity="0.8"
              />
              {/* Highlight dot on each series line */}
              {processedSeries.map((s) => {
                const pt = s.data[hoverIndex];
                if (!pt) return null;
                return (
                  <circle
                    key={`dot-${s.name}`}
                    cx={getX(hoverIndex)}
                    cy={getY(pt.value)}
                    r="3.5"
                    fill={s.color}
                    stroke="#121110"
                    strokeWidth="1.5"
                  />
                );
              })}
            </g>
          )}

          {/* Time axis start, mid, and end labels */}
          {processedSeries[0]?.data.length > 0 && (
            <g>
              <text
                x={padL}
                y={svgH - 10}
                fill="#8A857D"
                fontSize="10"
                fontFamily="monospace"
                textAnchor="start"
              >
                {processedSeries[0].data[0]?.timestamp.slice(11, 19) ?? ''}
              </text>
              {processedSeries[0].data.length > 2 && (
                <text
                  x={padL + chartW / 2}
                  y={svgH - 10}
                  fill="#8A857D"
                  fontSize="10"
                  fontFamily="monospace"
                  textAnchor="middle"
                >
                  {processedSeries[0].data[Math.floor(processedSeries[0].data.length / 2)]?.timestamp.slice(11, 16) ?? ''}
                </text>
              )}
              <text
                x={svgW - padR}
                y={svgH - 10}
                fill="#8A857D"
                fontSize="10"
                fontFamily="monospace"
                textAnchor="end"
              >
                {processedSeries[0].data[processedSeries[0].data.length - 1]?.timestamp.slice(11, 19) ?? ''}
              </text>
            </g>
          )}
        </svg>

        {/* Floating Analytical Tooltip */}
        {hoverIndex !== null && activePoint && (
          <div
            className={`absolute top-2 ${
              getX(hoverIndex) > svgW / 2 ? 'left-3' : 'right-3'
            } bg-[#121110] border border-[#2A2825] px-3 py-2 rounded text-xs font-mono space-y-1 shadow-xl pointer-events-none z-10`}
          >
            <div className="flex items-center justify-between space-x-3 text-[10px] text-[#8A857D] border-b border-[#2A2825] pb-1">
              <span>TIME</span>
              <span className="text-[#E8E4DD] font-semibold">{activePoint.timestamp.slice(11, 19)}</span>
            </div>

            {processedSeries.map((s) => (
              <div key={s.name} className="flex justify-between items-center space-x-4">
                <span className="flex items-center space-x-1.5" style={{ color: s.color }}>
                  <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: s.color }} />
                  <span>{s.name}:</span>
                </span>
                <span className="text-[#E8E4DD] font-bold tabular-nums">
                  {s.data[hoverIndex]?.value ?? 0}
                  {yUnit}
                </span>
              </div>
            ))}

            {activeMarkers.length > 0 && (
              <div className="pt-1 border-t border-[#2A2825] text-[10px] text-[#C4553A]">
                {activeMarkers.map((m, idx) => (
                  <div key={idx} className="flex items-center space-x-1">
                    <span className="w-1 h-1 rounded-full bg-[#C4553A]" />
                    <span>{m.label}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

