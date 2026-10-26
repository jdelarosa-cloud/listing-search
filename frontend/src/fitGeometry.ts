// These mirror backend/app/scoring.py; the picture is only honest while they agree.
export const BUDGET_TOLERANCE = 0.5;
export const RECENCY_WINDOW_DAYS = 180;
export const BUDGET_WEIGHT = 0.7;
export const RECENCY_WEIGHT = 0.3;

/** Fit levels drawn as contours. */
export const FIT_CONTOURS = [0.8, 0.6, 0.4] as const;

/** Days of age that cost as much fit as one unit of |Δ| does: 840. */
export const CONTOUR_SLOPE = BUDGET_WEIGHT / BUDGET_TOLERANCE / (RECENCY_WEIGHT / RECENCY_WINDOW_DAYS);

/** A position as fractions of the plot: x from the left edge, y from the top (0 days). */
export interface Point {
  x: number;
  y: number;
}

type EdgeSide = "left" | "right";

interface Placement extends Point {
  /** Set when the home lies beyond the budget tolerance and is drawn on that edge. */
  offEdge: EdgeSide | null;
}

/** (price - budget) / budget: the signed distance the budget score is measured by. */
export function budgetDelta(price: number, budget: number): number {
  return (price - budget) / budget;
}

function clamp(value: number, low: number, high: number): number {
  return Math.min(Math.max(value, low), high);
}

export function yForDays(days: number): number {
  return clamp(days, 0, RECENCY_WINDOW_DAYS) / RECENCY_WINDOW_DAYS;
}

function xForDelta(delta: number): number {
  return (clamp(delta, -BUDGET_TOLERANCE, BUDGET_TOLERANCE) + BUDGET_TOLERANCE) / (2 * BUDGET_TOLERANCE);
}

/** Where a home sits against a budget: Δ and days to x / y, clamped to the plot. */
export function placeByBudget(delta: number, days: number): Placement {
  const offEdge: EdgeSide | null = delta < -BUDGET_TOLERANCE ? "left" : delta > BUDGET_TOLERANCE ? "right" : null;
  return { x: xForDelta(delta), y: yForDays(days), offEdge };
}

/** fit = 0.7·max(0, 1 − |Δ|/0.5) + 0.3·max(0, 1 − days/180), as the backend computes it. */
export function fitAt(delta: number, days: number): number {
  const budget = Math.max(0, 1 - Math.abs(delta) / BUDGET_TOLERANCE);
  const recency = Math.max(0, 1 - days / RECENCY_WINDOW_DAYS);
  return BUDGET_WEIGHT * budget + RECENCY_WEIGHT * recency;
}

/** The age, in days, at which a home priced exactly at the budget falls to fit `level`: 600·(1 − level). */
export function contourApexDays(level: number): number {
  return RECENCY_WINDOW_DAYS / RECENCY_WEIGHT * (1 - level);
}

/**
 * The line where fit equals `level`, as a polyline from the left edge to the
 * right. With fit = 1 − 1.4·|Δ| − days/600 it is days = 600·(1 − level) − 840·|Δ|,
 * clipped to 0..180 days and to the ±50 % domain.
 */
export function contour(level: number): Point[] {
  const apexDays = contourApexDays(level);
  const topDelta = Math.min(apexDays / CONTOUR_SLOPE, BUDGET_TOLERANCE);
  const topDays = apexDays - CONTOUR_SLOPE * topDelta; // 0 unless the x domain cut the line short
  const bottomDelta = apexDays > RECENCY_WINDOW_DAYS ? (apexDays - RECENCY_WINDOW_DAYS) / CONTOUR_SLOPE : 0;
  const lowestDays = Math.min(apexDays, RECENCY_WINDOW_DAYS);
  const right: Point[] = [
    { x: xForDelta(bottomDelta), y: yForDays(lowestDays) },
    { x: xForDelta(topDelta), y: yForDays(Math.max(0, topDays)) },
  ];
  const left = right.map((point) => ({ x: 1 - point.x, y: point.y })).reverse();
  const points = [...left, ...right];
  return points.filter((point, index) => index === 0 || point.x !== points[index - 1].x || point.y !== points[index - 1].y);
}
