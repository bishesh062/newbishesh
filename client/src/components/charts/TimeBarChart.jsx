/**
 * Single-series column chart over time (inline SVG, no chart library).
 *
 * Follows the data-viz rules used across the app: one measure on one axis (never two scales),
 * one validated hue (#0d9488 — passes lightness, chroma and 3:1 contrast on white), columns at
 * most 24px wide with a 4px rounded data end and a 2px gap, solid hairline grid, a selective
 * label on the highest column only, a tooltip on hover AND keyboard focus, and a table view
 * (provided by the caller).
 *
 * Keyboard: the chart is one tab stop; ← → Home End move between columns.
 *
 * buckets: [{ key, label, longLabel, value }] in time order.
 */
import { useId, useRef, useState } from 'react';

const COLOR = '#0d9488';
const COLOR_ACTIVE = '#14b8a6';
const GRID = '#e2e8f0';
const BASELINE = '#cbd5e1';
const TEXT_PRIMARY = '#0f172a';
const TEXT_SECONDARY = '#64748b';
const WIDTH = 720;
const PLOT_HEIGHT = 200;
const AXIS_BAND = 28;
const LEFT = 48;
const RIGHT = 8;
const TOP = 18;
const MAX_BAR = 24;
const GAP = 2;
const TOOLTIP_WIDTH = 150;

/** A 1-2-2.5-5 step giving about `ticks` grid lines; counts (integer) never get fractional steps. */
export function niceStep(max, { ticks = 4, integer = false } = {}) {
  const raw = Math.max(max, 1) / ticks;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const norm = raw / mag;
  const steps = integer && mag < 10 ? [1, 2, 5, 10] : [1, 2, 2.5, 5, 10];
  const step = steps.find((s) => norm <= s) * mag;
  return integer ? Math.max(1, Math.round(step)) : step;
}

/** Path for a column with a rounded top (data end) and a square base. */
function columnPath(x, y, w, h, r) {
  const rr = Math.min(r, w / 2, h);
  return `M${x},${y + h}V${y + rr}Q${x},${y} ${x + rr},${y}H${x + w - rr}Q${x + w},${y} ${x + w},${y + rr}V${y + h}Z`;
}

export function TimeBarChart({ buckets, formatValue, formatTick = formatValue, title, valueName = '', integer = false }) {
  const id = useId();
  const [active, setActive] = useState(null);
  const [focusIndex, setFocusIndex] = useState(null);
  const rects = useRef([]);

  const n = buckets.length;
  const plotWidth = WIDTH - LEFT - RIGHT;
  const max = Math.max(0, ...buckets.map((b) => b.value));
  const step = niceStep(max, { integer });
  const top = Math.max(step, Math.ceil(max / step) * step);
  const ticks = Array.from({ length: Math.round(top / step) + 1 }, (_, i) => Math.round(i * step * 100) / 100);
  const band = plotWidth / Math.max(n, 1);
  const barWidth = Math.max(1, Math.min(MAX_BAR, band - GAP));
  const y = (v) => TOP + PLOT_HEIGHT - (v / top) * PLOT_HEIGHT;
  const centre = (i) => LEFT + band * i + band / 2;
  const labelEvery = Math.max(1, Math.ceil(n / 7));
  const maxIndex = max > 0 ? buckets.findIndex((b) => b.value === max) : -1;
  const tabStop = focusIndex != null && focusIndex < n ? focusIndex : maxIndex >= 0 ? maxIndex : n - 1;
  const activeBucket = active != null && active < n ? buckets[active] : null;
  const describe = (b) => `${b.longLabel}: ${formatValue(b.value)}${valueName ? ` ${valueName}` : ''}`;

  const moveTo = (i) => {
    const next = Math.max(0, Math.min(n - 1, i));
    setFocusIndex(next);
    rects.current[next]?.focus();
  };
  const onKeyDown = (event, i) => {
    const target = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: n - 1 }[event.key];
    if (target === undefined) return;
    event.preventDefault();
    moveTo(target);
  };

  // Keep the selective label inside the plot at either edge.
  const labelAnchor = (i) => (centre(i) < LEFT + 40 ? 'start' : centre(i) > WIDTH - RIGHT - 40 ? 'end' : 'middle');
  const labelX = (i) => {
    const x = LEFT + band * i + (band - barWidth) / 2;
    const anchor = labelAnchor(i);
    return anchor === 'start' ? x : anchor === 'end' ? x + barWidth : x + barWidth / 2;
  };

  return (
    <figure className="relative" aria-labelledby={`${id}-title`}>
      <figcaption id={`${id}-title`} className="sr-only">{title}. Use the arrow keys to move between columns.</figcaption>
      <svg viewBox={`0 0 ${WIDTH} ${TOP + PLOT_HEIGHT + AXIS_BAND}`} className="h-auto w-full" role="group" aria-label={title} onPointerLeave={() => setActive(null)}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={LEFT} x2={WIDTH - RIGHT} y1={y(t)} y2={y(t)} stroke={GRID} strokeWidth="1" shapeRendering="crispEdges" />
            <text x={LEFT - 8} y={y(t)} dy="0.32em" textAnchor="end" fontSize="11" fill={TEXT_SECONDARY} style={{ fontVariantNumeric: 'tabular-nums' }}>{formatTick(t)}</text>
          </g>
        ))}
        {buckets.map((b, i) => {
          const h = (b.value / top) * PLOT_HEIGHT;
          const x = LEFT + band * i + (band - barWidth) / 2;
          return (
            <g key={b.key}>
              {b.value > 0 && <path d={columnPath(x, y(b.value), barWidth, h, 4)} fill={active === i ? COLOR_ACTIVE : COLOR} />}
              {i === maxIndex && (
                <text x={labelX(i)} y={y(b.value) - 6} textAnchor={labelAnchor(i)} fontSize="11" fontWeight="600" fill={TEXT_PRIMARY} style={{ fontVariantNumeric: 'tabular-nums' }}>{formatValue(b.value)}</text>
              )}
              {i % labelEvery === 0 && (
                <text x={centre(i)} y={TOP + PLOT_HEIGHT + 18} textAnchor="middle" fontSize="11" fill={TEXT_SECONDARY}>{b.label}</text>
              )}
            </g>
          );
        })}
        <line x1={LEFT} x2={WIDTH - RIGHT} y1={TOP + PLOT_HEIGHT} y2={TOP + PLOT_HEIGHT} stroke={BASELINE} strokeWidth="1" shapeRendering="crispEdges" />
        {/* Hit targets: the whole column band (larger than the mark), drawn last so they sit on top. */}
        {buckets.map((b, i) => (
          <rect
            key={b.key}
            ref={(el) => {
              rects.current[i] = el;
            }}
            x={LEFT + band * i}
            y={TOP}
            width={band}
            height={PLOT_HEIGHT}
            fill="transparent"
            tabIndex={i === tabStop ? 0 : -1}
            role="img"
            aria-label={describe(b)}
            onPointerEnter={() => setActive(i)}
            onFocus={() => {
              setActive(i);
              setFocusIndex(i);
            }}
            onBlur={() => setActive(null)}
            onKeyDown={(event) => onKeyDown(event, i)}
            className="outline-none focus-visible:stroke-brand-600"
            strokeWidth="2"
          />
        ))}
      </svg>
      {activeBucket && (
        // Visual only: the focused column already carries the same text for assistive technology.
        <div
          aria-hidden="true"
          className="pointer-events-none absolute top-0 rounded-md border border-slate-200 bg-white px-3 py-2 text-sm shadow-md"
          style={{ left: `clamp(0px, calc(${(centre(active) / WIDTH) * 100}% - ${TOOLTIP_WIDTH / 2}px), calc(100% - ${TOOLTIP_WIDTH}px))`, width: TOOLTIP_WIDTH }}
        >
          <p className="font-semibold text-slate-900" style={{ fontVariantNumeric: 'tabular-nums' }}>{formatValue(activeBucket.value)}{valueName ? ` ${valueName}` : ''}</p>
          <p className="text-xs text-slate-600">{activeBucket.longLabel}</p>
        </div>
      )}
    </figure>
  );
}
