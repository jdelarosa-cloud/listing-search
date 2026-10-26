import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";

import type { ListingResult } from "../api/types";
import { ListingCard } from "./ListingCard";
import { ListingRow } from "./ListingRow";
import { MapRowDetails } from "./MapRowDetails";

function listing(overrides: Partial<ListingResult> = {}): ListingResult {
  return {
    key: "MLS_A:A3",
    id: "A3",
    source: "MLS_A",
    address: "789 Pine Rd",
    city: "Fairfax",
    state: "VA",
    zip: "22030",
    price: 399000,
    bedrooms: 3,
    bathrooms: 2,
    sqft: 1400,
    latitude: 38.8,
    longitude: -77.3,
    listedDate: "2026-09-01",
    status: "active",
    description: "Cozy starter home",
    photos: [],
    relevanceScore: 0.8,
    scoreBreakdown: { budget: 0.9, recency: 0.7 },
    alsoListed: [],
    priceChange: null,
    ...overrides,
  };
}

const MERGED = listing({
  alsoListed: [{ key: "MLS_B:B9", source: "MLS_B", id: "B9", price: 399500, listedDate: "2026-08-25" }],
  priceChange: -500,
});
const LINE = "On MLS_A and MLS_B · price cut $500 (was $399,500)";

function renderIn(ui: React.ReactElement) {
  return render(<MemoryRouter>{ui}</MemoryRouter>);
}

const card = (l: ListingResult) => <ListingCard listing={l} rank={1} referenceDate="2026-10-23" targetBudget={null} linkSearch="" />;
const row = (l: ListingResult) => <ListingRow listing={l} rank={1} referenceDate="2026-10-23" targetBudget={null} linkSearch="" />;
const panel = (l: ListingResult) => (
  <MapRowDetails id="d" listing={l} distance={null} referenceDate="2026-10-23" targetBudget={null} linkSearch="" />
);

describe("the sources line", () => {
  it.each([
    ["List card", card],
    ["compact row", row],
    ["Map panel", panel],
  ])("%s shows it for a home on two feeds", (_name, view) => {
    renderIn(view(MERGED));
    expect(screen.getByText(LINE)).toBeInTheDocument();
  });

  it.each([
    ["List card", card],
    ["compact row", row],
    ["Map panel", panel],
  ])("%s shows nothing extra for a home on one feed", (_name, view) => {
    renderIn(view(listing()));
    expect(screen.queryByText(/^On MLS/)).not.toBeInTheDocument();
  });
});
