import { describe, expect, it } from "vitest";

import { addressInitials, daysBetween, formatDate, mapUrl, photoAlt, plural } from "./format";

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

  it("pluralises counts", () => {
    expect([plural(1, "bed", "beds"), plural(3, "bed", "beds"), plural(1.5, "bath", "baths")]).toEqual(["1 bed", "3 beds", "1.5 baths"]);
  });
});
