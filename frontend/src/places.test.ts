import { describe, expect, it } from "vitest";

import { currentPlace, currentPlaceStart, replaceCurrentPlace } from "./places";
import splits from "./placeSplits.fixture.json";

describe("currentPlace", () => {
  it.each([
    ["", ""],
    ["Reston", "Reston"],
    ["  Reston  ", "Reston"],
    ["Reston or Vi", "Vi"],
    ["Reston OR Vi", "Vi"],
    ["Reston Or Vi", "Vi"],
    ["Reston; Vi", "Vi"],
    ["Reston | Vi", "Vi"],
    ["Reston;", ""],
    ["Reston or ", ""],
    ["Orlando", "Orlando"],
    ["Oregon", "Oregon"],
    ["Reston, Vienna", "Reston, Vienna"],
    ["a or b; c | d or e", "e"],
    ["Fort Worth or", ""],
    ["or", "or"],
    ["OR", "OR"],
    ["  Or  ", "Or"],
    ["Springfield, OR", "Springfield, OR"],
    ["Springfield,or", "Springfield,or"],
    ["Reston, OR, USA", "Reston, OR, USA"],
    ["Reston, OR; Vi", "Vi"],
    ["Reston, OR | Vi", "Vi"],
    ["Reston, or Vienna", "Vienna"],
    ["Reston, OR or Vi", "Vi"],
    ["Reston or", ""],
    ["Reston ; OR", "OR"],
    ["Portland, OR or Seattle, WA", "Seattle, WA"],
    ["OR, USA", "OR, USA"],
    ["or Reston", "Reston"],
    ["door Reston", "door Reston"],
  ])("%j is typing %j", (value, expected) => {
    expect(currentPlace(value)).toBe(expected);
  });
});

describe("currentPlace agrees with the backend's splitting (shared fixture)", () => {
  it.each((splits as unknown as { cases: [string, string][] }).cases)("%j is typing %j", (value, expected) => {
    expect(currentPlace(value)).toBe(expected);
  });
});

describe("replaceCurrentPlace", () => {
  it.each([
    ["Reston or Vi", "Vienna, VA", "Reston or Vienna, VA"],
    ["Vi", "Vienna, VA", "Vienna, VA"],
    ["Reston;Vi", "Vienna, VA", "Reston;Vienna, VA"],
    ["Reston |   Vi", "Vienna, VA", "Reston |   Vienna, VA"],
    ["Reston or ", "22180", "Reston or 22180"],
  ])("%j with %j gives %j", (value, pick, expected) => {
    expect(replaceCurrentPlace(value, pick)).toBe(expected);
  });
});

// Each step at most 25% bigger than the last (2 characters apart up to 24), so a backtracking regression fails at the
// first slow step, even on an engine many times faster than Node, before a later step can take seconds.
const STEPS = [
  8, 10, 12, 14, 16, 18, 20, 22, 24, 28, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 200, 250, 320, 400, 500, 640, 800,
  1_000, 1_250, 1_600, 2_000, 2_500, 3_200, 4_000,
];
const BUDGET_MS = 50;

/** Grows the input step by step so a backtracking regression fails at the first slow step instead of hanging. */
describe("currentPlaceStart speed", () => {
  it.each<[string, (n: number) => string]>([
    ["spaces", (n) => " ".repeat(n)],
    ["alternating or", (n) => " or".repeat(n)],
    ["only o and r", (n) => "or".repeat(n)],
    ["separators", (n) => ";|".repeat(n)],
    ["letters then or", (n) => `${"a".repeat(n)} or`],
    ["or between commas", (n) => ", or".repeat(n)],
    ["or then spaces", (n) => `or${" ".repeat(n)}x`],
  ])("stays fast on %s", (_name, make) => {
    for (const size of STEPS) {
      const text = make(size);
      const start = performance.now();
      currentPlace(text);
      replaceCurrentPlace(text, "x");
      const elapsed = performance.now() - start;
      expect(elapsed, `${size} repeats took ${elapsed.toFixed(0)} ms`).toBeLessThan(BUDGET_MS);
    }
  });

  it("fails at the first slow call when a regex backtracks", () => {
    const bad = /(?:\s*,?\s*)*;x/;
    const started = performance.now();
    let failedAt = 0;
    for (const size of STEPS) {
      const before = performance.now();
      bad.test(" ".repeat(size - 1) + "x");
      if (performance.now() - before >= BUDGET_MS) {
        failedAt = size;
        break;
      }
    }
    expect(failedAt).toBeGreaterThan(0);
    expect(performance.now() - started).toBeLessThan(1_000);
  });

  it("returns the index just after the last separator", () => {
    expect(currentPlaceStart("a or b")).toBe(4);
    expect(currentPlaceStart("Reston; Vi")).toBe(7);
    expect(currentPlaceStart("Portland, OR or Se")).toBe(15);
    expect(currentPlaceStart("Springfield, OR")).toBe(0);
  });
});
