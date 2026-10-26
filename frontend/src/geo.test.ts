import { describe, expect, it } from "vitest";

import { distanceMiles, formatMiles } from "./geo";

describe("distanceMiles", () => {
  it("is 0 for the same point", () => {
    expect(distanceMiles({ latitude: 38.7791, longitude: -77.1901 }, { latitude: 38.7791, longitude: -77.1901 })).toBe(0);
  });

  it("is about 0.69 mi per 0.01° of latitude at the equator", () => {
    expect(distanceMiles({ latitude: 0, longitude: 0 }, { latitude: 0.01, longitude: 0 })).toBeCloseTo(0.691, 3);
    expect(distanceMiles({ latitude: 0, longitude: 0 }, { latitude: 0, longitude: 0.01 })).toBeCloseTo(0.691, 3);
  });

  it("is symmetric", () => {
    const springfield = { latitude: 38.7791, longitude: -77.1901 };
    const reston = { latitude: 38.9586, longitude: -77.357 };
    expect(distanceMiles(springfield, reston)).toBe(distanceMiles(reston, springfield));
    expect(distanceMiles(springfield, reston)).toBeCloseTo(15.3, 1);
  });
});

describe("formatMiles", () => {
  it.each([
    [3.24, "3.2 mi"],
    [3.25, "3.3 mi"],
    [12, "12.0 mi"],
    [1234.56, "1,234.6 mi"],
    [0.1, "0.1 mi"],
    [0.04, "0.1 mi"],
    [0, "0.1 mi"],
  ])("shows %d miles as %j", (distance, text) => {
    expect(formatMiles(distance)).toBe(text);
  });
});
