import type { ListingDetailResponse } from "../api/types";
import { budgetDelta, placeByBudget, yForDays } from "../fitGeometry";
import { daysBetween, describeListed, formatPrice } from "../format";
import { FitBackdrop, type PlotMargin } from "./FitBackdrop";

const WIDTH = 320;
const HEIGHT = 210;
const MARGIN: PlotMargin = { top: 24, right: 12, bottom: 30, left: 12 };

function describePosition(price: number, budget: number | null, days: number): string {
  const listed = describeListed(days);
  if (budget === null) return `This home, ${listed}.`;
  const difference = price - budget;
  const gap = difference === 0 ? "on budget" : `${formatPrice(Math.abs(difference))} ${difference > 0 ? "over" : "under"} budget`;
  return `This home against your ${formatPrice(budget)} target: ${gap}, ${listed}.`;
}

/** The same field as the results page, with only this home plotted; a picture, not a control. */
export function MiniFitField({ listing }: { listing: ListingDetailResponse }) {
  const budget = listing.scoreBreakdown.budget === null ? null : listing.targetBudget;
  const days = daysBetween(listing.listedDate, listing.referenceDate);
  const plotWidth = WIDTH - MARGIN.left - MARGIN.right;
  const plotHeight = HEIGHT - MARGIN.top - MARGIN.bottom;
  const delta = budget === null ? null : budgetDelta(listing.price, budget);
  const placement = delta === null ? { x: 0.5, y: yForDays(days), offEdge: null } : placeByBudget(delta, days);
  const cx = MARGIN.left + placement.x * plotWidth;
  const cy = MARGIN.top + placement.y * plotHeight;
  const tone = delta === null ? "none" : delta < 0 ? "under" : delta > 0 ? "over" : "exact";

  return (
    <svg className="mini-field" viewBox={`0 0 ${WIDTH} ${HEIGHT}`} role="img" aria-label={describePosition(listing.price, budget, days)}>
      <FitBackdrop width={WIDTH} height={HEIGHT} margin={MARGIN} budget={budget} />
      {budget === null && <line className="fit-grid" x1={cx} x2={cx} y1={MARGIN.top} y2={MARGIN.top + plotHeight} />}
      <circle className={`fit-dot fit-dot--${tone}`} cx={cx} cy={cy} r={7} />
      {placement.offEdge && (
        <text className="fit-text fit-text--ink fit-text--halo" x={placement.offEdge === "left" ? cx + 12 : cx - 12} y={cy + 4} textAnchor={placement.offEdge === "left" ? "start" : "end"}>
          {placement.offEdge === "left" ? "←" : "→"}
        </text>
      )}
    </svg>
  );
}
