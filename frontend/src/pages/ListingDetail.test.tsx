import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { ListingDetailResponse } from "../api/types";
import { ListingDetail } from "./ListingDetail";

const A2: ListingDetailResponse = {
  key: "MLS_A:A2",
  id: "A2",
  source: "MLS_A",
  address: "456 Oak Ave",
  city: "Springfield",
  state: "VA",
  zip: "22150",
  price: 525000,
  bedrooms: 3,
  bathrooms: 2,
  sqft: 1450,
  latitude: 38.7791,
  longitude: -77.1901,
  listedDate: "2026-09-02",
  status: "active",
  description: "Updated kitchen, fenced yard, close to schools.",
  photos: [
    { url: "/api/photos/MLS_A-A2-exterior.jpg", caption: "Exterior" },
    { url: "/api/photos/MLS_A-A2-interior.jpg", caption: "Interior" },
  ],
  relevanceScore: 0.845,
  scoreBreakdown: { budget: 0.9, recency: 0.7166666666666667 },
  referenceDate: "2026-10-23",
};

function respond(status: number, body: unknown): Response {
  return { ok: status >= 200 && status < 300, status, json: async () => body } as unknown as Response;
}

function SearchPageProbe() {
  const location = useLocation();
  return <p data-testid="search-page">{`search page ${location.search}`}</p>;
}

function renderDetail(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/" element={<SearchPageProbe />} />
        <Route path="/listing/:source/:id" element={<ListingDetail />} />
      </Routes>
    </MemoryRouter>,
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("ListingDetail", () => {
  it("shows both photos, every field, the description, the score components and a map link", async () => {
    const fetchMock = vi.fn().mockResolvedValue(respond(200, A2));
    vi.stubGlobal("fetch", fetchMock);

    const { container } = renderDetail("/listing/MLS_A/A2?city=Springfield&targetBudget=500000");

    expect(await screen.findByRole("heading", { level: 1, name: "456 Oak Ave" })).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith("/api/listings/MLS_A/A2?targetBudget=500000", expect.anything());

    expect(screen.getByRole("img", { name: "Exterior of 456 Oak Ave, Springfield" })).toHaveAttribute("src", "/api/photos/MLS_A-A2-exterior.jpg");
    expect(screen.getByRole("img", { name: "Interior of 456 Oak Ave, Springfield" })).toHaveAttribute("src", "/api/photos/MLS_A-A2-interior.jpg");

    expect(screen.getByText("$525,000")).toBeInTheDocument();
    expect(screen.getByText("Springfield, VA 22150")).toBeInTheDocument();
    const facts = Object.fromEntries(
      within(container.querySelector("dl")!)
        .getAllByRole("term")
        .map((term) => [term.textContent, term.nextElementSibling?.textContent]),
    );
    expect(facts).toEqual({
      Beds: "3",
      Baths: "2",
      "Sq ft": "1,450",
      Status: "Active",
      Listed: "Sep 2, 2026",
      Listing: "MLS_A · A2",
    });
    expect(screen.getByText("Updated kitchen, fenced yard, close to schools.")).toBeInTheDocument();
    expect(screen.getByText("Coordinates 38.7791, -77.1901")).toBeInTheDocument();

    const why = within(screen.getByRole("region", { name: "Why this match" }));
    expect(why.getByText("0.845")).toBeInTheDocument();
    expect(why.getByRole("heading", { name: "Budget 0.900" })).toBeInTheDocument();
    expect(why.getByText(/Priced \$25,000 \(5%\) above your \$500,000 target\./)).toBeInTheDocument();
    expect(why.getByRole("heading", { name: "Recency 0.717" })).toBeInTheDocument();
    expect(why.getByText(/Listed 51 days ago, on Sep 2, 2026\./)).toBeInTheDocument();
    expect(why.getByText(/Recency is measured from Oct 23, 2026/)).toBeInTheDocument();

    const map = screen.getByRole("link", { name: /View on map/ });
    expect(map.getAttribute("href")).toContain("38.7791");
    expect(map.getAttribute("href")).toContain("-77.1901");
    expect(map).toHaveAttribute("target", "_blank");
  });

  it("explains a recency-only score when the search had no target budget", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(respond(200, { ...A2, price: 300000, relevanceScore: 0.7166666666666667, scoreBreakdown: { budget: null, recency: 0.7166666666666667 } }));
    vi.stubGlobal("fetch", fetchMock);

    renderDetail("/listing/MLS_A/A2?city=Springfield");

    const why = within(await screen.findByRole("region", { name: "Why this match" }));
    expect(fetchMock).toHaveBeenCalledWith("/api/listings/MLS_A/A2", expect.anything());
    expect(why.getByRole("heading", { name: "Budget Not scored" })).toBeInTheDocument();
    expect(why.getByText(/No target budget was set/)).toBeInTheDocument();
    expect(why.getByText(/overall match is the recency score alone/)).toBeInTheDocument();
  });

  it("says when a home is below the target budget", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(respond(200, { ...A2, price: 470000, scoreBreakdown: { budget: 0.88, recency: 0.7 } })));

    renderDetail("/listing/MLS_A/A2?targetBudget=500000");

    expect(await screen.findByText(/Priced \$30,000 \(6%\) below your \$500,000 target\./)).toBeInTheDocument();
  });

  it("back link returns to the search it was opened from, query string intact", async () => {
    const user = userEvent.setup();
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(respond(200, A2)));

    renderDetail("/listing/MLS_A/A2?city=Springfield&targetBudget=500000&pageSize=5&page=2");
    await screen.findByRole("heading", { level: 1, name: "456 Oak Ave" });

    const back = screen.getByRole("link", { name: "Back to results" });
    expect(back).toHaveAttribute("href", "/?city=Springfield&targetBudget=500000&pageSize=5&page=2");

    await user.click(back);
    expect(await screen.findByTestId("search-page")).toHaveTextContent("search page ?city=Springfield&targetBudget=500000&pageSize=5&page=2");
  });

  it("shows a not-found state, with the back link, for an unknown listing", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(respond(404, { error: "not_found", message: "Listing MLS_A:nope not found", details: [] })));

    renderDetail("/listing/MLS_A/nope?city=Springfield");

    expect(await screen.findByRole("heading", { level: 1, name: "We couldn’t find that home" })).toBeInTheDocument();
    expect(screen.getByText(/There is no listing MLS_A:nope/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back to results" })).toHaveAttribute("href", "/?city=Springfield");
  });

  it("reports a rejected target budget from the link", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(respond(400, { error: "validation_error", details: [{ field: "targetBudget", message: "targetBudget must be a number" }] })),
    );

    renderDetail("/listing/MLS_A/A2?targetBudget=abc");

    expect(await screen.findByRole("alert")).toHaveTextContent("targetBudget must be a number");
  });

  it("shows an actionable message when the API cannot be reached", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("Failed to fetch")));

    renderDetail("/listing/MLS_A/A2");

    expect(await screen.findByRole("alert")).toHaveTextContent(/backend is running on http:\/\/127\.0\.0\.1:8000/);
  });

  it("shows a placeholder with the address initials when the listing has no photos", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(respond(200, { ...A2, photos: [] })));

    renderDetail("/listing/MLS_A/A2");

    expect(await screen.findByRole("img", { name: "No photo available for 456 Oak Ave, Springfield" })).toHaveTextContent("OA");
  });

  it("shows a ribbon on the photo of a pending listing", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(respond(200, { ...A2, status: "pending" })));

    const { container } = renderDetail("/listing/MLS_A/A2");
    await screen.findByRole("heading", { level: 1, name: "456 Oak Ave" });

    expect(container.querySelector(".gallery .status-ribbon")).toHaveTextContent("Pending");
  });
});
