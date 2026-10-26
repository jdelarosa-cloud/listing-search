import { describe, expect, it } from "vitest";

import {
  budgetDelta,
  contour,
  contourApexDays,
  CONTOUR_SLOPE,
  fitAt,
  placeByBudget,
} from "./fitGeometry";
import { daysBetween } from "./format";

describe("placing a home", () => {
  it("puts A2 (+5 %, 51 days) just right of centre and 51/180 of the way down", () => {
    const delta = budgetDelta(525000, 500000);
    const days = daysBetween("2026-09-02", "2026-10-23");
    expect(delta).toBeCloseTo(0.05, 10);
    expect(days).toBe(51);
    const placement = placeByBudget(delta, days);
    expect(placement.x).toBeCloseTo(0.55, 10);
    expect(placement.y).toBeCloseTo(51 / 180, 10);
    expect(placement.offEdge).toBeNull();
  });

  it("puts a home priced at the budget, listed today, at the crosshair (centre, top)", () => {
    expect(placeByBudget(0, 0)).toEqual({ x: 0.5, y: 0, offEdge: null });
  });

  it("clamps at +/-50 % with an outward arrow flag, and at 180 days without one", () => {
    expect(placeByBudget(0.8, 10)).toMatchObject({ x: 1, offEdge: "right" });
    expect(placeByBudget(-0.8, 10)).toMatchObject({ x: 0, offEdge: "left" });
    expect(placeByBudget(0.5, 10)).toMatchObject({ x: 1, offEdge: null });
    expect(placeByBudget(0, 400)).toMatchObject({ y: 1, offEdge: null });
  });

  it("agrees with the backend's score at the same point (A2 scores 0.845 on 2026-10-23)", () => {
    expect(fitAt(0.05, 51)).toBeCloseTo(0.9 * 0.7 + (1 - 51 / 180) * 0.3, 10);
    expect(fitAt(0.05, 51)).toBeCloseTo(0.845, 3);
  });
});

describe("fit zones", () => {
  it("uses the 600 / 840 line of fit = 1 - 1.4|d| - days/600", () => {
    expect(CONTOUR_SLOPE).toBeCloseTo(840, 10);
    expect(contourApexDays(0.8)).toBeCloseTo(120, 10);
    expect(contourApexDays(0.6)).toBeCloseTo(240, 10);
    expect(contourApexDays(0.4)).toBeCloseTo(360, 10);
  });

  it("draws the 80 % zone as a V from the top edge at |d| = 14.3 % down to 120 days at the centre line", () => {
    const [leftTop, apex, rightTop] = contour(0.8);
    expect(leftTop.x).toBeCloseTo(0.5 - 120 / 840, 10);
    expect(leftTop.y).toBe(0);
    expect(apex.x).toBeCloseTo(0.5, 10);
    expect(apex.y).toBeCloseTo(120 / 180, 10);
    expect(rightTop.x).toBeCloseTo(0.5 + 120 / 840, 10);
    expect(rightTop.y).toBe(0);
  });

  it("clips the 60 % and 40 % zones at the bottom edge (180 days)", () => {
    const sixty = contour(0.6);
    expect(sixty).toHaveLength(4);
    expect(sixty[0].y).toBe(0);
    expect(sixty[0].x).toBeCloseTo(0.5 - 240 / 840, 10);
    expect(sixty[1].x).toBeCloseTo(0.5 - 60 / 840, 10);
    expect(sixty[1].y).toBe(1);
    expect(sixty[2].y).toBe(1);

    const forty = contour(0.4);
    expect(forty[0].x).toBeCloseTo(0.5 - 360 / 840, 10);
    expect(forty[1].x).toBeCloseTo(0.5 - 180 / 840, 10);
  });

  it("is symmetric about the budget line and every point scores exactly the zone's fit (where it is inside the window)", () => {
    for (const level of [0.8, 0.6, 0.4]) {
      const points = contour(level);
      for (const point of points) {
        const mirror = points.find((other) => Math.abs(other.x - (1 - point.x)) < 1e-9 && other.y === point.y);
        expect(mirror).toBeDefined();
        if (point.y < 1 || level === 0.8) expect(fitAt(point.x - 0.5, point.y * 180)).toBeCloseTo(level, 9);
      }
    }
  });
});
