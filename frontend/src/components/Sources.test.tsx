import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";

import type { ListingResult } from "../api/types";
import { ListingCard } from "./ListingCard";
import { ListingRow } from "./ListingRow";
import { MapRow } from "./MapRow";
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
const RAISED = listing({
  price: 470000,
  alsoListed: [{ key: "MLS_B:B11", source: "MLS_B", id: "B11", price: 465000, listedDate: "2026-08-15" }],
  priceChange: 5000,
});
const LINE = "On MLS_A and MLS_B";

function renderIn(ui: React.ReactElement) {
  return render(<MemoryRouter>{ui}</MemoryRouter>);
}

const card = (l: ListingResult) => <ListingCard listing={l} rank={1} referenceDate="2026-10-23" targetBudget={null} linkSearch="" />;
const row = (l: ListingResult) => <ListingRow listing={l} rank={1} referenceDate="2026-10-23" targetBudget={null} linkSearch="" />;
const panel = (l: ListingResult) => (
  <MapRowDetails id="d" listing={l} distance={null} referenceDate="2026-10-23" targetBudget={null} linkSearch="" />
);
const mapRow = (l: ListingResult, selected = false) => (
  <MapRow listing={l} rank={1} distance={null} selected={selected} referenceDate="2026-10-23" targetBudget={null} linkSearch="" onToggle={() => {}} />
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
    expect(screen.queryByText("Price cut")).not.toBeInTheDocument();
  });
});

describe("a price cut, shown like a store deal", () => {
  it.each([
    ["List card", card],
    ["compact row", row],
    ["Map list row", (l: ListingResult) => mapRow(l)],
  ])("%s shows the red badge with the amount off", (_name, view) => {
    renderIn(view(MERGED));
    expect(screen.getByText("$500 off")).toHaveClass("deal__pill");
    // Read as one phrase, not "offPrice cut".
    expect(screen.getByText("Price cut").closest(".deal")?.textContent).toBe("$500 off Price cut");
  });

  it.each([
    ["List card", card],
    ["compact row", row],
    ["Map list row", (l: ListingResult) => mapRow(l)],
  ])("%s strikes through the old price next to the new one", (_name, view) => {
    renderIn(view(MERGED));
    expect(screen.getByText("$399,500").tagName).toBe("S");
    expect(screen.getByText("$399,500").closest(".price-was")?.parentElement).toHaveTextContent("$399,000 was $399,500");
  });

  it("names the cut in the Map list row's button, whose label replaces its content", () => {
    renderIn(mapRow(MERGED));
    expect(screen.getByRole("button", { name: "789 Pine Rd, Fairfax, VA, $399,000, price cut $500 from $399,500, 80% fit" })).toBeInTheDocument();
  });

  it("shows the badge once in an opened Map list row, in its header, not again in the panel below", () => {
    renderIn(mapRow(MERGED, true));
    expect(screen.getAllByText("Price cut")).toHaveLength(1);
  });

  it.each([
    ["List card", card],
    ["compact row", row],
    ["Map panel", panel],
  ])("%s keeps a price rise quiet: the sources line only", (_name, view) => {
    renderIn(view(RAISED));
    expect(screen.getByText(LINE)).toBeInTheDocument();
    expect(screen.queryByText("Price cut")).not.toBeInTheDocument();
    expect(screen.queryByText(/\$465,000/)).not.toBeInTheDocument();
  });

  it("keeps a price rise out of the Map list row and its label", () => {
    renderIn(mapRow(RAISED));
    expect(screen.queryByText("Price cut")).not.toBeInTheDocument();
    expect(screen.queryByText(/\$465,000/)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "789 Pine Rd, Fairfax, VA, $470,000, 80% fit" })).toBeInTheDocument();
  });
});
