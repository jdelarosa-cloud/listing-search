import { describe, expect, it } from "vitest";

import {
  addressInitials,
  daysBetween,
  describePreviousHomes,
  describeFacts,
  describeFit,
  describeListed,
  describePriceRise,
  describeReason,
  describeSources,
  formatCompactMoney,
  formatDate,
  formatMoneyText,
  formatPercent,
  formatPricePerSqft,
  mapEmbedUrl,
  mapUrl,
  normalizeMoney,
  parsePositiveBudget,
  photoAlt,
  plural,
  priceCut,
} from "./format";

describe("budget text", () => {
  it.each([
    ["500000", 500000],
    [" 500000 ", 500000],
    ["+500000", 500000],
    ["450000.50", 450000.5],
    [".5", 0.5],
    ["60k", 60000],
    ["$500,000", 500000],
    ["5.", 5],
  ])("reads %j, a plain decimal above zero, as %d", (text, value) => {
    expect(parsePositiveBudget(text)).toBe(value);
  });

  // Number() reads 1e5 as 100000 and 0x10 as 16, but the API's plain-decimal rule rejects both.
  it.each(["1e5", "0x10", "0b11", "Infinity", "1_000", "500 000", "0", "0.0", "-5", "+0", "abc", "", "   ", "."])("reads %j as no budget", (text) => {
    expect(parsePositiveBudget(text)).toBeNull();
  });

  it("reads a plain decimal too long for a double (the API's 'must be a finite number') as no budget", () => {
    expect(parsePositiveBudget("9".repeat(400))).toBeNull();
  });
});

describe("format helpers", () => {
  it.each([
    ["456 Oak Ave", "OA"],
    ["123 Main St, Apt 4B", "MS"],
    ["42 Willow Way", "WW"],
    ["1600", "1"],
  ])("takes the initials of %j", (address, initials) => {
    expect(addressInitials(address)).toBe(initials);
  });

  it("formats calendar dates without shifting them into the local time zone", () => {
    expect(formatDate("2026-09-02")).toBe("Sep 2, 2026");
  });

  it("counts whole days and treats a future date as today", () => {
    expect(daysBetween("2026-09-02", "2026-10-23")).toBe(51);
    expect(daysBetween("2026-10-30", "2026-10-23")).toBe(0);
  });

  it("builds photo alt text from the caption and address", () => {
    expect(photoAlt("Exterior", { address: "456 Oak Ave", city: "Springfield" })).toBe("Exterior of 456 Oak Ave, Springfield");
  });

  it("puts the coordinates in the map link", () => {
    expect(mapUrl(38.7791, -77.1901)).toBe("https://www.openstreetmap.org/?mlat=38.7791&mlon=-77.1901#map=17/38.7791/-77.1901");
  });

  it("builds the OpenStreetMap embed URL with a street-level bbox and marker", () => {
    expect(mapEmbedUrl(38.7791, -77.1901)).toBe(
      "https://www.openstreetmap.org/export/embed.html?bbox=-77.194600%2C38.776600%2C-77.185600%2C38.781600&layer=mapnik&marker=38.779100%2C-77.190100",
    );
    expect(mapEmbedUrl(-33.8688, 151.2093)).toBe(
      "https://www.openstreetmap.org/export/embed.html?bbox=151.204800%2C-33.871300%2C151.213800%2C-33.866300&layer=mapnik&marker=-33.868800%2C151.209300",
    );
  });

  it("shows a score as a whole percent", () => {
    expect([formatPercent(0.845), formatPercent(1), formatPercent(0)]).toEqual(["85%", "100%", "0%"]);
  });

  // Math.round works on score * 100 in floating point: 0.005 * 100 is exactly 0.5 and
  // rounds up, 0.995 * 100 is exactly 99.5 and rounds up, but 0.145 * 100 is
  // 14.499999999999998, so it rounds down to 14%. Pinned so a change shows up here.
  it.each([
    [0.005, "1%"],
    [0.995, "100%"],
    [0.145, "14%"],
  ])("rounds the percent at the edge %f to %s", (score, percent) => {
    expect(formatPercent(score)).toBe(percent);
  });

  it("keeps the exact score and breakdown for the badge tooltip", () => {
    expect(describeFit(0.845, { budget: 0.9, recency: 0.7166666666666667 })).toBe("Fit 0.845: budget 0.900, recency 0.717");
    expect(describeFit(0.7, { budget: null, recency: 0.7 })).toBe("Fit 0.700: budget n/a (no target budget), recency 0.700");
  });

  it("gives the price per square foot in whole dollars, or nothing without a size", () => {
    expect(formatPricePerSqft(525000, 1450)).toBe("$362/sq ft");
    // 469.41… rounds down.
    expect(formatPricePerSqft(399000, 850)).toBe("$469/sq ft");
    expect(formatPricePerSqft(525000, 0)).toBeNull();
  });

  it("formats typed money as a price only when it is a plain number", () => {
    expect([formatMoneyText("500000"), formatMoneyText(" 400000 "), formatMoneyText("abc"), formatMoneyText("1e5")]).toEqual([
      "$500,000",
      "$400,000",
      "abc",
      "1e5",
    ]);
  });

  it("pluralises counts", () => {
    expect([plural(1, "bed", "beds"), plural(3, "bed", "beds"), plural(1.5, "bath", "baths")]).toEqual(["1 bed", "3 beds", "1.5 baths"]);
  });
});

describe("result row text", () => {
  it.each([
    [25_000, "$25k"],
    [-50_000, "$50k"],
    [27_500, "$28k"],
    [800, "$800"],
    [1_200_000, "$1.2M"],
    [2_000_000, "$2M"],
    [999_499, "$999k"],
    [999_500, "$1M"],
    [999_999, "$1M"],
    [999.4, "$999"],
    [999.5, "$1k"],
  ])("abbreviates a price gap of %d as %s", (amount, expected) => {
    expect(formatCompactMoney(amount)).toBe(expected);
  });

  it.each([
    [0, "listed today"],
    [1, "listed 1 day ago"],
    [51, "listed 51 days ago"],
  ])("describes %d days since listing as '%s'", (days, expected) => {
    expect(describeListed(days)).toBe(expected);
  });

  it("describes a price over, under and exactly at the budget, and the age alone without one", () => {
    expect(describeReason(525000, "2026-09-02", "2026-10-25", 500000)).toEqual({ text: "$25k over · listed 53 days ago", tone: "over" });
    expect(describeReason(450000, "2026-10-25", "2026-10-25", 500000)).toEqual({ text: "$50k under · listed today", tone: "under" });
    expect(describeReason(500000, "2026-10-24", "2026-10-25", 500000)).toEqual({ text: "on budget · listed 1 day ago", tone: "exact" });
    expect(describeReason(500000, "2026-09-02", "2026-10-25", null)).toEqual({ text: "listed 53 days ago", tone: "none" });
  });

  it("joins the facts of a row, leaving out the price per square foot when the size is unknown", () => {
    expect(describeFacts({ bedrooms: 3, bathrooms: 2, sqft: 1450, price: 525000 })).toBe("3 bd · 2 ba · 1,450 sq ft · $362/sq ft");
    expect(describeFacts({ bedrooms: 1, bathrooms: 1.5, sqft: 0, price: 525000 })).toBe("1 bd · 1.5 ba · 0 sq ft");
  });

  it("says how many homes kept from the previous search are shown, and which, never passing a page off as every match", () => {
    expect(describePreviousHomes(4, 1, 4)).toBe("Showing the 4 homes from your previous search");
    expect(describePreviousHomes(1, 1, 1)).toBe("Showing the 1 home from your previous search");
    expect(describePreviousHomes(10, 11, 25)).toBe("Showing the 10 homes from your previous search, ranked 11–20 of 25");
    expect(describePreviousHomes(5, 1196, 1200)).toBe("Showing the 5 homes from your previous search, ranked 1,196–1,200 of 1,200");
    expect(describePreviousHomes(1, 11, 11)).toBe("Showing the 1 home from your previous search, ranked 11 of 11");
  });
});

describe("normalizeMoney", () => {
  it.each([
    ["60k", "60000"],
    ["$60k", "60000"],
    ["60,000", "60000"],
    ["$60,000", "60000"],
    ["0.06m", "60000"],
    ["1.2m", "1200000"],
    ["0.1k", "100"],
    ["1.2345k", "1234.5"],
    ["12.5m", "12500000"],
    ["1.50k", "1500"],
    ["060k", "60000"],
    ["1,250,000.75", "1250000.75"],
    ["450000.50", "450000.5"],
    [".5k", "500"],
    ["5.", "5"],
    ["500000", "500000"],
    [" $ 60 K ", "60000"],
    ["60M", "60000000"],
    ["-5k", "-5000"],
    ["$-5k", "-5000"],
    ["-$5k", "-5000"],
    ["+5k", "+5000"],
    ["", ""],
    ["   ", ""],
  ])("reads %j as %j", (text, expected) => {
    expect(normalizeMoney(text)).toBe(expected);
  });

  it.each(["abc", "60kk", "k", "1e5", "0x10", "60,0", "1,2k", "1,0000", "60 thousand", "$", "--5", "-$-5", "5k5", "$$5"])(
    "leaves %j for the API to reject",
    (text) => {
      expect(normalizeMoney(text)).toBe(text);
    },
  );

  it("stays fast on a sign followed by a long run of spaces", () => {
    // Vitest cannot interrupt a synchronous test, so the input grows step by step and the first step over budget
    // fails: a backtracking regression is caught at a small size instead of hanging on the largest.
    const shapes: ((spaces: string) => [string, string])[] = [
      (s) => [`-${s}x`, `-${s}x`],
      (s) => [`+${s}5k`, "+5000"],
      (s) => [`-$${s}-${s}x`, `-$${s}-${s}x`],
    ];
    shapes.forEach((shape, index) => {
      for (const size of [250, 500, 1_000, 2_000, 4_000]) {
        const [text, expected] = shape(" ".repeat(size));
        const start = performance.now();
        const result = normalizeMoney(text);
        const elapsed = performance.now() - start;
        expect(elapsed, `shape ${index} with ${size} spaces took ${elapsed.toFixed(0)} ms`).toBeLessThan(50);
        expect(result).toBe(expected);
      }
    });
  });

  it("trims text it does not recognise", () => {
    expect(normalizeMoney("  abc ")).toBe("abc");
  });

  it.each(["60k", "$1.2m", "1,250,000.75", "abc", "-5k", ""])("is idempotent for %j", (text) => {
    expect(normalizeMoney(normalizeMoney(text))).toBe(normalizeMoney(text));
  });

  it("feeds the budget and the display text", () => {
    expect(parsePositiveBudget("60k")).toBe(60000);
    expect(parsePositiveBudget("abc")).toBeNull();
    expect(formatMoneyText("60k")).toBe("$60,000");
    expect(formatMoneyText("abc")).toBe("abc");
  });
});

describe("describeSources", () => {
  const base = { source: "MLS_A", alsoListed: [{ key: "MLS_B:B9", source: "MLS_B", id: "B9", price: 399500, listedDate: "2026-08-25" }] };

  it("is null for a home on one feed, so it reads as before", () => {
    expect(describeSources({ ...base, alsoListed: [] })).toBeNull();
  });

  it("names the feeds only (a price cut is shown apart from it)", () => {
    expect(describeSources(base)).toBe("On MLS_A and MLS_B");
  });

  it("lists three feeds with the listing's own first", () => {
    const alsoListed = [...base.alsoListed, { key: "MLS_C:C1", source: "MLS_C", id: "C1", price: 400000, listedDate: "2026-08-20" }];
    expect(describeSources({ ...base, alsoListed })).toBe("On MLS_A, MLS_B and MLS_C");
  });
});

describe("priceCut", () => {
  it("gives the amount off and the old price after a fall", () => {
    expect(priceCut({ price: 399000, priceChange: -500 })).toEqual({ off: 500, was: 399500 });
  });

  it.each([
    ["a rise", 5000],
    ["no change", 0],
    ["no earlier record", null],
  ])("is null for %s", (_name, priceChange) => {
    expect(priceCut({ price: 470000, priceChange })).toBeNull();
  });
});

describe("describePriceRise", () => {
  it("gives the rise and the old price", () => {
    expect(describePriceRise({ price: 470000, priceChange: 5000 })).toBe("Up $5,000 from $465,000");
  });

  it.each([
    ["a cut", -500],
    ["no change", 0],
    ["no earlier record", null],
  ])("is null for %s", (_name, priceChange) => {
    expect(describePriceRise({ price: 399000, priceChange })).toBeNull();
  });
});
