import { contour, FIT_CONTOURS, RECENCY_WINDOW_DAYS } from "../fitGeometry";
import { formatPercent, formatPrice } from "../format";

export interface PlotMargin {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export interface PriceTick {
  x: number;
  label: string;
}

interface FitBackdropProps {
  width: number;
  height: number;
  margin: PlotMargin;
  /** The target budget; null draws the no-budget plot (price ticks instead of zones and crosshair). */
  budget: number | null;
  /** No-budget x axis: the cheapest and dearest home's position and price. */
  priceTicks?: PriceTick[];
  /** Counts up each time a budget first appears, replaying the crosshair pulse. */
  pulse?: number;
}

/**
 * The axes, fit zones and crosshair of a fit field, as SVG children in a
 * `width` x `height` px space. Shared by the full field and the detail page's
 * mini field so both draw the scoring model identically.
 */
export function FitBackdrop({ width, height, margin, budget, priceTicks = [], pulse = 0 }: FitBackdropProps) {
  const left = margin.left;
  const top = margin.top;
  const plotWidth = Math.max(width - margin.left - margin.right, 1);
  const plotHeight = Math.max(height - margin.top - margin.bottom, 1);
  const px = (x: number) => left + x * plotWidth;
  const py = (y: number) => top + y * plotHeight;
  const axisY = top + plotHeight + 18;

  return (
    <>
      <rect className="fit-frame" x={left} y={top} width={plotWidth} height={plotHeight} />
      {[60, 120].map((days) => (
        <g key={days}>
          <line className="fit-grid" x1={left} x2={left + plotWidth} y1={py(days / RECENCY_WINDOW_DAYS)} y2={py(days / RECENCY_WINDOW_DAYS)} />
          <text className="fit-text fit-text--muted fit-text--halo" x={left + 6} y={py(days / RECENCY_WINDOW_DAYS) - 4}>
            {days} days
          </text>
        </g>
      ))}
      <text className="fit-text fit-text--muted fit-text--halo" x={left + 6} y={top + 13}>
        listed today
      </text>
      <text className="fit-text fit-text--muted fit-text--halo" x={left + 6} y={top + plotHeight - 6}>
        180+ days
      </text>

      {budget !== null ? (
        <>
          {FIT_CONTOURS.map((level, index) => {
            const points = contour(level);
            // Labelled where the line meets the top edge, above the plot; a phone keeps only the outermost "fit".
            const label = plotWidth >= 480 || index === 0 ? `${formatPercent(level)} fit` : formatPercent(level);
            return (
              <g key={level}>
                <polyline className="fit-zone" points={points.map((p) => `${px(p.x).toFixed(1)},${py(p.y).toFixed(1)}`).join(" ")} />
                <text className="fit-text fit-text--muted" x={px(points[points.length - 1].x)} y={top - 7} textAnchor="middle">
                  {label}
                </text>
              </g>
            );
          })}
          <line className="fit-target" x1={px(0.5)} x2={px(0.5)} y1={top} y2={top + plotHeight} />
          <line className="fit-target" x1={left} x2={left + plotWidth} y1={top} y2={top} />
          <circle className="fit-target-ring" cx={px(0.5)} cy={top} r={6} />
          {pulse > 0 && <circle key={pulse} className="fit-target-pulse" cx={px(0.5)} cy={top} r={6} />}
          <text className="fit-text fit-text--target fit-text--halo" x={px(0.5)} y={top + 21} textAnchor="middle">
            your target
          </text>
          <text className="fit-text fit-text--target fit-text--halo" x={px(0.5)} y={top + 33} textAnchor="middle">
            {formatPrice(budget)} · listed today
          </text>
          <text className="fit-text fit-text--under" x={left} y={axisY}>
            ← under budget
          </text>
          <text className="fit-text fit-text--ink" x={px(0.5)} y={axisY} textAnchor="middle">
            {formatPrice(budget)}
          </text>
          <text className="fit-text fit-text--over" x={left + plotWidth} y={axisY} textAnchor="end">
            over budget →
          </text>
        </>
      ) : (
        priceTicks.map((tick, index) => (
          <g key={index}>
            <line className="fit-grid" x1={px(tick.x)} x2={px(tick.x)} y1={top + plotHeight} y2={top + plotHeight + 5} />
            <text
              className="fit-text fit-text--ink"
              x={px(tick.x)}
              y={axisY}
              textAnchor={priceTicks.length === 1 ? "middle" : index === 0 ? "start" : "end"}
            >
              {tick.label}
            </text>
          </g>
        ))
      )}
    </>
  );
}
