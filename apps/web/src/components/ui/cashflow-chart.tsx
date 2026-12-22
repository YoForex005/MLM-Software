"use client";

import { useId, useMemo, useState } from "react";
import { BarChart3, TrendingDown, TrendingUp } from "lucide-react";
import { cn } from "@/lib/cn";
import { SurfaceCard, SurfaceCardHeader } from "./card";
import { SegmentedToggle, type SegmentedOption } from "./segmented-toggle";

export interface CashflowPoint {
  label: string;
  dateIso?: string;
  inflow: number;
  outflow: number;
}

export type CashflowTimeframe = "1M" | "3M" | "6M" | "1Y";

export interface CashflowChartCardProps {
  title?: string;
  subtitle?: string;
  points: CashflowPoint[];
  timeframe: CashflowTimeframe;
  onTimeframeChange: (tf: CashflowTimeframe) => void;
  totalInflow: string;
  totalOutflow: string;
  netCashflow: string;
  netPositive?: boolean;
  masked?: boolean;
  loading?: boolean;
  className?: string;
}

const MASKED_VALUE = "\u2022\u2022\u2022\u2022\u2022\u2022";

const TIMEFRAME_OPTIONS: SegmentedOption[] = [
  { value: "1M", label: "1M" },
  { value: "3M", label: "3M" },
  { value: "6M", label: "6M" },
  { value: "1Y", label: "1Y" },
];

const SVG_WIDTH = 640;
const SVG_HEIGHT = 220;
const PAD = { top: 18, right: 18, bottom: 32, left: 54 };
const PLOT_W = SVG_WIDTH - PAD.left - PAD.right;
const PLOT_H = SVG_HEIGHT - PAD.top - PAD.bottom;
const BASELINE_Y = PAD.top + PLOT_H;
const GRID_INTERVALS = 4;

interface PlotPoint {
  x: number;
  y: number;
}

const CURRENCY_FORMATTER = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

function formatCurrency(value: number): string {
  return CURRENCY_FORMATTER.format(Number.isFinite(value) ? value : 0);
}

function formatSignedCurrency(value: number): string {
  const safe = Number.isFinite(value) ? value : 0;
  if (safe > 0) return `+${CURRENCY_FORMATTER.format(safe)}`;
  if (safe < 0) return `\u2212${CURRENCY_FORMATTER.format(Math.abs(safe))}`;
  return CURRENCY_FORMATTER.format(0);
}

function trimTrailingZero(value: string): string {
  return value.endsWith(".0") ? value.slice(0, -2) : value;
}

function formatAxisTick(value: number): string {
  if (value <= 0) return "$0";
  if (value >= 1_000_000) {
    return `$${trimTrailingZero((value / 1_000_000).toFixed(1))}M`;
  }
  if (value >= 1_000) {
    return `$${trimTrailingZero((value / 1_000).toFixed(value % 1_000 === 0 ? 0 : 1))}K`;
  }
  if (Number.isInteger(value)) {
    return `$${value}`;
  }
  return `$${value.toFixed(1)}`;
}

function computeNiceMax(rawMax: number): number {
  if (!Number.isFinite(rawMax) || rawMax <= 0) {
    return GRID_INTERVALS;
  }
  const roughStep = rawMax / GRID_INTERVALS;
  const magnitude = Math.pow(10, Math.floor(Math.log10(roughStep)));
  const normalized = roughStep / magnitude;
  let niceNorm = 10;
  if (normalized <= 1) niceNorm = 1;
  else if (normalized <= 2) niceNorm = 2;
  else if (normalized <= 2.5) niceNorm = 2.5;
  else if (normalized <= 5) niceNorm = 5;
  return niceNorm * magnitude * GRID_INTERVALS;
}

function buildMonotonePath(pts: PlotPoint[]): string {
  const count = pts.length;
  if (count === 0) return "";
  const first = pts[0];
  if (!first) return "";
  if (count === 1) {
    return `M ${first.x.toFixed(2)} ${first.y.toFixed(2)}`;
  }
  if (count === 2) {
    const second = pts[1]!;
    return `M ${first.x.toFixed(2)} ${first.y.toFixed(2)} L ${second.x.toFixed(2)} ${second.y.toFixed(2)}`;
  }

  const dx: number[] = [];
  const dy: number[] = [];
  const m: number[] = [];
  for (let i = 0; i < count - 1; i++) {
    const a = pts[i]!;
    const b = pts[i + 1]!;
    const segDx = b.x - a.x;
    const segDy = b.y - a.y;
    dx.push(segDx);
    dy.push(segDy);
    m.push(segDx !== 0 ? segDy / segDx : 0);
  }

  const tangents: number[] = new Array(count).fill(0);
  tangents[0] = m[0] ?? 0;
  tangents[count - 1] = m[count - 2] ?? 0;

  for (let i = 1; i < count - 1; i++) {
    const mPrev = m[i - 1] ?? 0;
    const mNext = m[i] ?? 0;
    if (mPrev * mNext <= 0) {
      tangents[i] = 0;
    } else {
      const dxPrev = dx[i - 1] ?? 1;
      const dxNext = dx[i] ?? 1;
      const w1 = 2 * dxNext + dxPrev;
      const w2 = dxNext + 2 * dxPrev;
      tangents[i] = (w1 + w2) / (w1 / mPrev + w2 / mNext);
    }
  }

  let d = `M ${first.x.toFixed(2)} ${first.y.toFixed(2)}`;
  for (let i = 0; i < count - 1; i++) {
    const a = pts[i]!;
    const b = pts[i + 1]!;
    const segDx = dx[i] ?? 0;
    const third = segDx / 3;
    const cp1x = a.x + third;
    const cp1y = Math.min(
      BASELINE_Y,
      Math.max(PAD.top, a.y + (tangents[i] ?? 0) * third)
    );
    const cp2x = b.x - third;
    const cp2y = Math.min(
      BASELINE_Y,
      Math.max(PAD.top, b.y - (tangents[i + 1] ?? 0) * third)
    );
    d += ` C ${cp1x.toFixed(2)} ${cp1y.toFixed(2)}, ${cp2x.toFixed(2)} ${cp2y.toFixed(2)}, ${b.x.toFixed(2)} ${b.y.toFixed(2)}`;
  }
  return d;
}

function selectTickIndices(count: number): number[] {
  if (count <= 0) return [];
  if (count <= 6) {
    return Array.from({ length: count }, (_, idx) => idx);
  }
  const span = count - 1;
  const segments =
    span % 4 === 0 ? 4 : span % 3 === 0 ? 3 : span % 5 === 0 ? 5 : 3;
  const indices: number[] = [];
  for (let i = 0; i <= segments; i++) {
    const idx = Math.round((i * span) / segments);
    if (indices[indices.length - 1] !== idx) {
      indices.push(idx);
    }
  }
  return indices;
}

export function CashflowChartCard({
  title = "Cashflow Analytics",
  subtitle = "Monthly Deposits & Income vs. Payouts",
  points,
  timeframe,
  onTimeframeChange,
  totalInflow,
  totalOutflow,
  netCashflow,
  netPositive,
  masked = false,
  loading = false,
  className,
}: CashflowChartCardProps) {
  const reactId = useId();
  const gradientId = `vantora-cashflow-area-${reactId.replace(/:/g, "")}`;
  const [activeIndex, setActiveIndex] = useState<number | null>(null);

  const isNetPositive =
    netPositive ??
    !(
      netCashflow.trim().startsWith("-") ||
      netCashflow.trim().startsWith("\u2212")
    );

  const chartModel = useMemo(() => {
    const hasPoints = points.length > 0;
    const rawMax = hasPoints
      ? Math.max(
          0,
          ...points.map((point) =>
            Math.max(
              Number.isFinite(point.inflow) ? Math.max(0, point.inflow) : 0,
              Number.isFinite(point.outflow) ? Math.max(0, point.outflow) : 0
            )
          )
        )
      : 0;

    const yMax = computeNiceMax(rawMax);
    const yTicks = Array.from({ length: GRID_INTERVALS + 1 }, (_, idx) => {
      const value = (yMax / GRID_INTERVALS) * idx;
      const y = BASELINE_Y - (idx / GRID_INTERVALS) * PLOT_H;
      return { value, y, label: formatAxisTick(value), isBaseline: idx === 0 };
    });

    const toY = (val: number) => {
      const clamped = Number.isFinite(val) ? Math.max(0, Math.min(val, yMax)) : 0;
      return BASELINE_Y - (clamped / yMax) * PLOT_H;
    };

    const singlePoint = points.length === 1;
    const inflowCoords: PlotPoint[] = hasPoints
      ? singlePoint
        ? [
            { x: PAD.left, y: toY(points[0]!.inflow) },
            { x: SVG_WIDTH - PAD.right, y: toY(points[0]!.inflow) },
          ]
        : points.map((point, idx) => ({
            x: PAD.left + (idx / (points.length - 1)) * PLOT_W,
            y: toY(point.inflow),
          }))
      : [
          { x: PAD.left, y: BASELINE_Y },
          { x: SVG_WIDTH - PAD.right, y: BASELINE_Y },
        ];

    const outflowCoords: PlotPoint[] = hasPoints
      ? singlePoint
        ? [
            { x: PAD.left, y: toY(points[0]!.outflow) },
            { x: SVG_WIDTH - PAD.right, y: toY(points[0]!.outflow) },
          ]
        : points.map((point, idx) => ({
            x: PAD.left + (idx / (points.length - 1)) * PLOT_W,
            y: toY(point.outflow),
          }))
      : [
          { x: PAD.left, y: BASELINE_Y },
          { x: SVG_WIDTH - PAD.right, y: BASELINE_Y },
        ];

    const markerCoords = hasPoints
      ? points.map((point, idx) => ({
          x: singlePoint
            ? PAD.left + PLOT_W / 2
            : PAD.left + (idx / (points.length - 1)) * PLOT_W,
          inflowY: toY(point.inflow),
          outflowY: toY(point.outflow),
          point,
        }))
      : [];

    const inflowLinePath = buildMonotonePath(inflowCoords);
    const outflowLinePath = buildMonotonePath(outflowCoords);
    const lastInflow = inflowCoords[inflowCoords.length - 1];
    const firstInflow = inflowCoords[0];
    const inflowAreaPath =
      firstInflow && lastInflow
        ? `${inflowLinePath} L ${lastInflow.x.toFixed(2)} ${BASELINE_Y.toFixed(2)} L ${firstInflow.x.toFixed(2)} ${BASELINE_Y.toFixed(2)} Z`
        : "";

    const xTickIndices = selectTickIndices(markerCoords.length);

    return {
      hasPoints,
      yTicks,
      inflowLinePath,
      inflowAreaPath,
      outflowLinePath,
      markerCoords,
      xTickIndices,
    };
  }, [points]);

  const resolvedActiveIndex =
    activeIndex !== null && activeIndex < chartModel.markerCoords.length
      ? activeIndex
      : null;
  const activeDatum =
    resolvedActiveIndex !== null
      ? chartModel.markerCoords[resolvedActiveIndex]
      : null;

  const plotLeftPct = (PAD.left / SVG_WIDTH) * 100;
  const plotWidthPct = (PLOT_W / SVG_WIDTH) * 100;
  const plotTopPct = (PAD.top / SVG_HEIGHT) * 100;
  const plotHeightPct = (PLOT_H / SVG_HEIGHT) * 100;

  const activeNet = activeDatum
    ? activeDatum.point.inflow - activeDatum.point.outflow
    : 0;
  const displayInflow = masked ? MASKED_VALUE : totalInflow;
  const displayOutflow = masked ? MASKED_VALUE : totalOutflow;
  const displayNet = masked ? MASKED_VALUE : netCashflow;
  const tooltipOnLeft = activeDatum ? activeDatum.x / SVG_WIDTH > 0.62 : false;
  const tooltipLeftPct = activeDatum ? (activeDatum.x / SVG_WIDTH) * 100 : 0;

  return (
    <SurfaceCard padding="md" className={cn("flex flex-col gap-4", className)}>
      <SurfaceCardHeader
        icon={
          <BarChart3
            className="h-[18px] w-[18px]"
            strokeWidth={1.75}
            aria-hidden="true"
          />
        }
        title={title}
        subtitle={subtitle}
        right={
          <SegmentedToggle
            ariaLabel="Cashflow timeframe"
            options={TIMEFRAME_OPTIONS}
            value={timeframe}
            onChange={(value) => {
              setActiveIndex(null);
              onTimeframeChange(value as CashflowTimeframe);
            }}
          />
        }
      />

      <div className="flex flex-wrap items-center justify-end gap-2">
        <span
          data-metric
          className="tabular-nums inline-flex items-center gap-1.5 rounded-full border border-border-subtle bg-surface-2 px-2.5 py-1 text-[11.5px] font-medium leading-none text-foreground-secondary"
        >
          <span
            className="h-1.5 w-1.5 shrink-0 rounded-full"
            style={{ backgroundColor: "var(--chart-line-in)" }}
            aria-hidden="true"
          />
          <span>In: {displayInflow}</span>
        </span>
        <span
          data-metric
          className="tabular-nums inline-flex items-center gap-1.5 rounded-full border border-border-subtle bg-surface-2 px-2.5 py-1 text-[11.5px] font-medium leading-none text-foreground-secondary"
        >
          <span
            className="h-1.5 w-1.5 shrink-0 rounded-full"
            style={{ backgroundColor: "var(--chart-line-out)" }}
            aria-hidden="true"
          />
          <span>Out: {displayOutflow}</span>
        </span>
        <span
          data-metric
          className={cn(
            "tabular-nums inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11.5px] font-semibold leading-none",
            masked
              ? "border-border-subtle bg-surface-2 text-foreground-secondary"
              : isNetPositive
                ? "border-status-success-border bg-status-success-bg text-status-success-text"
                : "border-status-danger-border bg-status-danger-bg text-status-danger-text"
          )}
        >
          {masked ? null : isNetPositive ? (
            <TrendingUp
              className="h-3 w-3 shrink-0"
              strokeWidth={1.75}
              aria-hidden="true"
            />
          ) : (
            <TrendingDown
              className="h-3 w-3 shrink-0"
              strokeWidth={1.75}
              aria-hidden="true"
            />
          )}
          <span>Net: {displayNet}</span>
        </span>
      </div>

      {loading ? (
        <div
          className="skeleton-shimmer h-[220px] w-full rounded-xl border border-border-subtle"
          aria-busy="true"
          aria-label="Loading cashflow analytics"
        />
      ) : (
        <div
          className="relative w-full"
          onMouseLeave={() => setActiveIndex(null)}
        >
          <svg
            viewBox={`0 0 ${SVG_WIDTH} ${SVG_HEIGHT}`}
            className="block h-auto w-full select-none overflow-visible"
            role="img"
            aria-label={
              masked
                ? `${title} for ${timeframe}. Balance hidden.`
                : `${title} for ${timeframe}. Total inflow ${totalInflow}, total outflow ${totalOutflow}, net ${netCashflow}.`
            }
          >
            <defs>
              <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="var(--chart-area-top)" />
                <stop offset="100%" stopColor="var(--chart-area-bottom)" />
              </linearGradient>
            </defs>

            {chartModel.yTicks.map((tick) => (
              <g key={tick.value}>
                <line
                  x1={PAD.left}
                  y1={tick.y}
                  x2={SVG_WIDTH - PAD.right}
                  y2={tick.y}
                  stroke="var(--chart-grid)"
                  strokeWidth={1}
                  strokeDasharray={tick.isBaseline ? undefined : "3 3"}
                />
                <text
                  x={PAD.left - 10}
                  y={tick.y + 4}
                  textAnchor="end"
                  fill="var(--text-tertiary)"
                  fontSize="11"
                  style={{ fontVariantNumeric: "tabular-nums" }}
                >
                  {tick.label}
                </text>
              </g>
            ))}

            <path d={chartModel.inflowAreaPath} fill={`url(#${gradientId})`} />

            <path
              d={chartModel.outflowLinePath}
              fill="none"
              stroke="var(--chart-line-out)"
              strokeWidth={1.75}
              strokeDasharray="4 3"
              strokeLinecap="round"
              strokeLinejoin="round"
            />

            <path
              d={chartModel.inflowLinePath}
              fill="none"
              stroke="var(--chart-line-in)"
              strokeWidth={2.25}
              strokeLinecap="round"
              strokeLinejoin="round"
            />

            {activeDatum ? (
              <g aria-hidden="true">
                <line
                  x1={activeDatum.x}
                  y1={PAD.top}
                  x2={activeDatum.x}
                  y2={BASELINE_Y}
                  stroke="var(--border-strong)"
                  strokeWidth={1}
                  strokeDasharray="3 3"
                />
                <circle
                  cx={activeDatum.x}
                  cy={activeDatum.outflowY}
                  r={4}
                  fill="var(--chart-line-out)"
                  stroke="var(--bg-surface-1)"
                  strokeWidth={2}
                />
                <circle
                  cx={activeDatum.x}
                  cy={activeDatum.inflowY}
                  r={4.5}
                  fill="var(--chart-line-in)"
                  stroke="var(--bg-surface-1)"
                  strokeWidth={2}
                />
              </g>
            ) : null}

            {chartModel.xTickIndices.map((idx, pos, arr) => {
              const datum = chartModel.markerCoords[idx];
              if (!datum) return null;
              const anchor =
                arr.length === 1
                  ? "middle"
                  : pos === 0
                    ? "start"
                    : pos === arr.length - 1
                      ? "end"
                      : "middle";
              return (
                <text
                  key={`${datum.point.dateIso ?? datum.point.label}-${idx}`}
                  x={datum.x}
                  y={SVG_HEIGHT - 10}
                  textAnchor={anchor}
                  fill="var(--text-tertiary)"
                  fontSize="11"
                  style={{ fontVariantNumeric: "tabular-nums" }}
                >
                  {datum.point.label}
                </text>
              );
            })}
          </svg>

          {chartModel.hasPoints ? (
            <div
              className="absolute flex"
              style={{
                left: `${plotLeftPct}%`,
                width: `${plotWidthPct}%`,
                top: `${plotTopPct}%`,
                height: `${plotHeightPct}%`,
              }}
            >
              {chartModel.markerCoords.map((datum, idx) => (
                <button
                  key={`${datum.point.dateIso ?? datum.point.label}-hit-${idx}`}
                  type="button"
                  onMouseEnter={() => setActiveIndex(idx)}
                  onFocus={() => setActiveIndex(idx)}
                  onBlur={() => setActiveIndex(null)}
                  onClick={() => setActiveIndex(idx)}
                  aria-label={
                    masked
                      ? `${datum.point.label}: Balance hidden`
                      : `${datum.point.label}: Inflow ${formatCurrency(datum.point.inflow)}, Outflow ${formatCurrency(datum.point.outflow)}, Net ${formatSignedCurrency(datum.point.inflow - datum.point.outflow)}`
                  }
                  className="h-full flex-1 cursor-crosshair bg-transparent focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-brand-interactive focus-visible:shadow-none"
                />
              ))}
            </div>
          ) : (
            <p className="pointer-events-none absolute inset-x-0 top-[42%] text-center text-[12px] text-foreground-tertiary">
              No cashflow activity recorded for this period.
            </p>
          )}

          {activeDatum ? (
            <div
              role="status"
              aria-live="polite"
              className="pointer-events-none absolute top-2 z-10 w-[172px] rounded-xl border border-border-default bg-surface-elevated p-2.5 shadow-popover"
              style={{
                left: `clamp(4px, calc(${tooltipLeftPct}% ${tooltipOnLeft ? "- 184px" : "+ 12px"}), calc(100% - 176px))`,
              }}
            >
              <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-[0.04em] text-foreground-tertiary">
                {activeDatum.point.label}
              </div>
              <div className="flex flex-col gap-1 text-[12px]">
                <div className="flex items-center justify-between gap-4">
                  <span className="inline-flex items-center gap-1.5 text-foreground-secondary">
                    <span
                      className="h-1.5 w-1.5 rounded-full"
                      style={{ backgroundColor: "var(--chart-line-in)" }}
                      aria-hidden="true"
                    />
                    Inflow
                  </span>
                  <span
                    data-metric
                    className="tabular-nums font-medium text-foreground"
                  >
                    {masked ? MASKED_VALUE : formatCurrency(activeDatum.point.inflow)}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-4">
                  <span className="inline-flex items-center gap-1.5 text-foreground-secondary">
                    <span
                      className="h-1.5 w-1.5 rounded-full"
                      style={{ backgroundColor: "var(--chart-line-out)" }}
                      aria-hidden="true"
                    />
                    Outflow
                  </span>
                  <span
                    data-metric
                    className="tabular-nums font-medium text-foreground"
                  >
                    {masked ? MASKED_VALUE : formatCurrency(activeDatum.point.outflow)}
                  </span>
                </div>
                <div className="mt-1 flex items-center justify-between gap-4 border-t border-border-subtle pt-1">
                  <span className="font-medium text-foreground-secondary">
                    Net
                  </span>
                  <span
                    data-metric
                    className={cn(
                      "tabular-nums font-semibold",
                      masked
                        ? "text-foreground"
                        : activeNet >= 0
                          ? "text-status-success-text"
                          : "text-status-danger-text"
                    )}
                  >
                    {masked ? MASKED_VALUE : formatSignedCurrency(activeNet)}
                  </span>
                </div>
              </div>
            </div>
          ) : null}
        </div>
      )}
    </SurfaceCard>
  );
}
