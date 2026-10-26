import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { StrictMode, useEffect } from "react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, useLocation, useNavigate } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { App } from "./App";
import type { ListingDetailResponse, ListingResult, SearchResponse } from "./api/types";
import type { HomesMapProps } from "./components/HomesMap";

// Leaflet needs a layout engine jsdom does not have. This stand-in plots each home as a "Marker: {address}" button
// (pressed when selected; clicking it selects, as clicking a marker does), the user as a [data-you] element, so the App tests can drive selection, the panel, location and distances
// without a map.
vi.mock("./components/HomesMap", () => ({
  HomesMap: ({ homes, selectedKey, onSelect, you, distances }: HomesMapProps) => (
    <div data-testid="homes-map">
      {homes.map(({ listing, rank }) => (
        <button
          key={listing.key}
          type="button"
          aria-pressed={listing.key === selectedKey}
          data-rank={rank}
          data-distance={distances?.get(listing.key)}
          onClick={() => onSelect(listing.key)}
        >
          Marker: {listing.address}
        </button>
      ))}
      {you && <span data-you={`${you.latitude},${you.longitude}`} />}
    </div>
  ),
}));

function listing(overrides: Partial<ListingResult>): ListingResult {
  const source = overrides.source ?? "MLS_A";
  const id = overrides.id ?? "A1";
  return {
    key: `${source}:${id}`,
    id,
    source,
    address: "123 Main St",
    city: "Springfield",
    state: "VA",
    zip: "22150",
    price: 450000,
    bedrooms: 2,
    bathrooms: 1.5,
    sqft: 980,
    latitude: 0,
    longitude: 0,
    listedDate: "2026-08-29",
    status: "active",
    description: "Bright condo",
    photos: [
      ["exterior", "Exterior"],
      ["living-room", "Living room"],
      ["kitchen", "Kitchen"],
      ["bedroom", "Bedroom"],
      ["bathroom", "Bathroom"],
      ["balcony", "Balcony"],
      ["neighborhood", "Neighborhood"],
    ].map(([slug, caption]) => ({ url: `/api/photos/${source}-${id}-${slug}.jpg`, caption })),
    relevanceScore: 0.76833,
    scoreBreakdown: { budget: 0.8, recency: 0.6944 },
    alsoListed: [],
    priceChange: null,
    ...overrides,
  };
}

function page(items: ListingResult[], overrides: Partial<SearchResponse> = {}): SearchResponse {
  return { items, total: items.length, page: 1, pageSize: 12, totalPages: items.length ? 1 : 0, sort: "fit", referenceDate: "2026-10-23", ...overrides };
}

function ok(body: unknown): Response {
  return { ok: true, status: 200, json: async () => body } as unknown as Response;
}

function badRequest(details: Array<{ field: string; message: string }>): Response {
  return { ok: false, status: 400, json: async () => ({ error: "validation_error", details }) } as unknown as Response;
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
}

function lastRequestUrl(fetchMock: ReturnType<typeof vi.fn>): string {
  const calls = fetchMock.mock.calls;
  return String(calls[calls.length - 1][0]);
}

/** Shows the router's current location so tests can assert what the address bar would say. */
function LocationProbe() {
  const location = useLocation();
  return <output data-testid="location">{`${location.pathname}${location.search}`}</output>;
}

/** Stands in for the browser's Back button. */
function BrowserBack() {
  const navigate = useNavigate();
  return (
    <button type="button" onClick={() => navigate(-1)}>
      Browser back
    </button>
  );
}

/** Opens the search page in the given view: the List is every search's default, so only the Map is asked for in the URL. */
function inView(path: string, view: "map" | "list"): string {
  if (view === "list" || (path !== "/" && !path.startsWith("/?"))) return path;
  const url = new URL(path, "http://test");
  url.searchParams.set("view", "map");
  return `${url.pathname}${url.search}`;
}

function renderApp(path = "/", view: "map" | "list" = "list") {
  return renderInView(inView(path, view));
}

function renderInView(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <App />
      <LocationProbe />
      <BrowserBack />
    </MemoryRouter>,
  );
}

function currentLocation(): string {
  return screen.getByTestId("location").textContent ?? "";
}

function photoLink(card: HTMLElement): HTMLElement {
  return card.querySelector<HTMLElement>(".card-carousel__link")!;
}

function cards(): HTMLElement[] {
  return within(screen.getByRole("list", { name: "Listings" })).getAllByRole("listitem");
}

// The four Springfield listings, scored against targetBudget=500000 on 2026-10-23,
// in the order and with the scores the API returns (README "Scoring").
const SPRINGFIELD_500K = page([
  listing({ source: "MLS_A", id: "A2", address: "456 Oak Ave", price: 525000, bedrooms: 3, bathrooms: 2, sqft: 1450, relevanceScore: 0.845, scoreBreakdown: { budget: 0.9, recency: 0.7166666666666667 } }),
  listing({ source: "MLS_B", id: "B8", address: "456 Oak Avenue", price: 527500, bedrooms: 3, bathrooms: 2, sqft: 1450, relevanceScore: 0.833, scoreBreakdown: { budget: 0.89, recency: 0.7 } }),
  listing({ source: "MLS_B", id: "B7", address: "123 Main Street, Unit 4B", price: 452000, relevanceScore: 0.77055, scoreBreakdown: { budget: 0.808, recency: 0.6833 } }),
  listing({ source: "MLS_A", id: "A1", address: "123 Main St, Apt 4B", price: 450000, relevanceScore: 0.76833, scoreBreakdown: { budget: 0.8, recency: 0.6944 } }),
]);

const A2_DETAIL: ListingDetailResponse = {
  ...SPRINGFIELD_500K.items[0],
  latitude: 38.7791,
  longitude: -77.1901,
  listedDate: "2026-09-02",
  description: "Updated kitchen, fenced yard, close to schools.",
  referenceDate: "2026-10-23",
  targetBudget: 500000,
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("App", () => {
  it("loads and displays listing cards with photo, address, price, bedrooms and score", async () => {
    const fetchMock = vi.fn().mockResolvedValue(ok(page([listing({}), listing({ source: "MLS_B", id: "B7", address: "456 Oak Ave", price: 525000, bedrooms: 3, relevanceScore: 0.5 })])));
    vi.stubGlobal("fetch", fetchMock);

    renderApp();

    expect(await screen.findByText("123 Main St")).toBeInTheDocument();
    expect(cards()).toHaveLength(2);
    const first = within(cards()[0]);
    expect(first.getByText("$450,000")).toBeInTheDocument();
    expect(first.getByText("2 bd · 1.5 ba · 980 sq ft · $459/sq ft")).toBeInTheDocument();
    expect(first.queryByText("Active")).not.toBeInTheDocument();
    expect(first.getByText("77% fit")).toBeInTheDocument();
    expect(first.getByRole("img", { name: "Exterior of 123 Main St, Springfield" })).toHaveAttribute("src", "/api/photos/MLS_A-A1-exterior.jpg");
    expect(first.getByRole("link")).toHaveAttribute("href", "/listing/MLS_A/A1");
    expect(screen.getByText(/Showing 1–2 of 2 results/)).toBeInTheDocument();
    expect(lastRequestUrl(fetchMock)).toBe("/api/listings?pageSize=12&page=1");
  });

  it("reads a legacy city= link into the Location blank, searches with location, and rewrites the URL to location", async () => {
    const fetchMock = vi.fn().mockResolvedValue(ok(page([listing({})])));
    vi.stubGlobal("fetch", fetchMock);

    renderApp("/?city=Reston&pageSize=6");

    await screen.findByText("123 Main St");
    expect(screen.getByLabelText("Location")).toHaveValue("Reston");
    expect(lastRequestUrl(fetchMock)).toBe("/api/listings?location=Reston&pageSize=6&page=1");
    await userEvent.setup().click(screen.getByRole("button", { name: "Find homes" }));
    await waitFor(() => expect(currentLocation()).toBe("/?location=Reston&pageSize=6"));
  });

  it("prefers location over a legacy city in the same link", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(ok(page([listing({})]))));
    renderApp("/?city=Reston&location=Vienna");
    await screen.findByText("123 Main St");
    expect(screen.getByLabelText("Location")).toHaveValue("Vienna");
  });

  it("names the Location blank when the API rejects it", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: false,
        status: 400,
        json: () => Promise.resolve({ error: "validation_error", details: [{ field: "location", message: "location can name at most 10 places" }] }),
      }),
    );
    renderApp("/?location=a");
    expect(await screen.findByRole("alert")).toHaveTextContent("Location can name at most 10 places");
  });

  it("shows the Springfield / 500000 search as four cards in ranked order with their match badges", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(ok(SPRINGFIELD_500K)));

    renderApp("/?location=Springfield&targetBudget=500000");

    await screen.findByText("456 Oak Ave");
    expect(cards().map((card) => within(card).getByRole("heading").textContent)).toEqual([
      "456 Oak Ave",
      "456 Oak Avenue",
      "123 Main Street, Unit 4B",
      "123 Main St, Apt 4B",
    ]);
    expect(cards().map((card) => card.querySelector(".fit-badge__value")?.textContent)).toEqual(["85% fit", "83% fit", "77% fit", "77% fit"]);
    expect(within(cards()[0]).getByRole("link")).toHaveAttribute("href", "/listing/MLS_A/A2?location=Springfield&targetBudget=500000");
  });

  it("sends the typed filters, trimmed, and resets to page 1 on a new search", async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn().mockResolvedValue(ok(page([listing({})], { totalPages: 3, total: 25 })));
    vi.stubGlobal("fetch", fetchMock);

    renderApp();
    await screen.findByText("123 Main St");

    await user.click(screen.getByRole("button", { name: "Next" }));
    await waitFor(() => expect(lastRequestUrl(fetchMock)).toBe("/api/listings?pageSize=12&page=2"));

    await user.type(screen.getByLabelText("Location"), "  Reston ");
    await user.type(screen.getByLabelText("Min bedrooms"), "3");
    await user.type(screen.getByLabelText("Target budget (USD)"), "500000");
    await user.selectOptions(screen.getByLabelText("Per page"), "24");
    await user.click(screen.getByRole("button", { name: "Find homes" }));

    // A budget leaves the view alone: the List asks for the chosen page size.
    await waitFor(() =>
      expect(lastRequestUrl(fetchMock)).toBe("/api/listings?minBedrooms=3&location=Reston&targetBudget=500000&pageSize=24&page=1"),
    );
    expect(currentLocation()).toBe("/?minBedrooms=3&location=Reston&targetBudget=500000&pageSize=24");
  });

  it("writes each search and page change to the URL", async () => {
    const user = userEvent.setup();
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(ok(page([listing({})], { totalPages: 3, total: 25 }))));

    // The List is every search's default, so an old link's view=list is dropped by the next search, not written again.
    renderInView("/?view=list");
    await screen.findByText("123 Main St");
    expect(currentLocation()).toBe("/?view=list");

    await user.type(screen.getByLabelText("Location"), " Springfield ");
    await user.type(screen.getByLabelText("Target budget (USD)"), "500000");
    await user.click(screen.getByRole("button", { name: "Find homes" }));
    await waitFor(() => expect(currentLocation()).toBe("/?location=Springfield&targetBudget=500000"));

    await screen.findByText("123 Main St");
    await user.click(screen.getByRole("button", { name: "Next" }));
    await waitFor(() => expect(currentLocation()).toBe("/?location=Springfield&targetBudget=500000&page=2"));
  });

  it("starts from the search in the URL: the form is filled in and that page is requested", async () => {
    const fetchMock = vi.fn().mockResolvedValue(ok(page([listing({})], { page: 2, total: 12, totalPages: 3, pageSize: 5 })));
    vi.stubGlobal("fetch", fetchMock);

    renderApp("/?location=Springfield&targetBudget=500000&pageSize=6&page=2");

    await screen.findByText("123 Main St");
    expect(lastRequestUrl(fetchMock)).toBe("/api/listings?location=Springfield&targetBudget=500000&pageSize=6&page=2");
    expect(screen.getByLabelText("Location")).toHaveValue("Springfield");
    expect(screen.getByLabelText("Target budget (USD)")).toHaveValue("500000");
    expect(screen.getByLabelText("Per page")).toHaveValue("6");
    expect(screen.getByText(/Page 2 of 3/)).toBeInTheDocument();
  });

  it("moves between pages with Previous and Next and disables them at the edges", async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn().mockImplementation((url: string) => {
      const pageNumber = Number(new URL(url, "http://localhost").searchParams.get("page"));
      return Promise.resolve(ok(page([listing({ address: `Page ${pageNumber} house` })], { page: pageNumber, total: 2, pageSize: 1, totalPages: 2 })));
    });
    vi.stubGlobal("fetch", fetchMock);

    renderApp();
    expect(await screen.findByText("Page 1 house")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Previous" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Next" })).toBeEnabled();

    await user.click(screen.getByRole("button", { name: "Next" }));
    expect(await screen.findByText("Page 2 house")).toBeInTheDocument();
    expect(screen.getByText(/Page 2 of 2/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Next" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Previous" })).toBeEnabled();

    await user.click(screen.getByRole("button", { name: "Previous" }));
    expect(await screen.findByText("Page 1 house")).toBeInTheDocument();
  });

  it("puts Previous / Next under the results and brings the reader back to their top when paging", async () => {
    const user = userEvent.setup();
    const scrollIntoView = vi.fn();
    Object.defineProperty(HTMLElement.prototype, "scrollIntoView", { value: scrollIntoView, configurable: true, writable: true });
    try {
      const fetchMock = vi.fn().mockImplementation((url: string) => {
        const pageNumber = Number(new URL(url, "http://localhost").searchParams.get("page"));
        return Promise.resolve(ok(page([listing({ address: `Page ${pageNumber} house` })], { page: pageNumber, total: 2, pageSize: 1, totalPages: 2 })));
      });
      vi.stubGlobal("fetch", fetchMock);

      renderApp();
      const results = await screen.findByRole("list", { name: "Listings" });
      const pagination = screen.getByRole("navigation", { name: "Pagination" });
      expect(results.compareDocumentPosition(pagination) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      expect(scrollIntoView).not.toHaveBeenCalled();

      await user.click(screen.getByRole("button", { name: "Next" }));
      expect(await screen.findByText("Page 2 house")).toBeInTheDocument();
      expect(scrollIntoView).toHaveBeenCalledTimes(1);
      expect(scrollIntoView.mock.contexts[0]).toBe(document.querySelector(".results-area"));
      expect(scrollIntoView).toHaveBeenCalledWith(expect.objectContaining({ block: "start" }));
    } finally {
      delete (HTMLElement.prototype as { scrollIntoView?: unknown }).scrollIntoView;
    }
  });

  it("re-runs the search and restores its filters on browser Back", async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn().mockImplementation((url: string) => {
      const city = new URL(url, "http://localhost").searchParams.get("location") ?? "anywhere";
      return Promise.resolve(ok(page([listing({ address: `House in ${city}` })])));
    });
    vi.stubGlobal("fetch", fetchMock);

    renderApp("/?location=Reston");
    await screen.findByText("House in Reston");

    await user.clear(screen.getByLabelText("Location"));
    await user.type(screen.getByLabelText("Location"), "Vienna");
    await user.click(screen.getByRole("button", { name: "Find homes" }));
    await screen.findByText("House in Vienna");

    await user.click(screen.getByRole("button", { name: "Browser back" }));

    expect(await screen.findByText("House in Reston")).toBeInTheDocument();
    expect(screen.getByLabelText("Location")).toHaveValue("Reston");
    expect(lastRequestUrl(fetchMock)).toBe("/api/listings?location=Reston&pageSize=12&page=1");
  });

  it("shows validation errors from the API next to the field and in a summary", async () => {
    const user = userEvent.setup();
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(ok(page([listing({})])))
      .mockResolvedValueOnce(badRequest([{ field: "minPrice", message: "minPrice (900,000) must not be greater than maxPrice (100,000)" }]));
    vi.stubGlobal("fetch", fetchMock);

    renderApp();
    await screen.findByText("123 Main St");

    await user.type(screen.getByLabelText("Min price (USD)"), "900000");
    await user.type(screen.getByLabelText("Max price (USD)"), "100000");
    await user.click(screen.getByRole("button", { name: "Find homes" }));

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Min price (900,000) must not be greater than Max price (100,000)");
    expect(screen.getByLabelText("Min price (USD)")).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByLabelText("Max price (USD)")).not.toHaveAttribute("aria-invalid");
  });

  it("keeps the previous results on screen when a search is rejected, and says so", async () => {
    const user = userEvent.setup();
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(ok(page([listing({ address: "123 Main St" })])))
      .mockResolvedValueOnce(badRequest([{ field: "minPrice", message: "minPrice must be a number" }]));
    vi.stubGlobal("fetch", fetchMock);

    renderApp();
    await screen.findByText("123 Main St");

    await user.type(screen.getByLabelText("Min price (USD)"), "abc");
    await user.click(screen.getByRole("button", { name: "Find homes" }));

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Min price must be a number, like 450000, $450,000 or 450k.");
    expect(alert).toHaveTextContent("The results below are from your previous search.");
    expect(within(screen.getByRole("list", { name: "Listings" })).getByText("123 Main St")).toBeInTheDocument();
  });

  it("keeps the previous results on screen when a later request fails", async () => {
    const user = userEvent.setup();
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(ok(page([listing({ address: "123 Main St" })])))
      .mockRejectedValueOnce(new TypeError("Failed to fetch"));
    vi.stubGlobal("fetch", fetchMock);

    renderApp();
    await screen.findByText("123 Main St");

    await user.click(screen.getByRole("button", { name: "Find homes" }));

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(/backend is running/);
    expect(alert).toHaveTextContent("The results below are from your previous search.");
    expect(within(screen.getByRole("list", { name: "Listings" })).getByText("123 Main St")).toBeInTheDocument();
  });

  it("pages the results on screen, not the rejected search, after a validation error", async () => {
    const user = userEvent.setup();
    const twoPages = page([listing({ address: "123 Main St" })], { total: 2, totalPages: 2, pageSize: 1 });
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(ok(twoPages))
      .mockResolvedValueOnce(badRequest([{ field: "minPrice", message: "minPrice must be a number" }]))
      .mockResolvedValueOnce(ok(page([listing({ id: "A2", address: "456 Oak Ave" })], { total: 2, totalPages: 2, pageSize: 1, page: 2 })));
    vi.stubGlobal("fetch", fetchMock);

    renderApp();
    await screen.findByText("123 Main St");

    await user.type(screen.getByLabelText("Min price (USD)"), "abc");
    await user.click(screen.getByRole("button", { name: "Find homes" }));
    await screen.findByRole("alert");

    await user.click(screen.getByRole("button", { name: "Next" }));
    await screen.findByText("456 Oak Ave");

    // Page 2 of the search that produced the cards: no minPrice=abc.
    const url = lastRequestUrl(fetchMock);
    expect(url).toContain("page=2");
    expect(url).not.toContain("minPrice");
    expect(currentLocation()).toBe("/?page=2");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    // What the user typed is left alone.
    expect(screen.getByLabelText("Min price (USD)")).toHaveValue("abc");
  });

  it("links the cards to the search on screen, not a rejected one", async () => {
    const user = userEvent.setup();
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(ok(SPRINGFIELD_500K))
      .mockResolvedValueOnce(badRequest([{ field: "targetBudget", message: "targetBudget must be a number" }]));
    vi.stubGlobal("fetch", fetchMock);

    renderApp("/?location=Springfield&targetBudget=500000");
    await screen.findByText("456 Oak Ave");

    await user.clear(screen.getByLabelText("Target budget (USD)"));
    await user.type(screen.getByLabelText("Target budget (USD)"), "abc");
    await user.click(screen.getByRole("button", { name: "Find homes" }));
    await screen.findByRole("alert");

    expect(within(cards()[0]).getByRole("link")).toHaveAttribute("href", "/listing/MLS_A/A2?location=Springfield&targetBudget=500000");
  });

  it("opens a listing from its card, and the back link returns to the same filtered results and page", async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn().mockImplementation((url: string) =>
      Promise.resolve(ok(url.startsWith("/api/listings/MLS_A/A2") ? A2_DETAIL : { ...SPRINGFIELD_500K, page: 2, total: 14, totalPages: 4 })),
    );
    vi.stubGlobal("fetch", fetchMock);

    renderApp("/?location=Springfield&targetBudget=500000&pageSize=6&page=2");
    await screen.findByText("456 Oak Ave");

    await user.click(within(cards()[0]).getByRole("link"));

    expect(await screen.findByRole("heading", { level: 1, name: "456 Oak Ave" })).toBeInTheDocument();
    expect(currentLocation()).toBe("/listing/MLS_A/A2?location=Springfield&targetBudget=500000&pageSize=6&page=2");
    expect(lastRequestUrl(fetchMock)).toBe("/api/listings/MLS_A/A2?targetBudget=500000");
    expect(screen.getByRole("img", { name: "Exterior of 456 Oak Ave, Springfield" })).toBeInTheDocument();
    expect(screen.getByText("1 of 7")).toBeInTheDocument();

    await user.click(screen.getByRole("link", { name: "Back to your 14 homes" }));

    await screen.findByRole("list", { name: "Listings" });
    expect(currentLocation()).toBe("/?location=Springfield&targetBudget=500000&pageSize=6&page=2");
    expect(lastRequestUrl(fetchMock)).toBe("/api/listings?location=Springfield&targetBudget=500000&pageSize=6&page=2");
    expect(screen.getByLabelText("Location")).toHaveValue("Springfield");
    expect(screen.getByLabelText("Target budget (USD)")).toHaveValue("500000");
    expect(screen.getByText(/Page 2 of 4/)).toBeInTheDocument();
  });

  it("flips a card's photo with its Next button without leaving the results", async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn().mockResolvedValue(ok(SPRINGFIELD_500K));
    vi.stubGlobal("fetch", fetchMock);

    renderApp("/?location=Springfield&targetBudget=500000");
    await screen.findByText("456 Oak Ave");
    const card = cards()[0];
    const before = currentLocation();
    const requests = fetchMock.mock.calls.length;

    await user.click(within(card).getByRole("button", { name: "Next photo of 456 Oak Ave" }));

    expect(within(card).getByRole("img")).toHaveAttribute("src", "/api/photos/MLS_A-A2-living-room.jpg");
    expect(within(card).getByRole("img")).toHaveAccessibleName("Living room of 456 Oak Ave, Springfield");
    expect(currentLocation()).toBe(before);
    expect(fetchMock).toHaveBeenCalledTimes(requests);

    await user.click(within(card).getByRole("button", { name: "Previous photo of 456 Oak Ave" }));
    await user.click(within(card).getByRole("button", { name: "Previous photo of 456 Oak Ave" }));
    expect(within(card).getByRole("img")).toHaveAttribute("src", "/api/photos/MLS_A-A2-neighborhood.jpg");
    expect(currentLocation()).toBe(before);
  });

  it("opens the listing from a click on the address link or on the photo, but not on a carousel button", async () => {
    const user = userEvent.setup();
    vi.stubGlobal("fetch", vi.fn().mockImplementation((url: string) => Promise.resolve(ok(url.startsWith("/api/listings/MLS_A/A2") ? A2_DETAIL : SPRINGFIELD_500K))));

    renderApp("/?location=Springfield&targetBudget=500000");
    await screen.findByText("456 Oak Ave");

    await user.click(within(cards()[0]).getByRole("link", { name: "456 Oak Ave" }));
    expect(await screen.findByRole("heading", { level: 1, name: "456 Oak Ave" })).toBeInTheDocument();
    expect(currentLocation()).toBe("/listing/MLS_A/A2?location=Springfield&targetBudget=500000");

    await user.click(screen.getByRole("link", { name: "Back to your 4 homes" }));
    await screen.findByRole("list", { name: "Listings" });

    await user.click(photoLink(cards()[0]));
    expect(await screen.findByRole("heading", { level: 1, name: "456 Oak Ave" })).toBeInTheDocument();
    expect(currentLocation()).toBe("/listing/MLS_A/A2?location=Springfield&targetBudget=500000");
  });

  it("does not open the listing from the click that follows a swipe, but does from the next tap", async () => {
    vi.stubGlobal("fetch", vi.fn().mockImplementation((url: string) => Promise.resolve(ok(url.startsWith("/api/listings/MLS_A/A2") ? A2_DETAIL : SPRINGFIELD_500K))));

    renderApp("/?location=Springfield&targetBudget=500000");
    await screen.findByText("456 Oak Ave");
    const card = cards()[0];
    const before = currentLocation();
    const photo = within(card).getByRole("img");
    const media = photo.closest(".listing-media")!;

    fireEvent.pointerDown(media, { clientX: 250, clientY: 80 });
    fireEvent.pointerUp(media, { clientX: 170, clientY: 84 });
    fireEvent.click(photoLink(card));

    expect(within(card).getByRole("img")).toHaveAttribute("src", "/api/photos/MLS_A-A2-living-room.jpg");
    expect(currentLocation()).toBe(before);

    fireEvent.pointerDown(media, { clientX: 100, clientY: 80 });
    fireEvent.pointerUp(media, { clientX: 100, clientY: 80 });
    fireEvent.click(photoLink(card));

    expect(await screen.findByRole("heading", { level: 1, name: "456 Oak Ave" })).toBeInTheDocument();
  });

  it("makes the card photo a real link that shares the address link's href, is not focusable and is hidden from screen readers", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(ok(SPRINGFIELD_500K)));

    renderApp("/?location=Springfield&targetBudget=500000");
    await screen.findByText("456 Oak Ave");

    for (const card of cards()) {
      const overlay = photoLink(card);
      expect(overlay).toHaveAttribute("tabindex", "-1");
      expect(overlay).toHaveAttribute("aria-hidden", "true");
      expect(overlay).toHaveAttribute("href", within(card).getByRole("link").getAttribute("href"));
      expect(overlay.closest(".listing-media")).not.toBeNull();
      expect(overlay.querySelector("button")).toBeNull();
    }
  });

  it("puts no button or link inside a link, shows one image per card, and prefetches the next photo after interaction", async () => {
    const user = userEvent.setup();
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(ok(SPRINGFIELD_500K)));
    const requested: string[] = [];
    class ImageSpy {
      set src(value: string) {
        requested.push(value);
      }
    }
    vi.stubGlobal("Image", ImageSpy);

    renderApp("/?location=Springfield&targetBudget=500000");
    await screen.findByText("456 Oak Ave");

    for (const card of cards()) {
      expect(card.querySelector("a button, a a")).toBeNull();
      expect(card.querySelectorAll("img")).toHaveLength(1);
    }
    expect(requested).toEqual([]);

    await user.hover(within(cards()[0]).getByRole("img"));
    expect(requested).toEqual(["/api/photos/MLS_A-A2-living-room.jpg"]);
    await user.click(within(cards()[0]).getByRole("button", { name: "Next photo of 456 Oak Ave" }));
    expect(requested).toEqual(["/api/photos/MLS_A-A2-living-room.jpg", "/api/photos/MLS_A-A2-kitchen.jpg"]);
  });

  it("gives a one-photo card no carousel buttons", async () => {
    const one = listing({ photos: [{ url: "/api/photos/MLS_A-A1-exterior.jpg", caption: "Exterior" }] });
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(ok(page([one]))));

    renderApp();
    await screen.findByText("123 Main St");

    expect(within(cards()[0]).queryByRole("button")).toBeNull();
    expect(cards()[0].querySelector(".card-carousel__dots")).toBeNull();
  });

  it("encodes a source or id that needs it in the card link, and the detail page decodes it for the request", async () => {
    const user = userEvent.setup();
    const odd = listing({ source: "MLS A", id: "A 2&b", address: "9 Odd Key Rd" });
    const fetchMock = vi.fn().mockImplementation((url: string) =>
      Promise.resolve(ok(url.startsWith("/api/listings/") ? { ...odd, referenceDate: "2026-10-23", targetBudget: 500000 } : page([odd]))),
    );
    vi.stubGlobal("fetch", fetchMock);

    renderApp("/?targetBudget=500000");
    await screen.findByText("9 Odd Key Rd");

    const link = within(cards()[0]).getByRole("link");
    expect(link).toHaveAttribute("href", "/listing/MLS%20A/A%202%26b?targetBudget=500000");

    await user.click(link);

    expect(await screen.findByRole("heading", { level: 1, name: "9 Odd Key Rd" })).toBeInTheDocument();
    expect(currentLocation()).toBe("/listing/MLS%20A/A%202%26b?targetBudget=500000");
    expect(lastRequestUrl(fetchMock)).toBe("/api/listings/MLS%20A/A%202%26b?targetBudget=500000");
    expect(screen.getByText("MLS A · A 2&b")).toBeInTheDocument();
  });

  it("shows the not-found page, with a link to a new search, for an unknown path", async () => {
    vi.stubGlobal("fetch", vi.fn());

    renderApp("/nothing/here");

    expect(screen.getByRole("heading", { level: 1, name: "Page not found" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Start a new search" })).toHaveAttribute("href", "/");
    expect(fetch).not.toHaveBeenCalled();
  });

  it("falls back to the address initials when a card photo is missing or fails to load", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(ok(page([listing({ address: "456 Oak Ave" }), listing({ id: "A9", address: "22 Birch Ln", photos: [] })]))),
    );

    renderApp();
    await screen.findByText("456 Oak Ave");

    fireEvent.error(within(cards()[0]).getByRole("img", { name: "Exterior of 456 Oak Ave, Springfield" }));

    const failed = within(cards()[0]).getByRole("img", { name: "Exterior of 456 Oak Ave, Springfield (photo unavailable)" });
    expect(failed).toHaveTextContent("OA");
    expect(failed.tagName).not.toBe("IMG");
    const missing = within(cards()[1]).getByRole("img", { name: "No photo available for 22 Birch Ln, Springfield" });
    expect(missing).toHaveTextContent("BL");
  });

  it("marks pending and sold listings with a ribbon on the photo", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(ok(page([listing({ status: "active" }), listing({ id: "A7", status: "pending" }), listing({ id: "A8", status: "sold" })]))),
    );

    renderApp();
    await screen.findAllByText("123 Main St");

    expect(cards()[0].querySelector(".status-ribbon")).toBeNull();
    expect(cards()[1].querySelector(".status-ribbon")).toHaveTextContent("Pending");
    expect(cards()[2].querySelector(".status-ribbon")).toHaveTextContent("Sold");
  });

  it("shows an actionable message when the API cannot be reached", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("Failed to fetch")));

    renderApp();

    expect(await screen.findByRole("alert")).toHaveTextContent(/backend is running on http:\/\/127\.0\.0\.1:8000/);
  });

  it("shows a no-results state", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(ok(page([]))));

    renderApp();

    expect(await screen.findByText("No homes fit yet.")).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 2, name: "No homes fit these filters" })).toBeInTheDocument();
    expect(screen.getByText(/0 results/)).toBeInTheDocument();
  });

  it("shows a loading state while a request is in flight", async () => {
    const pending = deferred<Response>();
    vi.stubGlobal("fetch", vi.fn().mockReturnValue(pending.promise));

    renderApp();

    expect(screen.getByText("Loading listings…")).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Results" })).toHaveAttribute("aria-busy", "true");

    pending.resolve(ok(page([listing({})])));
    expect(await screen.findByText("123 Main St")).toBeInTheDocument();
    expect(screen.queryByText("Loading listings…")).not.toBeInTheDocument();
  });

  it("ignores a stale response that arrives after a newer search", async () => {
    const user = userEvent.setup();
    const first = deferred<Response>();
    const second = deferred<Response>();
    const fetchMock = vi.fn().mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    vi.stubGlobal("fetch", fetchMock);

    renderApp();
    await user.type(screen.getByLabelText("Location"), "Reston");
    await user.click(screen.getByRole("button", { name: "Find homes" }));
    expect(fetchMock).toHaveBeenCalledTimes(2);

    second.resolve(ok(page([listing({ address: "Newer result" })])));
    expect(await screen.findByText("Newer result")).toBeInTheDocument();

    // act() returns only once React has drained the (microtask-only) response
    // chain, so the stale result has had every chance to render by now.
    await act(async () => first.resolve(ok(page([listing({ address: "Stale result" })]))));
    expect(screen.getByText("Newer result")).toBeInTheDocument();
    expect(screen.queryByText("Stale result")).not.toBeInTheDocument();
  });

  it("Reset clears the form and shows the unfiltered first page again", async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn().mockResolvedValue(ok(page([listing({})])));
    vi.stubGlobal("fetch", fetchMock);

    renderApp();
    await screen.findByText("123 Main St");
    await user.type(screen.getByLabelText("Location"), "Reston");
    await user.click(screen.getByRole("button", { name: "Find homes" }));
    await waitFor(() => expect(lastRequestUrl(fetchMock)).toContain("location=Reston"));

    await user.click(screen.getByRole("button", { name: "Clear" }));

    expect(screen.getByLabelText("Location")).toHaveValue("");
    await waitFor(() => expect(lastRequestUrl(fetchMock)).toBe("/api/listings?pageSize=12&page=1"));
    expect(currentLocation()).toBe("/");
  });
});

// Twelve homes, as in the sample data: the four Springfield ones, one in Vienna, seven in Reston.
const SAMPLE_HOMES: ListingResult[] = [
  ...SPRINGFIELD_500K.items,
  listing({ source: "MLS_B", id: "B1", address: "10 Vienna Way", city: "Vienna" }),
  ...Array.from({ length: 7 }, (_, index) => listing({ source: "MLS_C", id: `C${index + 1}`, address: `${index + 1} Reston Pkwy`, city: "Reston" })),
];

/** Stands in for the API over SAMPLE_HOMES: filters by city only, and pages like the real one. */
function sampleApi(url: string): Promise<Response> {
  const params = new URL(url, "http://localhost").searchParams;
  const city = params.get("location");
  const pageSize = Number(params.get("pageSize"));
  const pageNumber = Number(params.get("page"));
  const matches = city === null ? SAMPLE_HOMES : SAMPLE_HOMES.filter((home) => home.city === city);
  const items = matches.slice((pageNumber - 1) * pageSize, pageNumber * pageSize);
  return Promise.resolve(ok(page(items, { total: matches.length, page: pageNumber, pageSize, totalPages: Math.ceil(matches.length / pageSize) })));
}

function emptyStateButtons(): string[] {
  const emptyState = screen.getByRole("heading", { name: /^No homes (in .+ )?fit yet\.$/ }).parentElement!;
  return within(emptyState)
    .getAllByRole("button")
    .map((button) => button.textContent ?? "");
}

describe("App results header, loading and empty states", () => {
  it("shows each match as a whole percent with a bar, keeping the exact score for hover and screen readers", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(ok(SPRINGFIELD_500K)));

    renderApp("/?location=Springfield&targetBudget=500000");
    await screen.findByText("456 Oak Ave");

    const first = within(cards()[0]);
    expect(first.getByText("85% fit")).toBeInTheDocument();
    expect(first.queryByText("0.845")).not.toBeInTheDocument();
    const badge = first.getByTitle("Fit 0.845: budget 0.900, recency 0.717");
    expect(badge).toHaveTextContent("85% fit. Fit 0.845: budget 0.900, recency 0.717");
    expect(cards()[0].querySelector(".fit-badge__bar")).toHaveAttribute("role", "presentation");
    expect(cards().map((card) => card.querySelector<HTMLElement>(".fit-badge__bar > span")?.style.width)).toEqual(["85%", "83%", "77%", "77%"]);
  });

  it("adds the price per square foot to the card facts when the size is known", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(ok(page([SPRINGFIELD_500K.items[0], listing({ id: "A9", address: "22 Birch Ln", sqft: 0 })]))));

    renderApp();
    await screen.findByText("456 Oak Ave");

    expect(within(cards()[0]).getByText("3 bd · 2 ba · 1,450 sq ft · $362/sq ft")).toBeInTheDocument();
    expect(within(cards()[1]).queryByText(/\/sq ft/)).not.toBeInTheDocument();
  });

  it("sums up the results on screen in the header: how many homes fit, and how they are sorted", async () => {
    const user = userEvent.setup();
    vi.stubGlobal("fetch", vi.fn().mockImplementation(sampleApi));

    renderApp("/?location=Springfield&targetBudget=500000");

    expect(await screen.findByRole("heading", { level: 2, name: "4 homes fit · sorted by fit" })).toBeInTheDocument();
    expect(screen.getByText("Showing 1–4 of 4 results · Page 1 of 1")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Clear" }));
    expect(await screen.findByRole("heading", { level: 2, name: "12 homes fit · sorted by fit" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Remove filter/ })).not.toBeInTheDocument();

    await user.type(screen.getByLabelText("Location"), "Vienna");
    await user.click(screen.getByRole("button", { name: "Find homes" }));
    expect(await screen.findByRole("heading", { level: 2, name: "1 home fits · sorted by fit" })).toBeInTheDocument();
  });

  it("shows a × after each filled blank, in sentence order, named by the filter it removes", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(ok(page([listing({})]))));

    renderApp("/?minPrice=400000&maxPrice=600000&minBedrooms=3&location=Springfield&keyword=pets&targetBudget=500000");

    await screen.findByText("123 Main St");
    const clears = screen.getAllByRole("button", { name: /^Remove filter/ });
    expect(clears.map((clear) => clear.getAttribute("aria-label"))).toEqual([
      "Remove filter: In Springfield",
      "Remove filter: Near $500,000",
      "Remove filter: 3+ beds",
      "Remove filter: From $400,000",
      "Remove filter: Up to $600,000",
      "Remove filter: “pets”",
    ]);
    expect(clears[0]).toHaveTextContent("×");
    expect(clears.every((clear) => clear.getAttribute("type") === "button")).toBe(true);
  });

  it("shows no × for an empty blank, and one appears as soon as the blank has text", async () => {
    const user = userEvent.setup();
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(ok(page([listing({})]))));

    renderApp();
    await screen.findByText("123 Main St");
    expect(screen.queryByRole("button", { name: /^Remove filter/ })).not.toBeInTheDocument();

    await user.type(screen.getByLabelText("Keyword in description"), "pool");
    expect(screen.getByRole("button", { name: "Remove filter: “pool”" })).toBeInTheDocument();
  });

  it("clicking the × after the location searches again without the location, from page 1, and clears the Location input", async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn().mockImplementation(sampleApi);
    vi.stubGlobal("fetch", fetchMock);

    renderApp("/?location=Springfield&targetBudget=500000");
    await screen.findByRole("heading", { level: 2, name: "4 homes fit · sorted by fit" });

    await user.click(screen.getByRole("button", { name: "Remove filter: In Springfield" }));

    expect(await screen.findByRole("heading", { level: 2, name: "12 homes fit · sorted by fit" })).toBeInTheDocument();
    expect(lastRequestUrl(fetchMock)).toBe("/api/listings?targetBudget=500000&pageSize=12&page=1");
    expect(currentLocation()).toBe("/?targetBudget=500000");
    expect(screen.getByLabelText("Location")).toHaveValue("");
    expect(screen.getByLabelText("Target budget (USD)")).toHaveValue("500000");
  });

  it("moves focus to the cleared blank after a ×, so keyboard users keep their place", async () => {
    const user = userEvent.setup();
    vi.stubGlobal("fetch", vi.fn().mockImplementation(sampleApi));

    renderApp("/?location=Springfield&targetBudget=500000");
    await screen.findByRole("heading", { level: 2, name: "4 homes fit · sorted by fit" });

    await user.click(screen.getByRole("button", { name: "Remove filter: In Springfield" }));

    expect(screen.getByLabelText("Location")).toHaveFocus();
    await screen.findByRole("heading", { level: 2, name: "12 homes fit · sorted by fit" });
    expect(screen.getByLabelText("Location")).toHaveFocus();
  });

  it("clearing a blank from a later page starts again from page 1 with the other filters", async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn().mockImplementation(sampleApi);
    vi.stubGlobal("fetch", fetchMock);

    renderApp("/?location=Reston&targetBudget=500000&pageSize=6&page=2");
    await screen.findByText("7 Reston Pkwy");

    await user.click(screen.getByRole("button", { name: "Remove filter: Near $500,000" }));

    await waitFor(() => expect(lastRequestUrl(fetchMock)).toBe("/api/listings?location=Reston&pageSize=6&page=1"));
    expect(await screen.findByText("Showing 1–6 of 7 results · Page 1 of 2")).toBeInTheDocument();
    expect(currentLocation()).toBe("/?location=Reston&pageSize=6");
    expect(screen.getByLabelText("Target budget (USD)")).toHaveValue("");
    expect(screen.getByLabelText("Location")).toHaveValue("Reston");
  });

  it("changing Per page re-runs the search on screen from page 1 and leaves a rejected typed value in the form", async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn().mockImplementation((url: string) =>
      new URL(url, "http://localhost").searchParams.get("minPrice") === "abc"
        ? Promise.resolve(badRequest([{ field: "minPrice", message: "minPrice must be a number" }]))
        : sampleApi(url),
    );
    vi.stubGlobal("fetch", fetchMock);

    renderApp("/?location=Reston&targetBudget=500000&pageSize=6&page=2");
    await screen.findByText("7 Reston Pkwy");
    await user.type(screen.getByLabelText("Min price (USD)"), "abc");
    await user.click(screen.getByRole("button", { name: "Find homes" }));
    await screen.findByRole("alert");

    await user.selectOptions(screen.getByLabelText("Per page"), "24");

    expect(await screen.findByText("Showing 1–7 of 7 results · Page 1 of 1")).toBeInTheDocument();
    expect(lastRequestUrl(fetchMock)).toBe("/api/listings?location=Reston&targetBudget=500000&pageSize=24&page=1");
    expect(currentLocation()).toBe("/?location=Reston&targetBudget=500000&pageSize=24");
    expect(screen.getByLabelText("Per page")).toHaveValue("24");
    expect(screen.getByLabelText("Min price (USD)")).toHaveValue("abc");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("changing Per page on the unfiltered search pages the results on screen, not the typed form, and Search keeps it", async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn().mockImplementation(sampleApi);
    vi.stubGlobal("fetch", fetchMock);

    renderApp();
    await screen.findByRole("heading", { level: 2, name: "12 homes fit · sorted by fit" });
    await user.type(screen.getByLabelText("Location"), "Vienna");

    await user.selectOptions(screen.getByLabelText("Per page"), "6");

    expect(await screen.findByText("Showing 1–6 of 12 results · Page 1 of 2")).toBeInTheDocument();
    expect(cards()).toHaveLength(6);
    expect(lastRequestUrl(fetchMock)).toBe("/api/listings?pageSize=6&page=1");
    expect(currentLocation()).toBe("/?pageSize=6");
    expect(screen.getByLabelText("Location")).toHaveValue("Vienna");

    await user.click(screen.getByRole("button", { name: "Find homes" }));
    await waitFor(() => expect(lastRequestUrl(fetchMock)).toBe("/api/listings?location=Vienna&pageSize=6&page=1"));
  });

  it("shows the requested size in Per page while the new page loads, and keeps it once the page arrives", async () => {
    const user = userEvent.setup();
    const wider = deferred<Response>();
    const fetchMock = vi.fn().mockResolvedValueOnce(ok(page([listing({})], { total: 30, totalPages: 3 }))).mockReturnValueOnce(wider.promise);
    vi.stubGlobal("fetch", fetchMock);

    renderApp();
    await screen.findByText("123 Main St");
    expect(screen.getByLabelText("Per page")).toHaveValue("12");

    await user.selectOptions(screen.getByLabelText("Per page"), "24");

    await waitFor(() => expect(lastRequestUrl(fetchMock)).toBe("/api/listings?pageSize=24&page=1"));
    expect(screen.getByText("Loading listings…")).toBeInTheDocument();
    expect(screen.getByLabelText("Per page")).toHaveValue("24");
    expect(currentLocation()).toBe("/?pageSize=24");

    wider.resolve(ok(page([listing({ address: "Wider page" })], { pageSize: 25, total: 30, totalPages: 2 })));
    await screen.findByText("Wider page");
    expect(screen.getByLabelText("Per page")).toHaveValue("24");
    expect(screen.getByText("Showing 1–1 of 30 results · Page 1 of 2")).toBeInTheDocument();
  });

  it("keeps the requested size in Per page when that request is rejected, with the previous results still on screen", async () => {
    const user = userEvent.setup();
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(ok(page([listing({})])))
      .mockResolvedValueOnce(badRequest([{ field: "pageSize", message: "pageSize must be at most 20" }]));
    vi.stubGlobal("fetch", fetchMock);

    renderApp();
    await screen.findByText("123 Main St");

    await user.selectOptions(screen.getByLabelText("Per page"), "24");

    expect(await screen.findByRole("alert")).toHaveTextContent("Per page must be at most 20");
    expect(lastRequestUrl(fetchMock)).toBe("/api/listings?pageSize=24&page=1");
    expect(currentLocation()).toBe("/?pageSize=24");
    expect(screen.getByLabelText("Per page")).toHaveValue("24");
    // The header still describes the results on screen, which came from the 10-per-page request.
    expect(screen.getByText("123 Main St")).toBeInTheDocument();
    expect(screen.getByText("Showing 1–1 of 1 results · Page 1 of 1")).toBeInTheDocument();
  });

  it("shows six placeholder cards until the first results arrive, then dims the cards while a newer search loads", async () => {
    const user = userEvent.setup();
    const first = deferred<Response>();
    const second = deferred<Response>();
    vi.stubGlobal("fetch", vi.fn().mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise));

    const { container } = renderApp();

    const skeleton = container.querySelector(".card-grid[aria-hidden]");
    expect(skeleton).toHaveAttribute("aria-hidden", "true");
    expect(container.querySelectorAll(".card-grid[aria-hidden] > li")).toHaveLength(6);
    expect(screen.getByText("Loading listings…")).toBeInTheDocument();

    first.resolve(ok(page([listing({})])));
    await screen.findByText("123 Main St");
    expect(container.querySelector(".card-grid[aria-hidden]")).toBeNull();
    expect(screen.getByRole("list", { name: "Listings" })).not.toHaveClass("card-grid--busy");

    await user.click(screen.getByRole("button", { name: "Find homes" }));
    expect(screen.getByRole("list", { name: "Listings" })).toHaveClass("card-grid--busy");
    expect(container.querySelector(".card-grid[aria-hidden]")).toBeNull();

    second.resolve(ok(page([listing({ address: "Newer result" })])));
    await screen.findByText("Newer result");
    expect(screen.getByRole("list", { name: "Listings" })).not.toHaveClass("card-grid--busy");
  });

  it("shimmers behind a card photo until it has loaded", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(ok(page([listing({})]))));

    renderApp();
    await screen.findByText("123 Main St");

    const photo = within(cards()[0]).getByRole("img", { name: "Exterior of 123 Main St, Springfield" });
    const frame = photo.parentElement!;
    expect(frame).toHaveClass("photo-frame", "shimmer");
    expect(frame).not.toHaveClass("photo-frame--loaded");

    fireEvent.load(photo);

    expect(frame).toHaveClass("photo-frame", "photo-frame--loaded");
    expect(frame).not.toHaveClass("shimmer");
  });

  it("offers only the applicable ways out of an empty result, and Clear location searches again without the city", async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn().mockImplementation(sampleApi);
    vi.stubGlobal("fetch", fetchMock);

    renderApp("/?location=Nowhere");

    expect(await screen.findByRole("heading", { level: 2, name: "No homes in Nowhere fit yet." })).toBeInTheDocument();
    expect(emptyStateButtons()).toEqual(["Clear location", "Reset all filters"]);

    await user.click(screen.getByRole("button", { name: "Clear location" }));

    expect(await screen.findByRole("heading", { level: 2, name: "12 homes fit · sorted by fit" })).toBeInTheDocument();
    expect(lastRequestUrl(fetchMock)).toBe("/api/listings?pageSize=12&page=1");
    expect(currentLocation()).toBe("/");
    expect(screen.getByLabelText("Location")).toHaveValue("");
  });

  it("each empty-state action clears just its own filters and keeps the page size", async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn().mockImplementation(sampleApi);
    vi.stubGlobal("fetch", fetchMock);

    renderApp("/?minPrice=1&maxPrice=2&minBedrooms=4&location=Nowhere&keyword=pool&targetBudget=500000&pageSize=24");
    await screen.findByText(/^No homes (in .+ )?fit yet\.$/);
    expect(emptyStateButtons()).toEqual(["Clear location", "Widen price range", "Clear keyword", "Reset all filters"]);

    await user.click(screen.getByRole("button", { name: "Widen price range" }));
    await waitFor(() =>
      expect(lastRequestUrl(fetchMock)).toBe("/api/listings?minBedrooms=4&location=Nowhere&keyword=pool&targetBudget=500000&pageSize=24&page=1"),
    );
    expect(screen.getByLabelText("Min price (USD)")).toHaveValue("");
    expect(screen.getByLabelText("Max price (USD)")).toHaveValue("");
    await waitFor(() => expect(emptyStateButtons()).toEqual(["Clear location", "Clear keyword", "Reset all filters"]));

    await user.click(screen.getByRole("button", { name: "Clear keyword" }));
    await waitFor(() => expect(lastRequestUrl(fetchMock)).toBe("/api/listings?minBedrooms=4&location=Nowhere&targetBudget=500000&pageSize=24&page=1"));
    await waitFor(() => expect(emptyStateButtons()).toEqual(["Clear location", "Reset all filters"]));

    await user.click(screen.getByRole("button", { name: "Reset all filters" }));
    await waitFor(() => expect(lastRequestUrl(fetchMock)).toBe("/api/listings?pageSize=24&page=1"));
    expect(await screen.findByRole("heading", { level: 2, name: "12 homes fit · sorted by fit" })).toBeInTheDocument();
    expect(currentLocation()).toBe("/?pageSize=24");
    expect(screen.getByLabelText("Min bedrooms")).toHaveValue("");
    expect(screen.getByLabelText("Target budget (USD)")).toHaveValue("");
  });

  it.each([
    ["minPrice", "Min price (USD)", "/?minPrice=900000&location=Nowhere"],
    ["maxPrice", "Max price (USD)", "/?maxPrice=1&location=Nowhere"],
  ])("offers Widen price range when only %s is set, and it clears both price bounds", async (_field, label, path) => {
    const user = userEvent.setup();
    const fetchMock = vi.fn().mockImplementation(sampleApi);
    vi.stubGlobal("fetch", fetchMock);

    renderApp(path);
    await screen.findByText(/^No homes (in .+ )?fit yet\.$/);
    expect(emptyStateButtons()).toEqual(["Clear location", "Widen price range", "Reset all filters"]);
    expect(screen.getByLabelText(label)).not.toHaveValue("");

    await user.click(screen.getByRole("button", { name: "Widen price range" }));

    await waitFor(() => expect(lastRequestUrl(fetchMock)).toBe("/api/listings?location=Nowhere&pageSize=12&page=1"));
    expect(currentLocation()).toBe("/?location=Nowhere");
    expect(screen.getByLabelText("Min price (USD)")).toHaveValue("");
    expect(screen.getByLabelText("Max price (USD)")).toHaveValue("");
    await waitFor(() => expect(emptyStateButtons()).toEqual(["Clear location", "Reset all filters"]));
  });

  it("labels the × buttons from the typed text: money text the API accepts is formatted, padded text is trimmed", async () => {
    const fetchMock = vi.fn().mockImplementation(sampleApi);
    vi.stubGlobal("fetch", fetchMock);

    // "400000." (read as 400000) and "+500000"; "+" must be %2B in a query string.
    renderApp("/?location=%20Reston%20&minPrice=400000.&targetBudget=%2B500000");

    expect(await screen.findByRole("heading", { level: 2, name: "7 homes fit · sorted by fit" })).toBeInTheDocument();
    expect(lastRequestUrl(fetchMock)).toBe("/api/listings?minPrice=400000&location=Reston&targetBudget=%2B500000&pageSize=12&page=1");
    const clears = screen.getAllByRole("button", { name: /^Remove filter/ });
    expect(clears.map((clear) => clear.getAttribute("aria-label"))).toEqual(["Remove filter: In Reston", "Remove filter: Near $500,000", "Remove filter: From $400,000"]);
  });

  it("sums up an empty budget-only search as no homes near that budget, offering only a full reset", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(ok(page([]))));

    renderApp("/?targetBudget=500000");

    expect(await screen.findByRole("heading", { level: 2, name: "No homes fit these filters" })).toBeInTheDocument();
    expect(screen.getByText("0 results · Page 1 of 1")).toBeInTheDocument();
    expect(emptyStateButtons()).toEqual(["Reset all filters"]);
  });

  it("a × clicked after a rejected search drops the rejected typed value: it re-sends the search on screen minus that filter and clears the alert", async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn().mockImplementation((url: string) =>
      new URL(url, "http://localhost").searchParams.get("minPrice") === "abc"
        ? Promise.resolve(badRequest([{ field: "minPrice", message: "minPrice must be a number" }]))
        : sampleApi(url),
    );
    vi.stubGlobal("fetch", fetchMock);

    renderApp("/?location=Reston&targetBudget=500000");
    await screen.findByRole("heading", { level: 2, name: "7 homes fit · sorted by fit" });
    await user.type(screen.getByLabelText("Min price (USD)"), "abc");
    await user.click(screen.getByRole("button", { name: "Find homes" }));
    await screen.findByRole("alert");

    await user.click(screen.getByRole("button", { name: "Remove filter: Near $500,000" }));

    await waitFor(() => expect(lastRequestUrl(fetchMock)).toBe("/api/listings?location=Reston&pageSize=12&page=1"));
    await waitFor(() => expect(screen.queryByRole("alert")).not.toBeInTheDocument());
    expect(currentLocation()).toBe("/?location=Reston");
    // The form follows the search that was sent, so the rejected "abc" is gone.
    expect(screen.getByLabelText("Min price (USD)")).toHaveValue("");
    expect(screen.getByLabelText("Target budget (USD)")).toHaveValue("");
    expect(screen.getByLabelText("Location")).toHaveValue("Reston");
  });

  it("offers Go to page 1 on a page past the last one, with the same filters", async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn().mockImplementation(sampleApi);
    vi.stubGlobal("fetch", fetchMock);

    renderApp("/?location=Springfield&page=9");
    expect(await screen.findByText("This page is past the last page of results.")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Go to page 1" }));

    await screen.findByText("456 Oak Ave");
    expect(cards()).toHaveLength(4);
    expect(lastRequestUrl(fetchMock)).toBe("/api/listings?location=Springfield&pageSize=12&page=1");
    expect(currentLocation()).toBe("/?location=Springfield");
  });
});

describe("App sentence, index rows and footer", () => {
  it("reads as a sentence with the filled blanks, showing money as dollars until the blank is focused", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(ok(SPRINGFIELD_500K)));

    const { container } = renderApp("/?location=Springfield&targetBudget=500000");
    await screen.findByText("456 Oak Ave");

    const lead = container.querySelector(".sentence--lead")!;
    expect(lead.textContent).toContain("Show me homes in ");
    expect(screen.getByLabelText("Location")).toHaveValue("Springfield");
    // The input keeps the typed text; the dollars are a display overlay that gives way to the text on focus.
    expect(screen.getByLabelText("Target budget (USD)")).toHaveValue("500000");
    expect(lead.querySelector(".blank__display")).toHaveTextContent("$500,000");
    expect(screen.getByRole("button", { name: "Remove filter: In Springfield" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Remove filter: Near $500,000" })).toBeInTheDocument();

    await userEvent.setup().click(screen.getByLabelText("Target budget (USD)"));
    expect(lead.querySelector(".blank__display")).toBeNull();
  });

  it("submits with Enter from a blank on the second line of the sentence", async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn().mockResolvedValue(ok(page([listing({})])));
    vi.stubGlobal("fetch", fetchMock);

    renderApp();
    await screen.findByText("123 Main St");

    await user.type(screen.getByLabelText("Keyword in description"), "pets{Enter}");

    await waitFor(() => expect(lastRequestUrl(fetchMock)).toBe("/api/listings?keyword=pets&pageSize=12&page=1"));
    expect(currentLocation()).toBe("/?keyword=pets");
  });

  it("marks the offending blank, lists the message under the sentence and keeps the previous rows with the note", async () => {
    const user = userEvent.setup();
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValueOnce(ok(SPRINGFIELD_500K))
        .mockResolvedValueOnce(badRequest([{ field: "minPrice", message: "minPrice must be a number" }])),
    );

    renderApp("/?location=Springfield&targetBudget=500000");
    await screen.findByText("456 Oak Ave");

    await user.type(screen.getByLabelText("Min price (USD)"), "abc");
    await user.click(screen.getByRole("button", { name: "Find homes" }));

    const alert = await screen.findByRole("alert");
    const minPrice = screen.getByLabelText("Min price (USD)");
    expect(minPrice).toHaveAttribute("aria-invalid", "true");
    expect(minPrice).toHaveAttribute("aria-describedby", alert.id);
    expect(minPrice.closest(".blank")).toHaveAttribute("data-invalid", "true");
    expect(screen.getByLabelText("Max price (USD)").closest(".blank")).not.toHaveAttribute("data-invalid");
    expect(alert).toHaveTextContent("The results below are from your previous search.");
    expect(cards()).toHaveLength(4);
  });

  it("numbers the rows by rank in the whole result set, so page 2 of 12 per page starts at 13", async () => {
    const second = page(SAMPLE_HOMES.slice(0, 4), { page: 2, pageSize: 12, total: 16, totalPages: 2 });
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(ok(second)));

    renderApp("/?page=2");
    await screen.findByText("456 Oak Ave");

    expect(cards().map((card) => card.querySelector(".listing-card__rank")?.textContent)).toEqual(["13", "14", "15", "16"]);
  });

  it("numbers the first page from 01", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(ok(SPRINGFIELD_500K)));

    renderApp("/?location=Springfield&targetBudget=500000");
    await screen.findByText("456 Oak Ave");

    expect(cards().map((card) => card.querySelector(".listing-card__rank")?.textContent)).toEqual(["01", "02", "03", "04"]);
  });

  it("writes each row's reason: over (signal), under (cobalt), exact and today (ink), and just the age without a budget", async () => {
    const homes = [
      listing({ id: "R1", address: "1 Over St", price: 525000, listedDate: "2026-09-02" }),
      listing({ id: "R2", address: "2 Under St", price: 450000, listedDate: "2026-08-29" }),
      listing({ id: "R3", address: "3 Exact St", price: 500000, listedDate: "2026-10-22" }),
      listing({ id: "R4", address: "4 Today St", price: 500000, listedDate: "2026-10-23" }),
    ];
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(ok(page(homes))));

    renderApp("/?targetBudget=500000");
    await screen.findByText("1 Over St");

    const reasons = cards().map((card) => card.querySelector(".listing-card__reason")!);
    expect(reasons.map((reason) => reason.textContent)).toEqual([
      "$25k over · listed 51 days ago",
      "$50k under · listed 55 days ago",
      "on budget · listed 1 day ago",
      "on budget · listed today",
    ]);
    expect(reasons.map((reason) => reason.className)).toEqual([
      "listing-card__reason reason--over",
      "listing-card__reason reason--under",
      "listing-card__reason reason--exact",
      "listing-card__reason reason--exact",
    ]);
  });

  it("gives only the age when the search had no budget", async () => {
    const unscored = listing({ listedDate: "2026-09-02", scoreBreakdown: { budget: null, recency: 0.7 } });
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(ok(page([unscored]))));

    renderApp();
    await screen.findByText("123 Main St");

    const reason = cards()[0].querySelector(".listing-card__reason")!;
    expect(reason).toHaveTextContent(/^listed 51 days ago$/);
    expect(reason).toHaveClass("reason--none");
  });

  it("counts days from the response's reference date, not from today", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(ok({ ...SPRINGFIELD_500K, referenceDate: "2026-10-25" })));

    renderApp("/?location=Springfield&targetBudget=500000");
    await screen.findByText("456 Oak Ave");

    expect(cards()[0].querySelector(".listing-card__reason")).toHaveTextContent("$25k over · listed 57 days ago");
  });

  it("puts the footer on the search page, with the reference date once a response has arrived", async () => {
    const pending = deferred<Response>();
    vi.stubGlobal("fetch", vi.fn().mockReturnValue(pending.promise));

    renderApp();
    expect(screen.getByRole("contentinfo")).toHaveTextContent(/^Listings from MLS_A and MLS_B$/);

    pending.resolve(ok(page([listing({})])));
    await screen.findByText("123 Main St");
    expect(screen.getByRole("contentinfo")).toHaveTextContent("Listings from MLS_A and MLS_B · fit measured from Oct 23, 2026 (today, UTC)");
  });

  it("names the wordmark and the sentence heading", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(ok(page([listing({})]))));

    renderApp();
    await screen.findByText("123 Main St");

    expect(screen.getByRole("link", { name: "fitfield" })).toHaveAttribute("href", "/");
    expect(screen.getByRole("heading", { level: 1, name: "Find a home that fits" })).toBeInTheDocument();
  });
});

// The same four homes with the list dates the README's walkthrough uses (A2 listed 51 days before 2026-10-23).
// The four Springfield homes placed around Springfield, VA, in fit order, as the Map asks for them.
const MAP_500K = page(
  SPRINGFIELD_500K.items.map((item, index) => ({
    ...item,
    latitude: [38.7791, 38.7795, 38.74, 38.7514][index],
    longitude: [-77.1901, -77.1855, -77.199, -77.2082][index],
  })),
  { pageSize: 100 },
);
const MAP_PATH = "/?location=Springfield&targetBudget=500000&view=map";
const FIT_ADDRESSES = ["456 Oak Ave", "456 Oak Avenue", "123 Main Street, Unit 4B", "123 Main St, Apt 4B"];

/** The map's markers (the HomesMap stand-in's buttons), in the order the map was handed the homes. */
function markers(): HTMLElement[] {
  return within(screen.getByTestId("homes-map")).queryAllByRole("button");
}

function markerAddresses(): string[] {
  return markers().map((marker) => (marker.textContent ?? "").replace(/^Marker: /, ""));
}

function homesList(): HTMLElement {
  return screen.getByRole("list", { name: "Homes on the map" });
}

/** The side panel's rows, in the panel's order. */
function mapRows(): HTMLElement[] {
  return within(homesList()).getAllByRole("listitem");
}

function rowAddresses(): Array<string | null | undefined> {
  return mapRows().map((row) => row.querySelector(".map-row__address")?.textContent);
}

function rowRanks(): Array<string | null | undefined> {
  return mapRows().map((row) => row.querySelector(".map-row__no")?.textContent);
}

/** A panel row's select button, by the address its name starts with. */
function rowButton(address: string): HTMLElement {
  return within(homesList()).getByRole("button", { name: (name) => name.startsWith(`${address}, `) });
}

function mapFetch(response: SearchResponse = MAP_500K) {
  const fetchMock = vi.fn().mockImplementation((url: string) => Promise.resolve(ok(url.startsWith("/api/listings/MLS_") ? A2_DETAIL : response)));
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

describe("App map view", () => {
  it("opens in the Map when the URL says view=map, asking for every match in one page of 100 and leaving the URL as it is", async () => {
    const fetchMock = mapFetch();

    renderApp("/?location=Springfield&targetBudget=500000&pageSize=6&page=2", "map");

    await waitFor(() => expect(markers()).toHaveLength(4));
    expect(lastRequestUrl(fetchMock)).toBe("/api/listings?location=Springfield&targetBudget=500000&pageSize=100&page=1");
    expect(currentLocation()).toBe("/?location=Springfield&targetBudget=500000&pageSize=6&page=2&view=map");
    const toggle = screen.getByRole("group", { name: "View" });
    expect(within(toggle).getAllByRole("button").map((button) => button.textContent)).toEqual(["Map", "List"]);
    expect(within(toggle).getByRole("button", { name: "Map" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("heading", { level: 2, name: "4 homes fit · sorted by fit" })).toBeInTheDocument();
    // The Map keeps the one-row header: no layout, order or page size to choose, and no paging.
    expect(screen.queryByRole("group", { name: "Layout" })).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Sort")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Per page")).not.toBeInTheDocument();
    expect(screen.queryByRole("navigation", { name: "Pagination" })).not.toBeInTheDocument();
    expect(screen.queryByText(/^Showing/)).not.toBeInTheDocument();
  });

  it("plots every home and lists the same homes beside the map by fit, each with rank, thumbnail, address and city, price and fit", async () => {
    mapFetch();

    renderInView(MAP_PATH);
    await waitFor(() => expect(markers()).toHaveLength(4));

    expect(markerAddresses()).toEqual(FIT_ADDRESSES);
    expect(markers().map((marker) => marker.dataset.rank)).toEqual(["1", "2", "3", "4"]);
    expect(screen.getByRole("heading", { level: 3, name: "By fit" })).toBeInTheDocument();
    expect(rowAddresses()).toEqual(FIT_ADDRESSES);
    expect(rowRanks()).toEqual(["01", "02", "03", "04"]);
    const first = within(mapRows()[0]);
    expect(first.getByText("Springfield, VA")).toBeInTheDocument();
    expect(first.getByText("$525,000")).toBeInTheDocument();
    expect(first.getByText("85% fit")).toBeInTheDocument();
    expect(first.getByRole("button", { name: "456 Oak Ave, Springfield, VA, $525,000, 85% fit" })).toBeInTheDocument();
    expect(mapRows()[0].querySelector("img")).toHaveAttribute("src", "/api/photos/MLS_A-A2-exterior.jpg");
    for (const row of mapRows()) expect(row.querySelector("button a, a button")).toBeNull();
    // No distances until the user asks to be located.
    expect(screen.queryByText(/ mi$/)).not.toBeInTheDocument();
    expect(markers().every((marker) => marker.dataset.distance === undefined)).toBe(true);
  });

  it("selects from either side: a row marks itself and its marker; either way the opened row scrolls into view", async () => {
    const user = userEvent.setup();
    const scrollIntoView = vi.fn();
    Object.defineProperty(HTMLElement.prototype, "scrollIntoView", { value: scrollIntoView, configurable: true, writable: true });
    try {
      mapFetch();
      renderInView(MAP_PATH);
      await waitFor(() => expect(markers()).toHaveLength(4));
      expect(markers().filter((marker) => marker.getAttribute("aria-pressed") === "true")).toHaveLength(0);
      expect(within(homesList()).queryAllByRole("button", { current: true })).toHaveLength(0);

      await user.click(rowButton("123 Main Street, Unit 4B"));
      expect(within(homesList()).getAllByRole("button", { current: true })).toEqual([rowButton("123 Main Street, Unit 4B")]);
      expect(mapRows()[2].firstElementChild).toHaveClass("map-row--selected");
      expect(screen.getByRole("button", { name: "Marker: 123 Main Street, Unit 4B" })).toHaveAttribute("aria-pressed", "true");
      expect(scrollIntoView).toHaveBeenCalledTimes(1);
      expect(scrollIntoView.mock.contexts[0]).toBe(mapRows()[2]);
      scrollIntoView.mockClear();

      await user.click(screen.getByRole("button", { name: "Marker: 456 Oak Ave" }));
      expect(within(homesList()).getAllByRole("button", { current: true })).toEqual([rowButton("456 Oak Ave")]);
      expect(screen.getByRole("button", { name: "Marker: 456 Oak Ave" })).toHaveAttribute("aria-pressed", "true");
      expect(screen.getByRole("button", { name: "Marker: 123 Main Street, Unit 4B" })).toHaveAttribute("aria-pressed", "false");
      expect(scrollIntoView).toHaveBeenCalledTimes(1);
      expect(scrollIntoView.mock.contexts[0]).toBe(mapRows()[0]);
      expect(scrollIntoView).toHaveBeenCalledWith({ block: "nearest", behavior: "smooth" });
    } finally {
      delete (HTMLElement.prototype as { scrollIntoView?: unknown }).scrollIntoView;
    }
  });

  it("opens the clicked row into its mini view, one at a time, with the facts, reason, status, date, description and a link carrying the search", async () => {
    const user = userEvent.setup();
    mapFetch();
    renderInView(MAP_PATH);
    await waitFor(() => expect(markers()).toHaveLength(4));
    expect(rowButton("456 Oak Ave")).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("region", { name: /^Details for / })).toBeNull();

    await user.click(rowButton("456 Oak Ave"));

    expect(rowButton("456 Oak Ave")).toHaveAttribute("aria-expanded", "true");
    expect(rowButton("456 Oak Avenue")).toHaveAttribute("aria-expanded", "false");
    const details = screen.getByRole("region", { name: "Details for 456 Oak Ave" });
    expect(rowButton("456 Oak Ave")).toHaveAttribute("aria-controls", details.id);
    expect(within(details).getByText("3 bd · 2 ba · 1,450 sq ft · $362/sq ft")).toBeInTheDocument();
    expect(details.querySelector(".map-details__reason")).toHaveTextContent(/^\$25k over · listed 55 days ago$/);
    expect(details).toHaveAttribute("aria-live", "off");
    expect(within(details).getByText("Status").nextElementSibling).toHaveTextContent("Active");
    expect(within(details).getByText("Listed").nextElementSibling).toHaveTextContent("Aug 29, 2026");
    expect(within(details).getByText("Bright condo")).toBeInTheDocument();
    expect(within(details).queryByText("From you")).toBeNull();
    expect(within(details).getByRole("link", { name: /^Open home →/ })).toHaveAttribute("href", "/listing/MLS_A/A2?location=Springfield&targetBudget=500000&view=map");
    // One link per home on screen: the open row's small link gives way to the pill.
    expect(screen.getAllByRole("link", { name: /^Open home → 456 Oak Ave/ })).toHaveLength(2);
    expect(screen.getAllByRole("link", { name: "Open home → 456 Oak Ave" })).toHaveLength(1);

    await user.click(rowButton("456 Oak Avenue"));
    expect(rowButton("456 Oak Ave")).toHaveAttribute("aria-expanded", "false");
    expect(screen.getAllByRole("region", { name: /^Details for / })).toHaveLength(1);
    expect(screen.getByRole("region", { name: "Details for 456 Oak Avenue" })).toBeInTheDocument();
  });

  it("opens a home's row when its marker is clicked", async () => {
    const user = userEvent.setup();
    mapFetch();
    renderInView(MAP_PATH);
    await waitFor(() => expect(markers()).toHaveLength(4));

    await user.click(screen.getByRole("button", { name: "Marker: 456 Oak Avenue" }));

    expect(rowButton("456 Oak Avenue")).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("region", { name: "Details for 456 Oak Avenue" })).toBeInTheDocument();
  });

  it("clicking the marker of the already-open home scrolls its row back into view", async () => {
    const user = userEvent.setup();
    const scrollIntoView = vi.fn();
    Object.defineProperty(HTMLElement.prototype, "scrollIntoView", { value: scrollIntoView, configurable: true, writable: true });
    try {
      mapFetch();
      renderInView(MAP_PATH);
      await waitFor(() => expect(markers()).toHaveLength(4));
      await user.click(screen.getByRole("button", { name: "Marker: 456 Oak Ave" }));
      expect(scrollIntoView).toHaveBeenCalledTimes(1);
      scrollIntoView.mockClear();

      await user.click(screen.getByRole("button", { name: "Marker: 456 Oak Ave" }));
      expect(rowButton("456 Oak Ave")).toHaveAttribute("aria-expanded", "true");
      expect(scrollIntoView).toHaveBeenCalledTimes(1);
      expect(scrollIntoView.mock.contexts[0]).toBe(mapRows()[0]);
    } finally {
      delete (HTMLElement.prototype as { scrollIntoView?: unknown }).scrollIntoView;
    }
  });

  it("a row taller than the panel scrolls the panel alone to the row's top, not the window", async () => {
    const user = userEvent.setup();
    const scrollIntoView = vi.fn();
    const scrollTo = vi.fn();
    Object.defineProperty(HTMLElement.prototype, "scrollIntoView", { value: scrollIntoView, configurable: true, writable: true });
    Object.defineProperty(HTMLElement.prototype, "scrollTo", { value: scrollTo, configurable: true, writable: true });
    // jsdom defines offsetHeight on HTMLElement.prototype itself, so it is put back afterwards, not deleted.
    const offsetHeight = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "offsetHeight");
    Object.defineProperty(HTMLElement.prototype, "offsetHeight", { get: () => 900, configurable: true });
    Object.defineProperty(HTMLElement.prototype, "clientHeight", { get: () => 400, configurable: true });
    try {
      mapFetch();
      renderInView(MAP_PATH);
      await waitFor(() => expect(markers()).toHaveLength(4));

      await user.click(rowButton("456 Oak Ave"));

      expect(scrollIntoView).not.toHaveBeenCalled();
      expect(scrollTo).toHaveBeenCalledTimes(1);
      expect(scrollTo.mock.contexts[0]).toBe(document.querySelector(".map-view__panel"));
      expect(scrollTo).toHaveBeenCalledWith({ top: 0, behavior: "smooth" });
    } finally {
      delete (HTMLElement.prototype as { scrollIntoView?: unknown }).scrollIntoView;
      delete (HTMLElement.prototype as { scrollTo?: unknown }).scrollTo;
      if (offsetHeight) Object.defineProperty(HTMLElement.prototype, "offsetHeight", offsetHeight);
      else delete (HTMLElement.prototype as { offsetHeight?: unknown }).offsetHeight;
      // clientHeight lives on Element.prototype, so deleting the shadow restores it.
      delete (HTMLElement.prototype as { clientHeight?: unknown }).clientHeight;
    }
  });

  it("a second click on the open row closes it and clears the selection on the map", async () => {
    const user = userEvent.setup();
    mapFetch();
    renderInView(MAP_PATH);
    await waitFor(() => expect(markers()).toHaveLength(4));

    await user.click(rowButton("456 Oak Avenue"));
    await user.click(rowButton("456 Oak Avenue"));

    expect(rowButton("456 Oak Avenue")).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("region", { name: /^Details for / })).toBeNull();
    expect(within(homesList()).queryAllByRole("button", { current: true })).toHaveLength(0);
    expect(markers().filter((marker) => marker.getAttribute("aria-pressed") === "true")).toHaveLength(0);
  });

  it("Escape inside the open row closes it and puts focus on its header", async () => {
    const user = userEvent.setup();
    mapFetch();
    renderInView(MAP_PATH);
    await waitFor(() => expect(markers()).toHaveLength(4));

    await user.click(rowButton("456 Oak Avenue"));
    const link = within(screen.getByRole("region", { name: "Details for 456 Oak Avenue" })).getByRole("link", { name: /^Open home →/ });
    link.focus();
    await user.keyboard("{Escape}");

    expect(rowButton("456 Oak Avenue")).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("region", { name: /^Details for / })).toBeNull();
    expect(rowButton("456 Oak Avenue")).toHaveFocus();
    expect(markers().filter((marker) => marker.getAttribute("aria-pressed") === "true")).toHaveLength(0);
  });

  it("shows how far the open home is from you once located, and not before", async () => {
    const user = userEvent.setup();
    stubGeolocation(located);
    mapFetch();
    renderInView(MAP_PATH);
    await waitFor(() => expect(markers()).toHaveLength(4));

    await user.click(rowButton("456 Oak Ave"));
    expect(within(screen.getByRole("region", { name: "Details for 456 Oak Ave" })).queryByText("From you")).toBeNull();

    await user.click(locateButton());
    const details = screen.getByRole("region", { name: "Details for 456 Oak Ave" });
    expect(within(details).getByText("From you").nextElementSibling).toHaveTextContent("2.1 mi");
  });

  it("under prefers-reduced-motion, a marker's row scrolls into view instantly", async () => {
    const user = userEvent.setup();
    const scrollIntoView = vi.fn();
    Object.defineProperty(HTMLElement.prototype, "scrollIntoView", { value: scrollIntoView, configurable: true, writable: true });
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: query.includes("prefers-reduced-motion"), media: query, addEventListener() {}, removeEventListener() {} }));
    try {
      mapFetch();
      renderInView(MAP_PATH);
      await waitFor(() => expect(markers()).toHaveLength(4));

      await user.click(screen.getByRole("button", { name: "Marker: 123 Main St, Apt 4B" }));
      expect(scrollIntoView).toHaveBeenCalledWith({ block: "nearest", behavior: "auto" });
    } finally {
      delete (HTMLElement.prototype as { scrollIntoView?: unknown }).scrollIntoView;
    }
  });

  it("opens a home from its row's link with the Map search, and the detail page (mini fit field and map included) leads back to the Map", async () => {
    const user = userEvent.setup();
    mapFetch();

    renderInView(MAP_PATH);
    await waitFor(() => expect(markers()).toHaveLength(4));

    const open = screen.getByRole("link", { name: "Open home → 456 Oak Ave" });
    expect(open).toHaveAttribute("href", "/listing/MLS_A/A2?location=Springfield&targetBudget=500000&view=map");
    await user.click(open);

    expect(await screen.findByRole("heading", { level: 1, name: "456 Oak Ave" })).toBeInTheDocument();
    expect(currentLocation()).toBe("/listing/MLS_A/A2?location=Springfield&targetBudget=500000&view=map");
    expect(document.querySelector(".mini-field")).not.toBeNull();
    expect(screen.getByTitle("Map of 456 Oak Ave, Springfield")).toBeInTheDocument();

    await user.click(screen.getByRole("link", { name: /^Back to/ }));
    await waitFor(() => expect(markers()).toHaveLength(4));
    expect(currentLocation()).toBe(MAP_PATH);
    expect(screen.getByRole("button", { name: "Map" })).toHaveAttribute("aria-pressed", "true");
  });

  it("says when more homes matched than the map plots", async () => {
    const hundred = page(
      Array.from({ length: 100 }, (_, index) => listing({ id: `H${index + 1}`, address: `${index + 1} Long Road` })),
      { total: 140, pageSize: 100, totalPages: 2 },
    );
    mapFetch(hundred);

    renderApp("/?targetBudget=500000", "map");
    await waitFor(() => expect(markers()).toHaveLength(100));

    expect(screen.getByRole("heading", { level: 2, name: "140 homes fit · sorted by fit" })).toBeInTheDocument();
    expect(screen.getByText("Showing the top 100 of 140 homes")).toBeInTheDocument();
    expect(mapRows()).toHaveLength(100);
  });

  it("needs no budget: without one each home's fit is the API's recency-only score, shown as the cards show it", async () => {
    const recencyOnly = page(
      MAP_500K.items.map((item) => ({ ...item, relevanceScore: item.scoreBreakdown.recency, scoreBreakdown: { budget: null, recency: item.scoreBreakdown.recency } })),
      { pageSize: 100 },
    );
    const fetchMock = mapFetch(recencyOnly);

    renderApp("/?location=Springfield", "map");
    await waitFor(() => expect(markers()).toHaveLength(4));

    expect(lastRequestUrl(fetchMock)).toBe("/api/listings?location=Springfield&pageSize=100&page=1");
    expect(mapRows().map((row) => row.querySelector(".fit-badge__value")?.textContent)).toEqual(["72% fit", "70% fit", "68% fit", "69% fit"]);
    expect(screen.getByRole("button", { name: "Use my location" })).toBeInTheDocument();
  });

  it("shows a hairline box the size of the map, and no markers, while the first Map results load", async () => {
    const gate = deferred<Response>();
    vi.stubGlobal("fetch", vi.fn().mockReturnValueOnce(gate.promise));

    const { container } = renderInView(MAP_PATH);

    expect(screen.getByText("Loading listings…")).toBeInTheDocument();
    expect(container.querySelector(".map-skeleton")).toHaveAttribute("aria-hidden", "true");
    expect(screen.queryByTestId("homes-map")).not.toBeInTheDocument();
    expect(container.querySelector(".card-grid, .index-list")).toBeNull();

    await act(async () => gate.resolve(ok(MAP_500K)));
    await waitFor(() => expect(markers()).toHaveLength(4));
    expect(container.querySelector(".map-skeleton")).toBeNull();
  });
});

const YOU = { latitude: 38.7516, longitude: -77.2085 };
const FAR = { latitude: 39.2904, longitude: -76.6122 };
const NEAREST_FIRST = ["123 Main St, Apt 4B", "123 Main Street, Unit 4B", "456 Oak Ave", "456 Oak Avenue"];

type GetCurrentPosition = (success: PositionCallback, failure?: PositionErrorCallback | null, options?: PositionOptions) => void;

/** Puts a geolocation API on navigator (jsdom has none) whose getCurrentPosition does what `answer` does. */
function stubGeolocation(answer: GetCurrentPosition) {
  const getCurrentPosition = vi.fn(answer);
  Object.defineProperty(navigator, "geolocation", { value: { getCurrentPosition, watchPosition: vi.fn(), clearWatch: vi.fn() }, configurable: true });
  return getCurrentPosition;
}

function positionAt(coords: { latitude: number; longitude: number }): GeolocationPosition {
  return { coords: { ...coords, accuracy: 1200, altitude: null, altitudeAccuracy: null, heading: null, speed: null }, timestamp: Date.now() } as unknown as GeolocationPosition;
}

const located: GetCurrentPosition = (success) => success(positionAt(YOU));

/** A geolocation API that holds every request until the test answers it: `pending[n]` holds the n-th request's callbacks. */
function stubDeferredGeolocation() {
  const pending: Array<{ success: PositionCallback; failure?: PositionErrorCallback | null }> = [];
  const getCurrentPosition = stubGeolocation((success, failure) => {
    pending.push({ success, failure });
  });
  return { getCurrentPosition, pending };
}

function locateButton(): HTMLElement {
  return screen.getByRole("button", { name: "Use my location" });
}

/** The location control's status line (the test's own LocationProbe is an <output>, a status too). */
function locationStatus(): HTMLElement {
  return within(locateButton().closest<HTMLElement>(".map-locate")!).getByRole("status");
}

describe("App map location", () => {
  afterEach(() => {
    Reflect.deleteProperty(navigator, "geolocation");
    Reflect.deleteProperty(window, "isSecureContext");
    // The Storage and console spies, restored even when a test fails before its end.
    vi.restoreAllMocks();
  });

  it("asks the browser only when Use my location is clicked, for a coarse fix up to a minute old within 10 seconds", async () => {
    const user = userEvent.setup();
    const getCurrentPosition = stubGeolocation(() => {});
    mapFetch();

    renderInView(MAP_PATH);
    await waitFor(() => expect(markers()).toHaveLength(4));
    expect(getCurrentPosition).not.toHaveBeenCalled();
    expect(locateButton()).toBeEnabled();
    expect(locationStatus()).toBeEmptyDOMElement();

    await user.click(locateButton());

    expect(getCurrentPosition).toHaveBeenCalledTimes(1);
    expect(getCurrentPosition.mock.calls[0][2]).toEqual({ enableHighAccuracy: false, timeout: 10000, maximumAge: 60000 });
    expect(locationStatus()).toHaveTextContent("Finding you…");
    expect(document.querySelector("[data-you]")).toBeNull();
  });

  it("when the browser never answers, keeps Finding you… with the button enabled; another click asks again, and only the latest click's answer counts, none after Forget", async () => {
    const user = userEvent.setup();
    const { getCurrentPosition, pending } = stubDeferredGeolocation();
    mapFetch();

    renderInView(MAP_PATH);
    await waitFor(() => expect(markers()).toHaveLength(4));
    await user.click(locateButton());
    expect(locationStatus()).toHaveTextContent("Finding you…");
    expect(locateButton()).toBeEnabled();

    await user.click(locateButton());
    expect(getCurrentPosition).toHaveBeenCalledTimes(2);
    expect(locationStatus()).toHaveTextContent("Finding you…");

    // The first click's answer comes late, from somewhere else: the second click superseded it.
    act(() => pending[0].success(positionAt(FAR)));
    expect(locationStatus()).toHaveTextContent("Finding you…");
    expect(document.querySelector("[data-you]")).toBeNull();

    act(() => pending[1].success(positionAt(YOU)));
    expect(locationStatus()).toHaveTextContent("Distances from your location");
    expect(document.querySelector("[data-you]")).toHaveAttribute("data-you", "38.7516,-77.2085");

    // After Forget nothing brings a status or the position back: not the first click's failure, later still, nor the
    // second click's callback firing again.
    await user.click(screen.getByRole("button", { name: "Forget" }));
    act(() => {
      pending[0].failure?.({ code: 1, message: "" } as unknown as GeolocationPositionError);
      pending[1].success(positionAt(YOU));
    });
    expect(locationStatus()).toBeEmptyDOMElement();
    expect(document.querySelector("[data-you]")).toBeNull();
    expect(rowAddresses()).toEqual(FIT_ADDRESSES);
  });

  it("drops an answer that arrives after the search page was left: back on it, no You dot, an idle control and the rows by fit", async () => {
    const errors = vi.spyOn(console, "error");
    const user = userEvent.setup();
    const { getCurrentPosition, pending } = stubDeferredGeolocation();
    mapFetch();

    renderInView(MAP_PATH);
    await waitFor(() => expect(markers()).toHaveLength(4));
    await user.click(locateButton());
    expect(locationStatus()).toHaveTextContent("Finding you…");
    await user.click(screen.getByRole("link", { name: "Open home → 456 Oak Ave" }));
    expect(await screen.findByRole("heading", { level: 1, name: "456 Oak Ave" })).toBeInTheDocument();
    // The answer arrives while the listing's page is on screen.
    act(() => pending[0].success(positionAt(YOU)));
    await user.click(screen.getByRole("button", { name: "Browser back" }));
    await waitFor(() => expect(markers()).toHaveLength(4));
    await settled();

    expect(document.querySelector("[data-you]")).toBeNull();
    expect(locationStatus()).toBeEmptyDOMElement();
    expect(locateButton()).toBeEnabled();
    expect(screen.getByRole("heading", { level: 3, name: "By fit" })).toBeInTheDocument();
    expect(rowAddresses()).toEqual(FIT_ADDRESSES);

    // Asked again on the new page, the old page's callback firing again cannot complete the new request.
    await user.click(locateButton());
    expect(getCurrentPosition).toHaveBeenCalledTimes(2);
    act(() => pending[0].success(positionAt(YOU)));
    expect(locationStatus()).toHaveTextContent("Finding you…");
    expect(document.querySelector("[data-you]")).toBeNull();
    act(() => pending[1].success(positionAt(YOU)));
    expect(locationStatus()).toHaveTextContent("Distances from your location");
    expect(rowAddresses()).toEqual(NEAREST_FIRST);
    expect(errors).not.toHaveBeenCalled();
  });

  it("keeps the selected home through the nearest-first reorder and Forget, in the panel and on the map", async () => {
    const user = userEvent.setup();
    stubGeolocation(located);
    mapFetch();
    const current = () => within(homesList()).getAllByRole("button", { current: true });
    const pressed = () => markers().filter((marker) => marker.getAttribute("aria-pressed") === "true");

    renderInView(MAP_PATH);
    await waitFor(() => expect(markers()).toHaveLength(4));
    await user.click(rowButton("456 Oak Avenue"));
    expect(current()).toEqual([rowButton("456 Oak Avenue")]);

    await user.click(locateButton());
    expect(rowAddresses()).toEqual(NEAREST_FIRST);
    expect(current()).toEqual([rowButton("456 Oak Avenue")]);
    expect(pressed()).toEqual([screen.getByRole("button", { name: "Marker: 456 Oak Avenue" })]);

    await user.click(screen.getByRole("button", { name: "Forget" }));
    expect(rowAddresses()).toEqual(FIT_ADDRESSES);
    expect(current()).toEqual([rowButton("456 Oak Avenue")]);
    expect(pressed()).toEqual([screen.getByRole("button", { name: "Marker: 456 Oak Avenue" })]);
  });

  it("once located: the You dot, a distance on every row and for every marker, rows nearest first; Forget undoes all of it", async () => {
    const user = userEvent.setup();
    stubGeolocation(located);
    mapFetch();

    renderInView(MAP_PATH);
    await waitFor(() => expect(markers()).toHaveLength(4));
    await user.click(locateButton());

    expect(locationStatus()).toHaveTextContent("Distances from your location");
    expect(document.querySelector("[data-you]")).toHaveAttribute("data-you", "38.7516,-77.2085");
    expect(screen.getByRole("heading", { level: 3, name: "Nearest first" })).toBeInTheDocument();
    expect(rowAddresses()).toEqual(NEAREST_FIRST);
    // One decimal; the home a few yards away reads 0.1 mi, never 0.0.
    expect(mapRows().map((row) => row.querySelector(".map-row__distance")?.textContent)).toEqual(["0.1 mi", "1.0 mi", "2.1 mi", "2.3 mi"]);
    // Each row keeps its fit rank; only the order changes.
    expect(rowRanks()).toEqual(["04", "03", "01", "02"]);
    expect(rowButton("123 Main St, Apt 4B")).toHaveAccessibleName("123 Main St, Apt 4B, Springfield, VA, $450,000, 77% fit, 0.1 mi");
    // The map is handed the same distances for its popups, and keeps the homes in fit order.
    expect(markerAddresses()).toEqual(FIT_ADDRESSES);
    expect(markers().map((marker) => Number(marker.dataset.distance).toFixed(1))).toEqual(["2.1", "2.3", "1.0", "0.0"]);

    await user.click(screen.getByRole("button", { name: "Forget" }));

    expect(document.querySelector("[data-you]")).toBeNull();
    expect(screen.getByRole("heading", { level: 3, name: "By fit" })).toBeInTheDocument();
    expect(rowAddresses()).toEqual(FIT_ADDRESSES);
    expect(screen.queryByText(/ mi$/)).not.toBeInTheDocument();
    expect(markers().every((marker) => marker.dataset.distance === undefined)).toBe(true);
    expect(locationStatus()).toBeEmptyDOMElement();
    expect(screen.queryByRole("button", { name: "Forget" })).not.toBeInTheDocument();
    expect(locateButton()).toHaveFocus();
  });

  it.each([
    ["declined (code 1)", 1, "Location access was declined. Allow it in the browser to see distances."],
    ["unavailable (code 2)", 2, "Your browser could not find your location."],
    ["timed out (code 3)", 3, "Your browser could not find your location."],
  ])("when the position is %s: says so, can be asked again, and leaves the map usable", async (_case, code, message) => {
    const user = userEvent.setup();
    const getCurrentPosition = stubGeolocation((_success, failure) => failure?.({ code, message: "" } as unknown as GeolocationPositionError));
    mapFetch();

    renderInView(MAP_PATH);
    await waitFor(() => expect(markers()).toHaveLength(4));
    await user.click(locateButton());

    expect(locationStatus()).toHaveTextContent(message);
    expect(locateButton()).toBeEnabled();
    expect(document.querySelector("[data-you]")).toBeNull();
    expect(screen.getByRole("heading", { level: 3, name: "By fit" })).toBeInTheDocument();
    expect(rowAddresses()).toEqual(FIT_ADDRESSES);
    expect(screen.queryByText(/ mi$/)).not.toBeInTheDocument();

    await user.click(rowButton("456 Oak Avenue"));
    expect(rowButton("456 Oak Avenue")).toHaveAttribute("aria-current", "true");
    expect(screen.getByRole("button", { name: "Marker: 456 Oak Avenue" })).toHaveAttribute("aria-pressed", "true");

    await user.click(locateButton());
    expect(getCurrentPosition).toHaveBeenCalledTimes(2);
  });

  it.each([
    ["the browser has no geolocation API", () => null],
    [
      "the page is not a secure context",
      () => {
        const getCurrentPosition = stubGeolocation(located);
        Object.defineProperty(window, "isSecureContext", { value: false, configurable: true });
        return getCurrentPosition;
      },
    ],
  ])("when %s: says the browser could not find the location and disables the button", async (_case, arrange) => {
    const user = userEvent.setup();
    const getCurrentPosition = arrange();
    mapFetch();

    renderInView(MAP_PATH);
    await waitFor(() => expect(markers()).toHaveLength(4));

    expect(locationStatus()).toHaveTextContent("Your browser could not find your location.");
    expect(locateButton()).toBeDisabled();
    await user.click(locateButton());
    if (getCurrentPosition) expect(getCurrentPosition).not.toHaveBeenCalled();
    expect(rowAddresses()).toEqual(FIT_ADDRESSES);
  });

  it("never puts the position in a request, the URL, a history entry or storage; keeps it through a new search and a switch of view, and drops it once the search page is left", async () => {
    const user = userEvent.setup();
    stubGeolocation(located);
    const fetchMock = mapFetch();
    const setItem = vi.spyOn(Storage.prototype, "setItem");
    const entries: string[] = [];
    function HistoryRecorder() {
      const location = useLocation();
      useEffect(() => {
        entries.push(`${location.pathname}${location.search}${location.hash} ${JSON.stringify(location.state)}`);
      }, [location]);
      return null;
    }

    render(
      <MemoryRouter initialEntries={[MAP_PATH]}>
        <App />
        <HistoryRecorder />
        <LocationProbe />
        <BrowserBack />
      </MemoryRouter>,
    );
    await waitFor(() => expect(markers()).toHaveLength(4));
    await user.click(locateButton());
    expect(document.querySelector("[data-you]")).not.toBeNull();

    // A new search keeps it: the position is the user's, not the search's.
    await user.type(screen.getByLabelText("Min bedrooms"), "2");
    await user.click(screen.getByRole("button", { name: "Find homes" }));
    await waitFor(() => expect(currentLocation()).toBe("/?minBedrooms=2&location=Springfield&targetBudget=500000&view=map"));
    await settled();
    expect(document.querySelector("[data-you]")).toHaveAttribute("data-you", "38.7516,-77.2085");
    expect(rowAddresses()).toEqual(NEAREST_FIRST);

    // So does a switch to the List and back.
    await user.click(screen.getByRole("button", { name: "List" }));
    await screen.findByRole("list", { name: "Listings" });
    await user.click(screen.getByRole("button", { name: "Map" }));
    await waitFor(() => expect(markers()).toHaveLength(4));
    expect(locationStatus()).toHaveTextContent("Distances from your location");
    expect(rowAddresses()).toEqual(NEAREST_FIRST);

    // Opening a home leaves the search page; back on it, the position is gone until it is asked for again.
    await user.click(screen.getByRole("link", { name: "Open home → 456 Oak Ave" }));
    expect(await screen.findByRole("heading", { level: 1, name: "456 Oak Ave" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Browser back" }));
    await waitFor(() => expect(markers()).toHaveLength(4));
    await settled();
    expect(document.querySelector("[data-you]")).toBeNull();
    expect(locationStatus()).toBeEmptyDOMElement();
    expect(rowAddresses()).toEqual(FIT_ADDRESSES);

    const requests = fetchMock.mock.calls.map(([url, init]) => `${String(url)} ${JSON.stringify(init ?? {})}`);
    expect(requests.length).toBeGreaterThanOrEqual(5);
    expect(entries.length).toBeGreaterThanOrEqual(5);
    const stored = [localStorage, sessionStorage].map((storage) => JSON.stringify(Object.entries(storage)));
    // Not even cut short: 38.75 and 77.20 are prefixes of every longer form, and 77.21 is the longitude rounded.
    for (const text of [...requests, ...entries, JSON.stringify(window.history.state), ...stored, document.cookie]) {
      for (const fragment of ["38.75", "77.20", "77.21"]) expect(text).not.toContain(fragment);
    }
    expect(setItem).not.toHaveBeenCalled();
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);
  });
});

describe("App view toggle", () => {
  it("switches the Map to the paged List without touching the typed form, dropping view=map and asking for the URL's paging", async () => {
    const user = userEvent.setup();
    const fetchMock = mapFetch();

    renderApp("/?location=Springfield&targetBudget=500000&pageSize=6&page=2", "map");
    await waitFor(() => expect(markers()).toHaveLength(4));
    expect(lastRequestUrl(fetchMock)).toBe("/api/listings?location=Springfield&targetBudget=500000&pageSize=100&page=1");

    await user.type(screen.getByLabelText("Location"), "x");
    await user.click(screen.getByRole("button", { name: "List" }));

    await screen.findByRole("list", { name: "Listings" });
    expect(lastRequestUrl(fetchMock)).toBe("/api/listings?location=Springfield&targetBudget=500000&pageSize=6&page=2");
    expect(currentLocation()).toBe("/?location=Springfield&targetBudget=500000&pageSize=6&page=2");
    expect(screen.getByLabelText("Location")).toHaveValue("Springfieldx");
    expect(screen.getByLabelText("Per page")).toHaveValue("6");
  });

  it("switches the List to the Map with a single page of 100, writing view=map, and back to the List with the same paging", async () => {
    const user = userEvent.setup();
    const fetchMock = mapFetch(page(MAP_500K.items, { total: 14, totalPages: 3, page: 2, pageSize: 5 }));

    renderApp("/?location=Springfield&targetBudget=500000&pageSize=6&page=2");
    await screen.findByRole("list", { name: "Listings" });

    await user.click(screen.getByRole("button", { name: "Map" }));
    await waitFor(() => expect(markers()).toHaveLength(4));
    expect(lastRequestUrl(fetchMock)).toBe("/api/listings?location=Springfield&targetBudget=500000&pageSize=100&page=1");
    expect(currentLocation()).toBe("/?location=Springfield&targetBudget=500000&pageSize=6&page=2&view=map");
    expect(screen.getByRole("button", { name: "Map" })).toHaveAttribute("aria-pressed", "true");

    await user.click(screen.getByRole("button", { name: "List" }));
    await screen.findByRole("list", { name: "Listings" });
    expect(lastRequestUrl(fetchMock)).toBe("/api/listings?location=Springfield&targetBudget=500000&pageSize=6&page=2");
    expect(currentLocation()).toBe("/?location=Springfield&targetBudget=500000&pageSize=6&page=2");
    const perPage = screen.getByLabelText<HTMLSelectElement>("Per page");
    expect(perPage).toHaveValue("6");
    expect(Array.from(perPage.options).map((option) => option.value)).not.toContain("100");
  });

  it("never offers 100 in Per page, even after a filter is cleared from the Map", async () => {
    const user = userEvent.setup();
    const fetchMock = mapFetch();

    renderApp("/?location=Springfield&targetBudget=500000&pageSize=24", "map");
    await waitFor(() => expect(markers()).toHaveLength(4));

    await user.click(screen.getByRole("button", { name: "Remove filter: In Springfield" }));
    await waitFor(() => expect(lastRequestUrl(fetchMock)).toBe("/api/listings?targetBudget=500000&pageSize=100&page=1"));
    expect(currentLocation()).toBe("/?targetBudget=500000&pageSize=24&view=map");

    await user.click(screen.getByRole("button", { name: "List" }));
    await screen.findByRole("list", { name: "Listings" });
    expect(screen.getByLabelText("Per page")).toHaveValue("24");
    expect(lastRequestUrl(fetchMock)).toBe("/api/listings?targetBudget=500000&pageSize=24&page=1");
  });

  it("opens the List, with its Sort and Per page, for a search with a budget too, and no paging for a single page", async () => {
    mapFetch(SPRINGFIELD_500K);

    renderApp("/?location=Springfield&targetBudget=500000");

    expect(await screen.findByRole("list", { name: "Listings" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "List" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByLabelText("Sort")).toBeInTheDocument();
    expect(screen.getByLabelText("Per page")).toBeInTheDocument();
    expect(screen.queryByTestId("homes-map")).not.toBeInTheDocument();
    // One page of results has nowhere to page to, so Previous / Next stay out of the way.
    expect(screen.queryByRole("navigation", { name: "Pagination" })).not.toBeInTheDocument();
  });

  it("keeps the Map when the search changes", async () => {
    const user = userEvent.setup();
    const fetchMock = mapFetch();

    renderApp("/", "map");
    await waitFor(() => expect(markers()).toHaveLength(4));
    await user.type(screen.getByLabelText("Location"), "Reston");
    await user.click(screen.getByRole("button", { name: "Find homes" }));

    await waitFor(() => expect(currentLocation()).toBe("/?location=Reston&view=map"));
    expect(lastRequestUrl(fetchMock)).toBe("/api/listings?location=Reston&pageSize=100&page=1");
  });
});

const PREVIOUS_NOTE = "The results below are from your previous search.";

/** What can go wrong with the request right after a view switch: the API unreachable, or a 400. */
const FAILURES: Array<[string, () => Promise<Response>, RegExp]> = [
  ["the request fails", () => Promise.reject(new TypeError("Failed to fetch")), /backend is running/],
  ["the API rejects it", () => Promise.resolve(badRequest([{ field: "keyword", message: "keyword must be at most 100 characters" }])), /Keyword must be at most 100 characters/],
];

function rowText(selector: string): Array<string | null | undefined> {
  return cards().map((card) => card.querySelector(selector)?.textContent);
}

const RESTON_2_TO_7 = ["2 Reston Pkwy", "3 Reston Pkwy", "4 Reston Pkwy", "5 Reston Pkwy", "6 Reston Pkwy", "7 Reston Pkwy"];

describe("App view switch whose request fails", () => {
  it.each(FAILURES)("Map to List, when %s: the List shows its page cut from the plotted homes, with the note, and no skeleton", async (_case, failure, message) => {
    const user = userEvent.setup();
    const gate = deferred<void>();
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(ok(page(SAMPLE_HOMES, { pageSize: 100 })))
      .mockImplementationOnce(() => gate.promise.then(failure))
      .mockImplementation(sampleApi);
    vi.stubGlobal("fetch", fetchMock);

    const { container } = renderApp("/?targetBudget=500000&pageSize=6&page=2", "map");
    await waitFor(() => expect(markers()).toHaveLength(12));

    await user.click(screen.getByRole("button", { name: "List" }));
    expect(lastRequestUrl(fetchMock)).toBe("/api/listings?targetBudget=500000&pageSize=6&page=2");
    // While the List's own page loads, it already shows that page, cut from the plotted homes and dimmed.
    expect(rowText(".listing-card__address")).toEqual(RESTON_2_TO_7);
    expect(screen.getByRole("list", { name: "Listings" })).toHaveClass("card-grid--busy");
    expect(container.querySelector(".card-grid[aria-hidden]")).toBeNull();

    await act(async () => gate.resolve());

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(message);
    expect(alert).toHaveTextContent(PREVIOUS_NOTE);
    expect(screen.getByRole("button", { name: "List" })).toHaveAttribute("aria-pressed", "true");
    expect(currentLocation()).toBe("/?targetBudget=500000&pageSize=6&page=2");
    expect(rowText(".listing-card__address")).toEqual(RESTON_2_TO_7);
    expect(rowText(".listing-card__rank")).toEqual(["07", "08", "09", "10", "11", "12"]);
    expect(screen.getByText("Showing 7–12 of 12 results · Page 2 of 2")).toBeInTheDocument();
    expect(screen.getByRole("list", { name: "Listings" })).not.toHaveClass("card-grid--busy");
    expect(container.querySelector(".card-grid[aria-hidden]")).toBeNull();
    expect(screen.queryByText("Loading listings…")).not.toBeInTheDocument();

    // Previous / Next page from that page, not from the Map's single page.
    await user.click(screen.getByRole("button", { name: "Previous" }));
    await screen.findByText("Showing 1–6 of 12 results · Page 1 of 2");
    expect(lastRequestUrl(fetchMock)).toBe("/api/listings?targetBudget=500000&pageSize=6&page=1");
  });

  it.each(FAILURES)("List to Map, when %s: the map plots the List page's homes and says how many and which, with the note", async (_case, failure, message) => {
    const user = userEvent.setup();
    const gate = deferred<void>();
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(ok(page(SAMPLE_HOMES.slice(6, 12), { total: 12, page: 2, pageSize: 6, totalPages: 2 })))
      .mockImplementationOnce(() => gate.promise.then(failure));
    vi.stubGlobal("fetch", fetchMock);

    const { container } = renderApp("/?targetBudget=500000&pageSize=6&page=2");
    await screen.findByText("2 Reston Pkwy");

    await user.click(screen.getByRole("button", { name: "Map" }));
    expect(lastRequestUrl(fetchMock)).toBe("/api/listings?targetBudget=500000&pageSize=100&page=1");
    // While the Map's own request loads nothing is plotted: a List page is never passed off as every match.
    expect(screen.queryByTestId("homes-map")).not.toBeInTheDocument();
    expect(container.querySelector(".map-skeleton")).not.toBeNull();

    await act(async () => gate.resolve());

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(message);
    expect(alert).toHaveTextContent(PREVIOUS_NOTE);
    expect(screen.getByRole("button", { name: "Map" })).toHaveAttribute("aria-pressed", "true");
    expect(currentLocation()).toBe("/?targetBudget=500000&pageSize=6&page=2&view=map");
    expect(markerAddresses()).toEqual(RESTON_2_TO_7);
    expect(rowAddresses()).toEqual(RESTON_2_TO_7);
    expect(rowRanks()).toEqual(["07", "08", "09", "10", "11", "12"]);
    expect(screen.getByText("Showing the 6 homes from your previous search, ranked 7–12 of 12")).toBeInTheDocument();
    expect(container.querySelector(".map-skeleton")).toBeNull();
    expect(container.querySelector(".card-grid[aria-hidden]")).toBeNull();
    expect(screen.queryByText("Loading listings…")).not.toBeInTheDocument();
  });

  it("List to Map with every match on the List page: says it shows the homes from the previous search", async () => {
    const user = userEvent.setup();
    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(ok(page(MAP_500K.items))).mockRejectedValueOnce(new TypeError("Failed to fetch")));

    renderApp("/?location=Springfield&targetBudget=500000");
    await screen.findByText("456 Oak Ave");
    await user.click(screen.getByRole("button", { name: "Map" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(PREVIOUS_NOTE);
    await waitFor(() => expect(markers()).toHaveLength(4));
    expect(rowAddresses()).toEqual(FIT_ADDRESSES);
    expect(screen.getByText("Showing the 4 homes from your previous search")).toBeInTheDocument();
  });

  it("Map to List on a page past the 100 plotted homes, when the request fails: says the page could not be loaded and offers page 1, with no note", async () => {
    const user = userEvent.setup();
    const hundred = page(
      Array.from({ length: 100 }, (_, index) => listing({ id: `H${index + 1}`, address: `${index + 1} Long Road` })),
      { total: 140, pageSize: 100, totalPages: 2 },
    );
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(ok(hundred))
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockResolvedValueOnce(ok(page(hundred.items.slice(0, 48), { total: 140, pageSize: 48, totalPages: 3 })));
    vi.stubGlobal("fetch", fetchMock);

    const { container } = renderApp("/?targetBudget=500000&pageSize=48&page=3", "map");
    await waitFor(() => expect(markers()).toHaveLength(100));

    await user.click(screen.getByRole("button", { name: "List" }));

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(/backend is running/);
    expect(alert).not.toHaveTextContent(PREVIOUS_NOTE);
    expect(screen.getByRole("heading", { level: 2, name: "Page 3 could not be loaded." })).toBeInTheDocument();
    expect(screen.queryByRole("list", { name: "Listings" })).not.toBeInTheDocument();
    expect(container.querySelector(".card-grid[aria-hidden]")).toBeNull();

    await user.click(screen.getByRole("button", { name: "Go to page 1" }));
    await screen.findByText("Showing 1–48 of 140 results · Page 1 of 3");
    expect(lastRequestUrl(fetchMock)).toBe("/api/listings?targetBudget=500000&pageSize=48&page=1");
    expect(currentLocation()).toBe("/?targetBudget=500000&pageSize=48");
  });
});

describe("App map through errors, stale responses and empty results", () => {
  it("keeps the plotted homes on screen when a search is rejected, marks the blank and says so", async () => {
    const user = userEvent.setup();
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValueOnce(ok(MAP_500K))
        .mockResolvedValueOnce(badRequest([{ field: "minPrice", message: "minPrice must be a number" }])),
    );

    renderInView(MAP_PATH);
    await waitFor(() => expect(markers()).toHaveLength(4));

    await user.type(screen.getByLabelText("Min price (USD)"), "abc");
    await user.click(screen.getByRole("button", { name: "Find homes" }));

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Min price must be a number, like 450000, $450,000 or 450k.");
    expect(alert).toHaveTextContent(PREVIOUS_NOTE);
    expect(screen.getByLabelText("Min price (USD)")).toHaveAttribute("aria-invalid", "true");
    expect(markerAddresses()).toEqual(FIT_ADDRESSES);
    expect(rowAddresses()).toEqual(FIT_ADDRESSES);
    expect(homesList()).not.toHaveClass("map-view__list--busy");
  });

  it("keeps the plotted homes, the panel dimmed, while a later search is in flight; the new homes then replace them and drop a selection they do not hold", async () => {
    const user = userEvent.setup();
    const later = deferred<Response>();
    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(ok(MAP_500K)).mockReturnValueOnce(later.promise));

    renderInView(MAP_PATH);
    await waitFor(() => expect(markers()).toHaveLength(4));
    await user.click(rowButton("456 Oak Avenue"));
    await user.clear(screen.getByLabelText("Location"));
    await user.type(screen.getByLabelText("Location"), "Reston");
    await user.click(screen.getByRole("button", { name: "Find homes" }));

    expect(screen.getByText("Loading listings…")).toBeInTheDocument();
    expect(markerAddresses()).toEqual(FIT_ADDRESSES);
    expect(homesList()).toHaveClass("map-view__list--busy");

    await act(async () => later.resolve(ok(page([listing({ source: "MLS_C", id: "C1", address: "1 Reston Pkwy", city: "Reston" })], { pageSize: 100 }))));

    await waitFor(() => expect(markerAddresses()).toEqual(["1 Reston Pkwy"]));
    expect(homesList()).not.toHaveClass("map-view__list--busy");
    expect(within(homesList()).queryAllByRole("button", { current: true })).toHaveLength(0);
    expect(screen.queryByRole("region", { name: /^Details for / })).toBeNull();
    expect(markers()[0]).toHaveAttribute("aria-pressed", "false");
  });

  it("keeps the plotted homes on screen when a later request fails, and says so", async () => {
    const user = userEvent.setup();
    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(ok(MAP_500K)).mockRejectedValueOnce(new TypeError("Failed to fetch")));

    renderInView(MAP_PATH);
    await waitFor(() => expect(markers()).toHaveLength(4));

    await user.click(screen.getByRole("button", { name: "Find homes" }));

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(/backend is running/);
    expect(alert).toHaveTextContent(PREVIOUS_NOTE);
    expect(markerAddresses()).toEqual(FIT_ADDRESSES);
    expect(rowAddresses()).toEqual(FIT_ADDRESSES);
  });

  it("ignores a stale response that arrives after a newer search", async () => {
    const user = userEvent.setup();
    const first = deferred<Response>();
    const second = deferred<Response>();
    const fetchMock = vi.fn().mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    vi.stubGlobal("fetch", fetchMock);

    renderApp("/?targetBudget=500000", "map");
    await user.type(screen.getByLabelText("Location"), "Reston");
    await user.click(screen.getByRole("button", { name: "Find homes" }));
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(lastRequestUrl(fetchMock)).toBe("/api/listings?location=Reston&targetBudget=500000&pageSize=100&page=1");

    second.resolve(ok(page([listing({ address: "Newer result" })], { pageSize: 100 })));
    await waitFor(() => expect(markerAddresses()).toEqual(["Newer result"]));

    // act() returns only once React has drained the response chain, so the stale result has had every chance to render.
    await act(async () =>
      first.resolve(ok(page([listing({ id: "S1", address: "Stale result" }), listing({ id: "S2", address: "Stale two" })], { pageSize: 100 }))),
    );
    expect(markerAddresses()).toEqual(["Newer result"]);
    expect(rowAddresses()).toEqual(["Newer result"]);
    expect(screen.queryByText(/^Stale/)).not.toBeInTheDocument();
  });

  it("Clear location from the Map's empty state searches again in the Map and keeps the List's page size in the URL", async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn().mockImplementation(sampleApi);
    vi.stubGlobal("fetch", fetchMock);

    renderApp("/?location=Nowhere&targetBudget=500000&pageSize=24", "map");

    expect(await screen.findByRole("heading", { level: 2, name: "No homes in Nowhere fit yet." })).toBeInTheDocument();
    expect(lastRequestUrl(fetchMock)).toBe("/api/listings?location=Nowhere&targetBudget=500000&pageSize=100&page=1");
    expect(emptyStateButtons()).toEqual(["Clear location", "Reset all filters"]);
    expect(screen.queryByTestId("homes-map")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Clear location" }));

    await waitFor(() => expect(markers()).toHaveLength(12));
    expect(lastRequestUrl(fetchMock)).toBe("/api/listings?targetBudget=500000&pageSize=100&page=1");
    expect(currentLocation()).toBe("/?targetBudget=500000&pageSize=24&view=map");
    expect(screen.getByLabelText("Location")).toHaveValue("");
    expect(screen.getByRole("button", { name: "Map" })).toHaveAttribute("aria-pressed", "true");
  });

  it("Reset all filters from the Map's empty state starts over: every filter and view=map go, and the List opens with the page size kept", async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn().mockImplementation(sampleApi);
    vi.stubGlobal("fetch", fetchMock);

    renderInView("/?location=Nowhere&keyword=pool&targetBudget=500000&pageSize=24&view=map");
    await screen.findByRole("heading", { level: 2, name: "No homes in Nowhere fit yet." });
    expect(emptyStateButtons()).toEqual(["Clear location", "Clear keyword", "Reset all filters"]);

    await user.click(screen.getByRole("button", { name: "Reset all filters" }));

    expect(currentLocation()).toBe("/?pageSize=24");
    await screen.findByText("Showing 1–12 of 12 results · Page 1 of 1");
    expect(lastRequestUrl(fetchMock)).toBe("/api/listings?pageSize=24&page=1");
    expect(cards()).toHaveLength(12);
    expect(screen.getByRole("button", { name: "List" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByLabelText("Location")).toHaveValue("");
    expect(screen.getByLabelText("Keyword in description")).toHaveValue("");
    expect(screen.getByLabelText("Target budget (USD)")).toHaveValue("");
    expect(screen.getByLabelText("Per page")).toHaveValue("24");
  });

  it("Clear from the Map starts over in the List at once: the URL is / and every home shows once the response lands", async () => {
    const user = userEvent.setup();
    const gate = deferred<void>();
    const fetchMock = vi
      .fn()
      .mockImplementationOnce(sampleApi)
      .mockImplementationOnce((url: string) => gate.promise.then(() => sampleApi(url)));
    vi.stubGlobal("fetch", fetchMock);

    renderInView("/?location=Reston&view=map");
    await waitFor(() => expect(markers()).toHaveLength(7));
    expect(lastRequestUrl(fetchMock)).toBe("/api/listings?location=Reston&pageSize=100&page=1");

    await user.click(screen.getByRole("button", { name: "Clear" }));

    expect(currentLocation()).toBe("/");
    expect(lastRequestUrl(fetchMock)).toBe("/api/listings?pageSize=12&page=1");
    expect(screen.getByRole("button", { name: "List" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.queryByTestId("homes-map")).not.toBeInTheDocument();

    await act(async () => gate.resolve());

    expect(await screen.findByText("Showing 1–12 of 12 results · Page 1 of 1")).toBeInTheDocument();
    expect(cards()).toHaveLength(12);
    expect(currentLocation()).toBe("/");
  });

  it.each([
    ["/?location=Nowhere&targetBudget=500000", "/?targetBudget=500000", "/api/listings?targetBudget=500000&pageSize=12&page=1", "List"],
    ["/?location=Nowhere&view=map", "/?view=map", "/api/listings?pageSize=100&page=1", "Map"],
  ])("Clear location from %s keeps the view", async (path, expected, request, view) => {
    const user = userEvent.setup();
    const fetchMock = vi.fn().mockImplementation(sampleApi);
    vi.stubGlobal("fetch", fetchMock);

    renderInView(path);
    await screen.findByRole("heading", { level: 2, name: "No homes in Nowhere fit yet." });

    await user.click(screen.getByRole("button", { name: "Clear location" }));

    expect(currentLocation()).toBe(expected);
    await screen.findByRole("heading", { level: 2, name: "12 homes fit · sorted by fit" });
    expect(lastRequestUrl(fetchMock)).toBe(request);
    expect(screen.getByRole("button", { name: view })).toHaveAttribute("aria-pressed", "true");
  });

  it("a × in the Map rewrites the form from the search on screen and searches page 1; switching view then keeps the typed form", async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn().mockImplementation(sampleApi);
    vi.stubGlobal("fetch", fetchMock);

    renderInView("/?location=Springfield&targetBudget=500000&pageSize=6&page=2&view=map");
    await waitFor(() => expect(markers()).toHaveLength(4));

    // Typed but not searched: a × re-filters the search on screen, so this is dropped.
    await user.type(screen.getByLabelText("Min bedrooms"), "3");
    await user.click(screen.getByRole("button", { name: "Remove filter: Near $500,000" }));

    await waitFor(() => expect(lastRequestUrl(fetchMock)).toBe("/api/listings?location=Springfield&pageSize=100&page=1"));
    expect(currentLocation()).toBe("/?location=Springfield&pageSize=6&view=map");
    await settled();
    expect(markers()).toHaveLength(4);
    expect(screen.getByLabelText("Target budget (USD)")).toHaveValue("");
    expect(screen.getByLabelText("Min bedrooms")).toHaveValue("");
    expect(screen.getByLabelText("Location")).toHaveValue("Springfield");

    // Switching view re-views the same results: the typed form stays as it is.
    await user.type(screen.getByLabelText("Min bedrooms"), "4");
    await user.click(screen.getByRole("button", { name: "List" }));

    await screen.findByRole("list", { name: "Listings" });
    expect(lastRequestUrl(fetchMock)).toBe("/api/listings?location=Springfield&pageSize=6&page=1");
    expect(currentLocation()).toBe("/?location=Springfield&pageSize=6");
    expect(screen.getByLabelText("Min bedrooms")).toHaveValue("4");
  });
});

const SAMPLE_PAGE = page([...SPRINGFIELD_500K.items]);

describe("App list-first default and the Grid / Rows switch", () => {
  it("opens the unfiltered search as the List grid, asking for 12 per page, with Grid pressed and no map", async () => {
    const fetchMock = vi.fn().mockResolvedValue(ok(SAMPLE_PAGE));
    vi.stubGlobal("fetch", fetchMock);

    const { container } = renderInView("/");

    await screen.findByText("456 Oak Ave");
    expect(lastRequestUrl(fetchMock)).toBe("/api/listings?pageSize=12&page=1");
    expect(screen.getByRole("button", { name: "List" })).toHaveAttribute("aria-pressed", "true");
    expect(within(screen.getByRole("group", { name: "Layout" })).getByRole("button", { name: "Grid" })).toHaveAttribute("aria-pressed", "true");
    expect(container.querySelector(".card-grid")).not.toBeNull();
    expect(container.querySelector(".index-list")).toBeNull();
    expect(screen.queryByTestId("homes-map")).not.toBeInTheDocument();
    expect(screen.getByLabelText("Per page")).toHaveValue("12");
    expect(within(screen.getByLabelText("Per page")).getAllByRole("option").map((option) => option.textContent)).toEqual(["6", "12", "24", "48"]);
    expect(currentLocation()).toBe("/");
  });

  it("numbers each card, links the whole card through the address, and keeps a button out of every link", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(ok(SPRINGFIELD_500K)));

    renderInView("/?location=Springfield&targetBudget=500000");
    await screen.findByText("456 Oak Ave");

    expect(cards().map((card) => card.querySelector(".listing-card__rank")?.textContent)).toEqual(["01", "02", "03", "04"]);
    for (const card of cards()) {
      expect(card.querySelector(".listing-card__link")).toBe(within(card).getByRole("link"));
      expect(card.querySelector("a button, a a")).toBeNull();
      expect(card.querySelectorAll("img")).toHaveLength(1);
      expect(within(card).getAllByRole("button")).toHaveLength(2);
    }
  });

  it("a budget typed into the sentence and submitted with Enter keeps the List and writes no view", async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn().mockResolvedValue(ok(SAMPLE_PAGE));
    vi.stubGlobal("fetch", fetchMock);

    renderInView("/");
    await screen.findByText("456 Oak Ave");

    await user.type(screen.getByLabelText("Target budget (USD)"), "500000{Enter}");

    await waitFor(() => expect(lastRequestUrl(fetchMock)).toBe("/api/listings?targetBudget=500000&pageSize=12&page=1"));
    expect(currentLocation()).toBe("/?targetBudget=500000");
    await settled();
    expect(screen.getByRole("button", { name: "List" })).toHaveAttribute("aria-pressed", "true");
    expect(cards()).toHaveLength(4);
    expect(screen.queryByTestId("homes-map")).not.toBeInTheDocument();
  });

  it("opens a URL with a budget in the List too, and clearing the budget stays in the List", async () => {
    const user = userEvent.setup();
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(ok(SAMPLE_PAGE)));

    renderInView("/?targetBudget=500000");
    await screen.findByText("456 Oak Ave");
    expect(screen.getByRole("button", { name: "List" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.queryByTestId("homes-map")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Remove filter: Near $500,000" }));

    await waitFor(() => expect(currentLocation()).toBe("/"));
    expect(screen.getByRole("button", { name: "List" })).toHaveAttribute("aria-pressed", "true");
    expect(await screen.findByRole("list", { name: "Listings" })).toBeInTheDocument();
    expect(screen.getByLabelText("Target budget (USD)")).toHaveValue("");
  });

  it("switches Grid to Rows without a new request, keeping the typed form, and back again", async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn().mockResolvedValue(ok(SPRINGFIELD_500K));
    vi.stubGlobal("fetch", fetchMock);

    const { container } = renderInView("/?location=Springfield&targetBudget=500000");
    await screen.findByText("456 Oak Ave");
    await user.type(screen.getByLabelText("Min bedrooms"), "3");
    const requests = fetchMock.mock.calls.length;

    await user.click(screen.getByRole("button", { name: "Rows" }));

    expect(fetchMock).toHaveBeenCalledTimes(requests);
    expect(currentLocation()).toBe("/?location=Springfield&targetBudget=500000&layout=rows");
    expect(screen.getByRole("button", { name: "Rows" })).toHaveAttribute("aria-pressed", "true");
    expect(container.querySelector(".card-grid")).toBeNull();
    expect(container.querySelectorAll(".listing-row")).toHaveLength(4);
    expect(screen.getByLabelText("Min bedrooms")).toHaveValue("3");
    expect(screen.getByLabelText("Location")).toHaveValue("Springfield");

    await user.click(screen.getByRole("button", { name: "Grid" }));

    expect(fetchMock).toHaveBeenCalledTimes(requests);
    expect(currentLocation()).toBe("/?location=Springfield&targetBudget=500000");
    expect(container.querySelectorAll(".listing-card")).toHaveLength(4);
    expect(screen.getByLabelText("Min bedrooms")).toHaveValue("3");
  });

  it("browser Back / Forward across Grid / Rows switches lays the homes out as the URL says without searching again or touching the typed form", async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn().mockResolvedValue(ok(SPRINGFIELD_500K));
    vi.stubGlobal("fetch", fetchMock);

    const { container } = renderWithForward("/?location=Springfield&targetBudget=500000");
    await screen.findByText("456 Oak Ave");
    await user.type(screen.getByLabelText("Min bedrooms"), "3");
    const requests = fetchMock.mock.calls.length;
    await user.click(screen.getByRole("button", { name: "Rows" }));
    await user.click(screen.getByRole("button", { name: "Grid" }));

    await user.click(screen.getByRole("button", { name: "Browser back" }));
    expect(currentLocation()).toBe("/?location=Springfield&targetBudget=500000&layout=rows");
    expect(screen.getByRole("button", { name: "Rows" })).toHaveAttribute("aria-pressed", "true");
    expect(container.querySelectorAll(".listing-row")).toHaveLength(4);

    await user.click(screen.getByRole("button", { name: "Browser back" }));
    expect(currentLocation()).toBe("/?location=Springfield&targetBudget=500000");
    expect(screen.getByRole("button", { name: "Grid" })).toHaveAttribute("aria-pressed", "true");
    expect(container.querySelectorAll(".listing-card")).toHaveLength(4);

    await user.click(screen.getByRole("button", { name: "Browser forward" }));
    expect(currentLocation()).toBe("/?location=Springfield&targetBudget=500000&layout=rows");
    expect(container.querySelectorAll(".listing-row")).toHaveLength(4);

    // Let any effect that would search run before counting.
    await act(async () => {});
    expect(fetchMock).toHaveBeenCalledTimes(requests);
    expect(screen.queryByText("Loading listings…")).not.toBeInTheDocument();
    expect(screen.getByLabelText("Min bedrooms")).toHaveValue("3");
    expect(screen.getByLabelText("Location")).toHaveValue("Springfield");
  });

  it("under StrictMode, as main.tsx renders it, the first search still lands and Back across a layout switch still does not search", async () => {
    const user = userEvent.setup();
    // Like a browser's fetch, an aborted request rejects with an AbortError and never answers.
    const fetchMock = vi.fn().mockImplementation(
      (_url: string, init?: RequestInit) =>
        new Promise<Response>((resolve, reject) => {
          init?.signal?.addEventListener("abort", () => reject(new DOMException("The operation was aborted.", "AbortError")));
          setTimeout(() => resolve(ok(SPRINGFIELD_500K)), 0);
        }),
    );
    vi.stubGlobal("fetch", fetchMock);

    // StrictMode rehearses an unmount, which aborts the first request, and runs the search effect again.
    render(
      <StrictMode>
        <MemoryRouter initialEntries={["/?location=Springfield&targetBudget=500000"]}>
          <App />
          <LocationProbe />
          <BrowserBack />
        </MemoryRouter>
      </StrictMode>,
    );
    expect(await screen.findByText("456 Oak Ave")).toBeInTheDocument();
    const requests = fetchMock.mock.calls.length;

    await user.click(screen.getByRole("button", { name: "Rows" }));
    await user.click(screen.getByRole("button", { name: "Browser back" }));
    await act(async () => {});
    expect(currentLocation()).toBe("/?location=Springfield&targetBudget=500000");
    expect(fetchMock).toHaveBeenCalledTimes(requests);
    expect(cards()).toHaveLength(4);
  });

  it("browser Back across a filter change still searches and resyncs the form, past a layout switch, and Search on the same URL searches again", async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn().mockImplementation(sampleApi);
    vi.stubGlobal("fetch", fetchMock);

    renderWithForward("/?location=Springfield");
    await screen.findByText("456 Oak Ave");
    await user.clear(screen.getByLabelText("Location"));
    await user.type(screen.getByLabelText("Location"), "Reston");
    await user.click(screen.getByRole("button", { name: "Find homes" }));
    await screen.findByText("7 Reston Pkwy");
    await user.click(screen.getByRole("button", { name: "Rows" }));
    const requests = fetchMock.mock.calls.length;

    // Back across the layout switch alone: the same search, so no request.
    await user.click(screen.getByRole("button", { name: "Browser back" }));
    expect(currentLocation()).toBe("/?location=Reston");
    await act(async () => {});
    expect(fetchMock).toHaveBeenCalledTimes(requests);

    // Back across the filter change: another search, and the form follows it.
    await user.click(screen.getByRole("button", { name: "Browser back" }));
    expect(currentLocation()).toBe("/?location=Springfield");
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(requests + 1));
    expect(lastRequestUrl(fetchMock)).toBe("/api/listings?location=Springfield&pageSize=12&page=1");
    expect(await screen.findByText("456 Oak Ave")).toBeInTheDocument();
    expect(screen.getByLabelText("Location")).toHaveValue("Springfield");

    // Forward onto the Reston search runs it again too.
    await user.click(screen.getByRole("button", { name: "Browser forward" }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(requests + 2));
    expect(lastRequestUrl(fetchMock)).toBe("/api/listings?location=Reston&pageSize=12&page=1");
    expect(screen.getByLabelText("Location")).toHaveValue("Reston");
    await screen.findByText("7 Reston Pkwy");

    // Search on the URL already shown is not a history step: it searches again.
    await user.click(screen.getByRole("button", { name: "Find homes" }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(requests + 3));
    expect(currentLocation()).toBe("/?location=Reston");
    expect(lastRequestUrl(fetchMock)).toBe("/api/listings?location=Reston&pageSize=12&page=1");
  });

  it("opens straight into Rows from layout=rows, carries it to the detail link, and pages in Rows", async () => {
    const user = userEvent.setup();
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(ok(page([listing({})], { totalPages: 2, total: 13 }))));

    const { container } = renderInView("/?layout=rows");
    await screen.findByText("123 Main St");

    expect(container.querySelector(".index-list")).not.toBeNull();
    expect(within(screen.getByRole("list", { name: "Listings" })).getByRole("link", { name: "123 Main St" })).toHaveAttribute("href", "/listing/MLS_A/A1?layout=rows");

    await user.click(screen.getByRole("button", { name: "Next" }));
    await waitFor(() => expect(currentLocation()).toBe("/?page=2&layout=rows"));
  });

  it("shows a row as number, static thumbnail inside a link, address, place, facts, price, fit and reason, with no carousel buttons", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(ok(SPRINGFIELD_500K)));

    const { container } = renderInView("/?location=Springfield&targetBudget=500000&layout=rows");
    await screen.findByText("456 Oak Ave");

    const rows = container.querySelectorAll<HTMLElement>(".listing-row");
    expect(rows).toHaveLength(4);
    const first = within(rows[0]);
    expect(rows[0].querySelector(".listing-row__no")).toHaveTextContent("01");
    const thumb = rows[0].querySelector<HTMLElement>(".listing-row__thumb")!;
    expect(thumb.tagName).toBe("A");
    expect(thumb.querySelector("img")).toHaveAttribute("src", "/api/photos/MLS_A-A2-exterior.jpg");
    expect(thumb).toHaveAttribute("href", first.getByRole("link").getAttribute("href"));
    expect(thumb).toHaveAttribute("tabindex", "-1");
    expect(first.getByRole("link", { name: "456 Oak Ave" })).toBeInTheDocument();
    expect(first.getByText("Springfield, VA 22150")).toBeInTheDocument();
    expect(first.getByText("3 bd · 2 ba · 1,450 sq ft · $362/sq ft")).toBeInTheDocument();
    expect(first.getByText("$525,000")).toBeInTheDocument();
    expect(first.getByText("85% fit")).toBeInTheDocument();
    expect(first.getByText("$25k over · listed 55 days ago")).toBeInTheDocument();
    for (const row of rows) {
      expect(within(row).queryByRole("button")).toBeNull();
      expect(row.querySelector(".card-carousel")).toBeNull();
      expect(row.querySelectorAll("img")).toHaveLength(1);
      expect(row.querySelector("a button, a a")).toBeNull();
    }
  });
});

const SERVER_ERROR = (): Promise<Response> => Promise.resolve({ ok: false, status: 500, json: async () => ({}) } as unknown as Response);

/**
 * Records whether anything matching `selector` is ever in the document, between renders too, not only when a test
 * looks. It reads the observer's records, every node added and the nodes inside it, so an element that is added and
 * removed again within one React update (before the observer's callback runs) still counts.
 */
function watchFor(selector: string) {
  let seen = false;
  const matches = (node: Node) => node instanceof Element && (node.matches(selector) || node.querySelector(selector) !== null);
  const read = (records: MutationRecord[]) => {
    if (records.some((record) => [...record.addedNodes].some(matches))) seen = true;
  };
  const check = () => {
    if (document.querySelector(selector)) seen = true;
  };
  const observer = new MutationObserver(read);
  observer.observe(document.body, { childList: true, subtree: true });
  return {
    check,
    ever: () => {
      read(observer.takeRecords());
      check();
      observer.disconnect();
      return seen;
    },
  };
}

/** The Listings list, or any of its cards or rows. */
const LIST_OR_CARD = '[aria-label="Listings"], .card-grid__item, .index-list__item';

/** Records whether the List of cards is ever in the document (see watchFor). */
function watchForList() {
  return watchFor(LIST_OR_CARD);
}

const VIEW_FAILURES = [
  ["answers 500", SERVER_ERROR, /./],
  ["fails at network level", () => Promise.reject(new TypeError("Failed to fetch")), /backend is running/],
] as Array<[string, () => Promise<Response>, RegExp]>;

describe("watchFor (test helper)", () => {
  it("catches a List added and removed again before the observer's callback runs, and a card added inside another node", async () => {
    const list = watchForList();
    const listings = document.createElement("ul");
    listings.setAttribute("aria-label", "Listings");
    document.body.append(listings);
    listings.remove();
    expect(document.querySelector(LIST_OR_CARD)).toBeNull();
    expect(list.ever()).toBe(true);

    const card = watchForList();
    const wrapper = document.createElement("div");
    wrapper.innerHTML = '<ul><li class="card-grid__item"></li></ul>';
    document.body.append(wrapper);
    wrapper.remove();
    // Let the observer's callback deliver the records this time.
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(card.ever()).toBe(true);
  });

  it("does not report a List when only other nodes come and go", () => {
    const list = watchForList();
    const other = document.createElement("ul");
    other.setAttribute("aria-label", "Homes on the map");
    document.body.append(other);
    other.remove();
    expect(list.ever()).toBe(false);
  });
});

/** Stands in for the browser's Forward button. */
function BrowserForward() {
  const navigate = useNavigate();
  return (
    <button type="button" onClick={() => navigate(1)}>
      Browser forward
    </button>
  );
}

function renderWithForward(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <App />
      <LocationProbe />
      <BrowserBack />
      <BrowserForward />
    </MemoryRouter>,
  );
}

/** Waits until no search is in flight. */
async function settled() {
  await waitFor(() => expect(screen.queryByText("Loading listings…")).not.toBeInTheDocument());
}

describe("App view through a listing's page and browser history", () => {
  it.each([
    ["succeeds", (url: string) => sampleApi(url), null],
    ...VIEW_FAILURES,
  ] as Array<[string, (url: string) => Promise<Response>, RegExp | null]>)(
    "browser Back from /?view=map to / shows the List at once, before its request answers, and keeps it when that request %s",
    async (_case, answer, message) => {
      const user = userEvent.setup();
      const gate = deferred<void>();
      vi.stubGlobal(
        "fetch",
        vi
          .fn()
          .mockImplementationOnce(sampleApi)
          .mockImplementationOnce(sampleApi)
          .mockImplementationOnce((url: string) => gate.promise.then(() => answer(url))),
      );

      renderInView("/");
      await screen.findByText("1 Reston Pkwy");
      await user.click(screen.getByRole("button", { name: "Map" }));
      await settled();
      expect(currentLocation()).toBe("/?view=map");
      expect(markers()).toHaveLength(12);

      const map = watchFor('[data-testid="homes-map"]');
      await user.click(screen.getByRole("button", { name: "Browser back" }));
      await waitFor(() => expect(currentLocation()).toBe("/"));
      // The List is cut from the Map's homes, so it is there at once.
      expect(screen.getByRole("button", { name: "List" })).toHaveAttribute("aria-pressed", "true");
      expect(cards()).toHaveLength(12);
      expect(screen.queryByTestId("homes-map")).not.toBeInTheDocument();

      await act(async () => gate.resolve());
      await settled();
      expect(screen.getByRole("button", { name: "List" })).toHaveAttribute("aria-pressed", "true");
      expect(cards()).toHaveLength(12);
      if (message === null) {
        expect(screen.queryByRole("alert")).not.toBeInTheDocument();
      } else {
        expect(screen.getByRole("alert")).toHaveTextContent(message);
        expect(screen.getByRole("alert")).toHaveTextContent(PREVIOUS_NOTE);
      }
      expect(currentLocation()).toBe("/");
      // Gone at once, and never drawn again behind the List.
      expect(map.ever()).toBe(false);
    },
  );

  it("browser Back from the List to the Map switches at once, plotting nothing until the Map's own homes land; Forward returns to the List at once", async () => {
    const user = userEvent.setup();
    const back = deferred<void>();
    const forward = deferred<void>();
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValueOnce(ok(MAP_500K))
        .mockResolvedValueOnce(ok(page(MAP_500K.items)))
        .mockImplementationOnce(() => back.promise.then(() => ok(MAP_500K)))
        .mockImplementationOnce(() => forward.promise.then(() => ok(page(MAP_500K.items)))),
    );

    const { container } = renderWithForward("/?targetBudget=500000&view=map");
    await waitFor(() => expect(markers()).toHaveLength(4));
    await user.click(screen.getByRole("button", { name: "List" }));
    await settled();
    expect(currentLocation()).toBe("/?targetBudget=500000");
    expect(cards()).toHaveLength(4);

    const list = watchForList();
    await user.click(screen.getByRole("button", { name: "Browser back" }));
    await waitFor(() => expect(currentLocation()).toBe("/?targetBudget=500000&view=map"));
    expect(screen.getByRole("button", { name: "Map" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.queryByRole("list", { name: "Listings" })).not.toBeInTheDocument();
    expect(screen.queryByTestId("homes-map")).not.toBeInTheDocument();
    expect(container.querySelector(".map-skeleton")).not.toBeNull();
    expect(list.ever()).toBe(false);

    await act(async () => back.resolve());
    await waitFor(() => expect(markers()).toHaveLength(4));

    await user.click(screen.getByRole("button", { name: "Browser forward" }));
    await waitFor(() => expect(currentLocation()).toBe("/?targetBudget=500000"));
    expect(screen.getByRole("button", { name: "List" })).toHaveAttribute("aria-pressed", "true");
    expect(cards()).toHaveLength(4);
    await act(async () => forward.resolve());
    await settled();
    expect(cards()).toHaveLength(4);
  });

  it("browser Back from a listing opened on the Map returns to the Map, its homes on screen while the search runs again", async () => {
    const user = userEvent.setup();
    const again = deferred<void>();
    let searches = 0;
    const fetchMock = vi.fn().mockImplementation((url: string) => {
      if (url.startsWith("/api/listings/MLS_")) return Promise.resolve(ok(A2_DETAIL));
      searches += 1;
      return searches === 1 ? Promise.resolve(ok(MAP_500K)) : again.promise.then(() => ok(MAP_500K));
    });
    vi.stubGlobal("fetch", fetchMock);

    renderInView(MAP_PATH);
    await waitFor(() => expect(markers()).toHaveLength(4));
    await user.click(screen.getByRole("link", { name: "Open home → 456 Oak Avenue" }));
    expect(await screen.findByRole("heading", { level: 1, name: "456 Oak Ave" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Browser back" }));
    await waitFor(() => expect(currentLocation()).toBe(MAP_PATH));
    expect(screen.getByRole("button", { name: "Map" })).toHaveAttribute("aria-pressed", "true");
    expect(markerAddresses()).toEqual(FIT_ADDRESSES);
    expect(screen.queryByRole("list", { name: "Listings" })).not.toBeInTheDocument();
    expect(lastRequestUrl(fetchMock)).toBe("/api/listings?location=Springfield&targetBudget=500000&pageSize=100&page=1");

    await act(async () => again.resolve());
    await settled();
    expect(markerAddresses()).toEqual(FIT_ADDRESSES);
  });
});

// Twelve homes in fit order with twelve different prices, so every sort differs from the fit order.
const PRICED_HOMES: ListingResult[] = SAMPLE_HOMES.map((home, index) => ({
  ...home,
  price: 300000 + ((index * 5) % 12) * 10000,
  relevanceScore: 0.9 - index * 0.01,
}));
const BY_PRICE = [...PRICED_HOMES].sort((a, b) => a.price - b.price).map((home) => home.address);
const BY_PRICE_DESC = [...BY_PRICE].reverse();
const FIT_ORDER = PRICED_HOMES.map((home) => home.address);

/** Stands in for the API over PRICED_HOMES: fit order, or price ascending / descending, paged like the real one. */
function pricedApi(url: string): Promise<Response> {
  const params = new URL(url, "http://localhost").searchParams;
  const sort = (params.get("sort") ?? "fit") as SearchResponse["sort"];
  const pageSize = Number(params.get("pageSize"));
  const pageNumber = Number(params.get("page"));
  const ordered = sort === "price_asc" ? [...PRICED_HOMES].sort((a, b) => a.price - b.price) : sort === "price_desc" ? [...PRICED_HOMES].sort((a, b) => b.price - a.price) : PRICED_HOMES;
  const items = ordered.slice((pageNumber - 1) * pageSize, pageNumber * pageSize);
  return Promise.resolve(ok(page(items, { total: 12, page: pageNumber, pageSize, totalPages: Math.ceil(12 / pageSize), sort })));
}

function addresses(): Array<string | null | undefined> {
  return rowText(".listing-card__address");
}

describe("App sort", () => {
  it("choosing a sort re-views: page 1, sort in the URL, the typed form and the layout kept", async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn().mockImplementation(pricedApi);
    vi.stubGlobal("fetch", fetchMock);

    renderApp("/?pageSize=6&page=2");
    await screen.findByText("Showing 7–12 of 12 results · Page 2 of 2");
    await user.type(screen.getByLabelText("Min price (USD)"), "250000");

    await user.selectOptions(screen.getByLabelText("Sort"), "Price: low to high");

    await screen.findByText("Showing 1–6 of 12 results · Page 1 of 2");
    expect(lastRequestUrl(fetchMock)).toBe("/api/listings?pageSize=6&page=1&sort=price_asc");
    expect(currentLocation()).toBe("/?pageSize=6&sort=price_asc");
    expect(screen.getByLabelText("Sort")).toHaveValue("price_asc");
    expect(screen.getByLabelText("Min price (USD)")).toHaveValue("250000");
    expect(screen.getByRole("button", { name: "Grid" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("heading", { level: 2, name: "12 homes fit · sorted by price, low to high" })).toBeInTheDocument();
    expect(addresses()).toEqual(BY_PRICE.slice(0, 6));

    await user.selectOptions(screen.getByLabelText("Sort"), "Best fit");
    await screen.findByRole("heading", { level: 2, name: "12 homes fit · sorted by fit" });
    expect(lastRequestUrl(fetchMock)).toBe("/api/listings?pageSize=6&page=1");
    expect(currentLocation()).toBe("/?pageSize=6");
    expect(screen.getByLabelText("Min price (USD)")).toHaveValue("250000");
  });

  it("keeps the Rows layout when the sort changes", async () => {
    const user = userEvent.setup();
    vi.stubGlobal("fetch", vi.fn().mockImplementation(pricedApi));
    renderApp("/?layout=rows");
    await screen.findByText("Showing 1–12 of 12 results · Page 1 of 1");

    await user.selectOptions(screen.getByLabelText("Sort"), "Price: high to low");

    await screen.findByRole("heading", { level: 2, name: "12 homes fit · sorted by price, high to low" });
    expect(currentLocation()).toBe("/?sort=price_desc&layout=rows");
    expect(screen.getByRole("button", { name: "Rows" })).toHaveAttribute("aria-pressed", "true");
  });

  it("offers the six options with their labels", async () => {
    vi.stubGlobal("fetch", vi.fn().mockImplementation(pricedApi));
    renderApp("/");
    await screen.findByText("Showing 1–12 of 12 results · Page 1 of 1");
    const labels = within(screen.getByLabelText("Sort")).getAllByRole("option").map((option) => option.textContent);
    expect(labels).toEqual(["Best fit", "Price: low to high", "Price: high to low", "Newest", "Largest", "Price per sq ft: low to high"]);
  });

  it.each([
    ["price_asc", "sorted by price, low to high"],
    ["price_desc", "sorted by price, high to low"],
    ["newest", "newest first"],
    ["size_desc", "largest first"],
    ["price_per_sqft_asc", "sorted by price per sq ft, low to high"],
    ["fit", "sorted by fit"],
  ])("the header says how %s is sorted", async (sort, text) => {
    vi.stubGlobal("fetch", vi.fn().mockImplementation((url: string) => pricedApi(url).then((r) => r.json()).then((body) => ok({ ...body, sort }))));
    renderApp(`/?sort=${sort}`);
    expect(await screen.findByRole("heading", { level: 2, name: `12 homes fit · ${text}` })).toBeInTheDocument();
    expect(screen.getByLabelText("Sort")).toHaveValue(sort);
  });

  it("sends the sort with the List request, shows that order, and numbers it across pages", async () => {
    const fetchMock = vi.fn().mockImplementation(pricedApi);
    vi.stubGlobal("fetch", fetchMock);

    renderApp("/?pageSize=6&page=2&sort=price_asc");

    await screen.findByText("Showing 7–12 of 12 results · Page 2 of 2");
    expect(lastRequestUrl(fetchMock)).toBe("/api/listings?pageSize=6&page=2&sort=price_asc");
    expect(addresses()).toEqual(BY_PRICE.slice(6, 12));
    expect(rowText(".listing-card__rank")).toEqual(["07", "08", "09", "10", "11", "12"]);
  });

  it("Rows follow the sort and its numbering", async () => {
    vi.stubGlobal("fetch", vi.fn().mockImplementation(pricedApi));
    const { container } = renderApp("/?sort=price_desc&layout=rows");
    await screen.findByText("Showing 1–12 of 12 results · Page 1 of 1");
    const rows = Array.from(container.querySelectorAll(".index-list__item"));
    expect(rows.map((row) => row.querySelector(".listing-row__address")?.textContent)).toEqual(BY_PRICE_DESC);
    expect(rows.map((row) => row.querySelector(".listing-row__no")?.textContent).slice(0, 3)).toEqual(["01", "02", "03"]);
  });

  it("falls back to fit when the URL's sort is unknown, and never sends it", async () => {
    const fetchMock = vi.fn().mockImplementation(pricedApi);
    vi.stubGlobal("fetch", fetchMock);

    renderApp("/?sort=bogus");

    await screen.findByText("Showing 1–12 of 12 results · Page 1 of 1");
    expect(lastRequestUrl(fetchMock)).toBe("/api/listings?pageSize=12&page=1");
    expect(screen.getByLabelText("Sort")).toHaveValue("fit");
    expect(addresses()).toEqual(FIT_ORDER);
  });

  it("the Map asks without a sort, ranks by fit and has no Sort control; List then shows price order", async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn().mockImplementation(pricedApi);
    vi.stubGlobal("fetch", fetchMock);

    renderApp("/?targetBudget=500000&sort=price_asc", "map");
    await waitFor(() => expect(markers()).toHaveLength(12));
    expect(lastRequestUrl(fetchMock)).toBe("/api/listings?targetBudget=500000&pageSize=100&page=1");
    expect(screen.queryByLabelText("Sort")).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 2, name: "12 homes fit · sorted by fit" })).toBeInTheDocument();
    expect(markerAddresses()).toEqual(FIT_ORDER);
    expect(rowAddresses()).toEqual(FIT_ORDER);

    await user.click(screen.getByRole("button", { name: "List" }));

    await screen.findByRole("heading", { level: 2, name: "12 homes fit · sorted by price, low to high" });
    expect(lastRequestUrl(fetchMock)).toBe("/api/listings?targetBudget=500000&pageSize=12&page=1&sort=price_asc");
    expect(currentLocation()).toBe("/?targetBudget=500000&sort=price_asc");
    expect(addresses()).toEqual(BY_PRICE);
    expect(screen.getByLabelText("Sort")).toHaveValue("price_asc");
  });

  it("a failed toggle to List shows the previous results in the chosen order, with the note", async () => {
    const user = userEvent.setup();
    const gate = deferred<void>();
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(ok(page(PRICED_HOMES, { pageSize: 100 })))
      .mockImplementationOnce(() => gate.promise.then(() => Promise.reject(new TypeError("Failed to fetch"))))
      .mockImplementation(pricedApi);
    vi.stubGlobal("fetch", fetchMock);

    renderApp("/?targetBudget=500000&pageSize=6&page=2&sort=price_asc", "map");
    await waitFor(() => expect(markers()).toHaveLength(12));

    await user.click(screen.getByRole("button", { name: "List" }));
    expect(addresses()).toEqual(BY_PRICE.slice(6, 12));

    await act(async () => gate.resolve());

    expect(await screen.findByRole("alert")).toHaveTextContent(PREVIOUS_NOTE);
    expect(addresses()).toEqual(BY_PRICE.slice(6, 12));
    expect(rowText(".listing-card__rank")).toEqual(["07", "08", "09", "10", "11", "12"]);
    expect(screen.getByRole("heading", { level: 2, name: "12 homes fit · sorted by price, low to high" })).toBeInTheDocument();
    expect(currentLocation()).toBe("/?targetBudget=500000&pageSize=6&page=2&sort=price_asc");
  });

  it("a failed toggle to the Map plots a price-sorted List page in fit order and does not claim fit ranks", async () => {
    const user = userEvent.setup();
    const gate = deferred<void>();
    const sortedPage = [...PRICED_HOMES].sort((a, b) => a.price - b.price).slice(0, 6);
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValueOnce(ok(page(sortedPage, { total: 12, pageSize: 6, totalPages: 2, sort: "price_asc" })))
        .mockImplementationOnce(() => gate.promise.then(() => Promise.reject(new TypeError("Failed to fetch")))),
    );

    renderApp("/?targetBudget=500000&pageSize=6&sort=price_asc");
    await screen.findByText("Showing 1–6 of 12 results · Page 1 of 2");
    await user.click(screen.getByRole("button", { name: "Map" }));
    await act(async () => gate.resolve());

    await screen.findByRole("alert");
    const fitOrdered = sortedPage.map((home) => home.address).sort((a, b) => FIT_ORDER.indexOf(a) - FIT_ORDER.indexOf(b));
    expect(markerAddresses()).toEqual(fitOrdered);
    expect(rowAddresses()).toEqual(fitOrdered);
    // Not fit ranks: the homes are numbered among themselves, as the note claims no ranks for them either.
    expect(rowRanks()).toEqual(["01", "02", "03", "04", "05", "06"]);
    expect(screen.getByText("Showing the 6 homes from your previous search")).toBeInTheDocument();
    expect(screen.queryByText(/ranked 1–6/)).not.toBeInTheDocument();
  });

  it("a sort other than fit cannot be cut from a Map response that holds only the top hundred", async () => {
    const user = userEvent.setup();
    const gate = deferred<void>();
    const hundred = Array.from({ length: 100 }, (_, index) => ({ ...PRICED_HOMES[index % 12], key: `MLS_Z:Z${index}`, id: `Z${index}` }));
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValueOnce(ok(page(hundred, { total: 140, pageSize: 100, totalPages: 2 })))
        .mockImplementationOnce(() => gate.promise.then(() => Promise.reject(new TypeError("Failed to fetch")))),
    );

    renderApp("/?targetBudget=500000&sort=price_asc", "map");
    await waitFor(() => expect(markers()).toHaveLength(100));
    await user.click(screen.getByRole("button", { name: "List" }));
    await act(async () => gate.resolve());

    expect(await screen.findByRole("heading", { name: "These homes could not be loaded in this order." })).toBeInTheDocument();
    // On page 1 there is no earlier page to fall back to: the remedy is asking again.
    expect(screen.getByRole("button", { name: "Try again" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Go to page 1" })).not.toBeInTheDocument();
  });

  it("Clear resets the sort to best fit; Search, a sentence × and the empty-state buttons keep it", async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn().mockImplementation((url: string) =>
      url.includes("location=Nowhere") ? Promise.resolve(ok(page([], { total: 0, totalPages: 0, pageSize: 12, sort: "price_asc" }))) : pricedApi(url),
    );
    vi.stubGlobal("fetch", fetchMock);

    renderApp("/?location=Nowhere&sort=price_asc");

    // An empty-state action is a re-filter: it drops the city and keeps the order.
    await user.click(await screen.findByRole("button", { name: "Clear location" }));
    await screen.findByText("Showing 1–12 of 12 results · Page 1 of 1");
    expect(lastRequestUrl(fetchMock)).toBe("/api/listings?pageSize=12&page=1&sort=price_asc");
    expect(currentLocation()).toBe("/?sort=price_asc");

    // Search keeps it.
    await user.type(screen.getByLabelText("Location"), "Springfield");
    await user.click(screen.getByRole("button", { name: "Find homes" }));
    await waitFor(() => expect(currentLocation()).toBe("/?location=Springfield&sort=price_asc"));
    expect(lastRequestUrl(fetchMock)).toBe("/api/listings?location=Springfield&pageSize=12&page=1&sort=price_asc");

    // A sentence × keeps it.
    await user.click(await screen.findByRole("button", { name: "Remove filter: In Springfield" }));
    await waitFor(() => expect(currentLocation()).toBe("/?sort=price_asc"));
    expect(lastRequestUrl(fetchMock)).toBe("/api/listings?pageSize=12&page=1&sort=price_asc");

    // Clear starts over, like it does for Per page: no filters, best fit.
    await user.click(screen.getByRole("button", { name: "Clear" }));
    await waitFor(() => expect(currentLocation()).toBe("/"));
    expect(lastRequestUrl(fetchMock)).toBe("/api/listings?pageSize=12&page=1");
    await waitFor(() => expect(screen.getByLabelText("Sort")).toHaveValue("fit"));
  });

  it("opening a home and coming back keeps the sort", async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn().mockImplementation((url: string) => (url.startsWith("/api/listings/MLS_C/") ? Promise.resolve(ok(A2_DETAIL)) : pricedApi(url)));
    vi.stubGlobal("fetch", fetchMock);

    renderApp("/?pageSize=6&sort=price_desc");
    await screen.findByText("Showing 1–6 of 12 results · Page 1 of 2");
    expect(addresses()).toEqual(BY_PRICE_DESC.slice(0, 6));

    await user.click(within(cards()[0]).getByRole("link", { name: BY_PRICE_DESC[0] }));

    await screen.findByRole("heading", { level: 1 });
    expect(currentLocation()).toBe("/listing/MLS_C/C3?pageSize=6&sort=price_desc");

    await user.click(screen.getByRole("link", { name: /^Back to your/ }));

    await screen.findByRole("list", { name: "Listings" });
    expect(currentLocation()).toBe("/?pageSize=6&sort=price_desc");
    await waitFor(() => expect(addresses()).toEqual(BY_PRICE_DESC.slice(0, 6)));
    expect(screen.getByLabelText("Sort")).toHaveValue("price_desc");
  });
});

describe("App money shorthand and friendly errors", () => {
  it("sends and writes plain decimals for 60k and shows no error", async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn().mockImplementation(sampleApi);
    vi.stubGlobal("fetch", fetchMock);

    renderApp();
    await screen.findByRole("heading", { level: 2, name: "12 homes fit · sorted by fit" });
    await user.type(screen.getByLabelText("Target budget (USD)"), "60k");
    await user.click(screen.getByRole("button", { name: "Find homes" }));

    await waitFor(() => expect(currentLocation()).toBe("/?targetBudget=60000"));
    expect(lastRequestUrl(fetchMock)).toBe("/api/listings?targetBudget=60000&pageSize=12&page=1");
    expect(await screen.findByRole("button", { name: "Remove filter: Near $60,000" })).toBeInTheDocument();
    expect(screen.getByLabelText("Target budget (USD)")).toHaveValue("60000");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("searches for 60000 after typing 60 and tapping the k button", async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn().mockImplementation(sampleApi);
    vi.stubGlobal("fetch", fetchMock);

    renderApp();
    await screen.findByRole("heading", { level: 2, name: "12 homes fit · sorted by fit" });
    const budget = screen.getByLabelText("Target budget (USD)");
    await user.type(budget, "60");
    await user.click(screen.getByRole("button", { name: "Thousands (k)" }));
    expect(budget).toHaveValue("60k");
    await user.click(screen.getByRole("button", { name: "Find homes" }));

    await waitFor(() => expect(currentLocation()).toBe("/?targetBudget=60000"));
    expect(lastRequestUrl(fetchMock)).toBe("/api/listings?targetBudget=60000&pageSize=12&page=1");
  });

  it("searches for 60000 from a link with targetBudget=60k", async () => {
    const fetchMock = vi.fn().mockImplementation(sampleApi);
    vi.stubGlobal("fetch", fetchMock);

    renderApp("/?targetBudget=60k");

    expect(await screen.findByRole("button", { name: "Remove filter: Near $60,000" })).toBeInTheDocument();
    expect(lastRequestUrl(fetchMock)).toBe("/api/listings?targetBudget=60000&pageSize=12&page=1");
    // The URL itself is not rewritten.
    expect(currentLocation()).toBe("/?targetBudget=60k");
  });

  it("re-running a shorthand link's search replaces its history entry: 60k and 60000 are the same search", async () => {
    const user = userEvent.setup();
    vi.stubGlobal("fetch", vi.fn().mockImplementation(sampleApi));
    render(
      <MemoryRouter initialEntries={["/?location=Reston", "/?targetBudget=60k"]}>
        <App />
        <LocationProbe />
        <BrowserBack />
      </MemoryRouter>,
    );
    await screen.findByRole("button", { name: "Remove filter: Near $60,000" });

    await user.click(screen.getByRole("button", { name: "Find homes" }));
    await waitFor(() => expect(currentLocation()).toBe("/?targetBudget=60000"));

    // A pushed duplicate would make Back land on "/?targetBudget=60k"; replaced, Back leaves the search.
    await user.click(screen.getByRole("button", { name: "Browser back" }));
    await waitFor(() => expect(currentLocation()).toBe("/?location=Reston"));
  });

  it("names the budget blank, with a hint, instead of the API's parameter", async () => {
    const user = userEvent.setup();
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValueOnce(ok(page([listing({ address: "123 Main St" })])))
        .mockResolvedValueOnce(badRequest([{ field: "targetBudget", message: "targetBudget must be a number" }])),
    );

    renderApp();
    await screen.findByText("123 Main St");
    await user.type(screen.getByLabelText("Target budget (USD)"), "abc");
    await user.click(screen.getByRole("button", { name: "Find homes" }));

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Budget must be a number, like 450000, $450,000 or 450k.");
    expect(alert).not.toHaveTextContent("targetBudget");
  });

  it("labels both prices in the cross-field rejection", async () => {
    const user = userEvent.setup();
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValueOnce(ok(page([listing({ address: "123 Main St" })])))
        .mockResolvedValueOnce(
          badRequest([{ field: "minPrice", message: "minPrice (500000) must not be greater than maxPrice (100000)" }]),
        ),
    );

    renderApp();
    await screen.findByText("123 Main St");
    await user.type(screen.getByLabelText("Min price (USD)"), "500000");
    await user.type(screen.getByLabelText("Max price (USD)"), "100000");
    await user.click(screen.getByRole("button", { name: "Find homes" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Min price (500000) must not be greater than Max price (100000)");
  });
});
