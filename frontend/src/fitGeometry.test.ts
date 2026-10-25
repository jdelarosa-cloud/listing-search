import { describe, expect, it } from "vitest";

import {
  budgetDelta,
  contour,
  contourApexDays,
  CONTOUR_SLOPE,
  fitAt,
  NUDGE_DISTANCE,
  NUDGE_LIMIT,
  nudgeOverlaps,
  placeByBudget,
  priceScale,
  xForPrice,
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

describe("without a budget", () => {
  it("scales absolute price across the results, padded 5 % of the span each side", () => {
    const scale = priceScale([450000, 525000, 550000]);
    expect(scale.low).toBeCloseTo(450000 - 5000, 6);
    expect(scale.high).toBeCloseTo(550000 + 5000, 6);
    expect(xForPrice(450000, scale)).toBeCloseTo(5 / 110, 10);
    expect(xForPrice(550000, scale)).toBeCloseTo(105 / 110, 10);
  });

  it("centres a lone price", () => {
    expect(xForPrice(450000, priceScale([450000]))).toBe(0.5);
  });
});

describe("overlap nudging", () => {
  const near = [
    { key: "MLS_B:B8", x: 0.552, y: 0.3 },
    { key: "MLS_A:A2", x: 0.55, y: 0.2833 },
  ];

  function gap(nudges: ReturnType<typeof nudgeOverlaps>, width: number, height: number) {
    const [b, a] = near.map((home) => {
      const offset = nudges.get(home.key)!;
      return { x: home.x * width + offset.dx, y: home.y * height + offset.dy };
    });
    return Math.hypot(a.x - b.x, a.y - b.y);
  }

  it("pushes homes closer than 16 px apart, and leaves distant ones alone", () => {
    const nudges = nudgeOverlaps([...near, { key: "MLS_A:A1", x: 0.2, y: 0.5 }], 600, 400);
    expect(gap(nudges, 600, 400)).toBeGreaterThanOrEqual(NUDGE_DISTANCE - 1e-6);
    expect(nudges.get("MLS_A:A1")).toEqual({ dx: 0, dy: 0 });
  });

  it("gives the same answer whatever order the homes arrive in", () => {
    const forward = nudgeOverlaps(near, 600, 400);
    const backward = nudgeOverlaps([...near].reverse(), 600, 400);
    expect([...forward.entries()].sort()).toEqual([...backward.entries()].sort());
  });

  it("never moves a home more than 12 px, even in a pile of identical positions", () => {
    const pile = Array.from({ length: 6 }, (_, index) => ({ key: `MLS_A:${index}`, x: 0.5, y: 0.5 }));
    for (const offset of nudgeOverlaps(pile, 600, 400).values()) {
      expect(Math.hypot(offset.dx, offset.dy)).toBeLessThanOrEqual(NUDGE_LIMIT + 1e-9);
    }
  });

  it("separates exact twins along x", () => {
    const twins = nudgeOverlaps(
      [
        { key: "a", x: 0.5, y: 0.5 },
        { key: "b", x: 0.5, y: 0.5 },
      ],
      600,
      400,
    );
    expect(twins.get("a")!.dx).toBeLessThan(0);
    expect(twins.get("b")!.dx).toBeGreaterThan(0);
    expect(twins.get("a")!.dy).toBe(0);
  });
});
