import { contour, FIT_CONTOURS, RECENCY_WINDOW_DAYS } from "../fitGeometry";
import { formatPercent, formatPrice } from "../format";

export interface PlotMargin {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

interface FitBackdropProps {
  width: number;
  height: number;
  margin: PlotMargin;
  /** The target budget; null draws only the frame and the age grid (or the ghost, below). */
  budget: number | null;
  /** With no budget, draw the zone lines and crosshair in faint hairlines, unlabelled, behind a budget prompt. */
  ghost?: boolean;
  /**
   * Homes are drawn over the plot and spill up to 12 px past its edges, so every label sits outside that band:
   * age labels left of the plot (the left margin must hold them), zone and axis labels pushed further out.
   */
  outside?: boolean;
  /** Counts up each time a budget first appears, replaying the crosshair pulse. */
  pulse?: number;
  /** The rendered size of the labels, in px (the `.fit-text` font size), to judge which labels fit. */
  textSize?: number;
}

// Geist Mono advances 0.6 em a character; only used to judge whether labels collide. Neighbouring labels keep
// at least LABEL_GAP px (more than a character) apart, so two never read as one.
const MONO_ADVANCE = 0.6;
const LABEL_GAP = 8;

/** Picks the first set of labels, centred at `xs`, whose neighbours keep LABEL_GAP apart and stay inside `right`. */
function firstFitting(options: string[][], xs: number[], charWidth: number, right: number): string[] {
  const half = (text: string) => (text.length * charWidth) / 2;
  const fits = (labels: string[]) =>
    labels.every((label, index) => (index === 0 || xs[index - 1] + half(labels[index - 1]) + LABEL_GAP <= xs[index] - half(label)) && xs[index] + half(label) <= right);
  return options.find(fits) ?? options[options.length - 1];
}

/**
 * The axes, fit zones and crosshair of a fit field, as SVG children in a
 * `width` x `height` px space. Shared by the full field and the detail page's
 * mini field so both draw the scoring model identically.
 */
export function FitBackdrop({ width, height, margin, budget, ghost = false, outside = false, pulse = 0, textSize = 11 }: FitBackdropProps) {
  const left = margin.left;
  const top = margin.top;
  const plotWidth = Math.max(width - margin.left - margin.right, 1);
  const plotHeight = Math.max(height - margin.top - margin.bottom, 1);
  const px = (x: number) => left + x * plotWidth;
  const py = (y: number) => top + y * plotHeight;
  const charWidth = MONO_ADVANCE * textSize;
  const spill = outside ? 6 : 0;
  const axisY = top + plotHeight + 18 + spill;
  const zoneY = top - 7 - spill;
  // Wide margin: the full age labels; narrow (a phone): the short forms.
  const roomyAges = !outside || left >= 16 + "listed today".length * charWidth;
  const ageLabel = (full: string, short: string) => (roomyAges ? full : short);
  const ageX = outside ? left - 16 : left + 6;
  const ageAnchor = outside ? "end" : "start";
  const ageClass = outside ? "fit-text fit-text--muted" : "fit-text fit-text--muted fit-text--halo";

  // Zone labels sit where each line meets the top edge, above the plot: "80% fit" on each when there is room,
  // then only on the first, then bare percents.
  const zoneTops = FIT_CONTOURS.map((level) => contour(level));
  const percents = FIT_CONTOURS.map((level) => formatPercent(level));
  const zoneLabels = firstFitting(
    [percents.map((text) => `${text} fit`), percents.map((text, index) => (index === 0 ? `${text} fit` : text)), percents],
    zoneTops.map((points) => px(points[points.length - 1].x)),
    charWidth,
    width,
  );
  // The x axis spells out "under budget" / "over budget" when they clear the budget in the middle.
  const budgetLabel = budget === null ? "" : formatPrice(budget);
  const roomyAxis =
    left + 14 * charWidth + LABEL_GAP <= px(0.5) - (budgetLabel.length * charWidth) / 2 &&
    px(0.5) + (budgetLabel.length * charWidth) / 2 + LABEL_GAP <= left + plotWidth - 13 * charWidth;
  // The crosshair's two-line caption, drawn only where it clears the labels down the left edge: "listed today"
  // beside its first line, and "60 days" beside its second unless that grid line is far enough below it.
  const caption = budget === null ? null : ["your target", `${budgetLabel} · listed today`];
  const captionY = [top + 21, top + 21 + Math.round(textSize * 1.1)];
  const clearsLeftLabel = (text: string, label: string) => outside || px(0.5) - (text.length * charWidth) / 2 >= left + 6 + label.length * charWidth + LABEL_GAP;
  const showCaption =
    caption !== null &&
    clearsLeftLabel(caption[0], "listed today") &&
    (py(60 / RECENCY_WINDOW_DAYS) - 4 - captionY[1] >= textSize + 2 || clearsLeftLabel(caption[1], "60 days"));

  return (
    <>
      <rect className="fit-frame" x={left} y={top} width={plotWidth} height={plotHeight} />
      {[60, 120].map((days) => (
        <g key={days}>
          <line className="fit-grid" x1={left} x2={left + plotWidth} y1={py(days / RECENCY_WINDOW_DAYS)} y2={py(days / RECENCY_WINDOW_DAYS)} />
          {!ghost && (
            <text className={ageClass} x={ageX} y={py(days / RECENCY_WINDOW_DAYS) + (outside ? 4 : -4)} textAnchor={ageAnchor}>
              {ageLabel(`${days} days`, `${days}d`)}
            </text>
          )}
        </g>
      ))}
      {!ghost && (
        <>
          <text className={ageClass} x={ageX} y={top + (outside ? 4 : 13)} textAnchor={ageAnchor}>
            {ageLabel("listed today", "today")}
          </text>
          <text className={ageClass} x={ageX} y={top + plotHeight + (outside ? 4 : -6)} textAnchor={ageAnchor}>
            {ageLabel("180+ days", "180d+")}
          </text>
        </>
      )}

      {budget !== null ? (
        <>
          {FIT_CONTOURS.map((level, index) => {
            const points = zoneTops[index];
            const label = zoneLabels[index];
            return (
              <g key={level}>
                <polyline className="fit-zone" points={points.map((p) => `${px(p.x).toFixed(1)},${py(p.y).toFixed(1)}`).join(" ")} />
                <text className="fit-text fit-text--muted" x={px(points[points.length - 1].x)} y={zoneY} textAnchor="middle">
                  {label}
                </text>
              </g>
            );
          })}
          <line className="fit-target" x1={px(0.5)} x2={px(0.5)} y1={top} y2={top + plotHeight} />
          <line className="fit-target" x1={left} x2={left + plotWidth} y1={top} y2={top} />
          <circle className="fit-target-ring" cx={px(0.5)} cy={top} r={6} />
          {pulse > 0 && <circle key={pulse} className="fit-target-pulse" cx={px(0.5)} cy={top} r={6} />}
          {showCaption &&
            caption.map((line, index) => (
              <text key={index} className="fit-text fit-text--target fit-text--halo" x={px(0.5)} y={captionY[index]} textAnchor="middle">
                {line}
              </text>
            ))}
          <text className="fit-text fit-text--under" x={left} y={axisY}>
            {roomyAxis ? "← under budget" : "← under"}
          </text>
          <text className="fit-text fit-text--ink" x={px(0.5)} y={axisY} textAnchor="middle">
            {budgetLabel}
          </text>
          <text className="fit-text fit-text--over" x={left + plotWidth} y={axisY} textAnchor="end">
            {roomyAxis ? "over budget →" : "over →"}
          </text>
        </>
      ) : (
        ghost && (
          <>
            {FIT_CONTOURS.map((level, index) => (
              <polyline key={level} className="fit-ghost" points={zoneTops[index].map((p) => `${px(p.x).toFixed(1)},${py(p.y).toFixed(1)}`).join(" ")} />
            ))}
            <line className="fit-ghost" x1={px(0.5)} x2={px(0.5)} y1={top} y2={top + plotHeight} />
            <line className="fit-ghost" x1={left} x2={left + plotWidth} y1={top} y2={top} />
          </>
        )
      )}
    </>
  );
}
