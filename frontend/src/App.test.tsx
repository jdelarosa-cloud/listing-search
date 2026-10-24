import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, useLocation, useNavigate } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { App } from "./App";
import type { ListingDetailResponse, ListingResult, SearchResponse } from "./api/types";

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
      { url: `/api/photos/${source}-${id}-exterior.jpg`, caption: "Exterior" },
      { url: `/api/photos/${source}-${id}-interior.jpg`, caption: "Interior" },
    ],
    relevanceScore: 0.76833,
    scoreBreakdown: { budget: 0.8, recency: 0.6944 },
    ...overrides,
  };
}

function page(items: ListingResult[], overrides: Partial<SearchResponse> = {}): SearchResponse {
  return { items, total: items.length, page: 1, pageSize: 10, totalPages: items.length ? 1 : 0, referenceDate: "2026-10-23", ...overrides };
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

function renderApp(path = "/") {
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
    expect(first.getByText("2 beds")).toBeInTheDocument();
    expect(first.getByText("1.5 baths")).toBeInTheDocument();
    expect(first.getByText("980 sq ft")).toBeInTheDocument();
    expect(first.getByText("Active")).toBeInTheDocument();
    expect(first.getByText("0.768")).toBeInTheDocument();
    expect(first.getByRole("img", { name: "Exterior of 123 Main St, Springfield" })).toHaveAttribute("src", "/api/photos/MLS_A-A1-exterior.jpg");
    expect(first.getByRole("link")).toHaveAttribute("href", "/listing/MLS_A/A1");
    expect(screen.getByText(/Showing 1–2 of 2 results/)).toBeInTheDocument();
    expect(lastRequestUrl(fetchMock)).toBe("/api/listings?pageSize=10&page=1");
  });

  it("shows the Springfield / 500000 search as four cards in ranked order with their match badges", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(ok(SPRINGFIELD_500K)));

    renderApp("/?city=Springfield&targetBudget=500000");

    await screen.findByText("456 Oak Ave");
    expect(cards().map((card) => within(card).getByRole("heading").textContent)).toEqual([
      "456 Oak Ave",
      "456 Oak Avenue",
      "123 Main Street, Unit 4B",
      "123 Main St, Apt 4B",
    ]);
    expect(cards().map((card) => card.querySelector(".match-badge__value")?.textContent)).toEqual(["0.845", "0.833", "0.771", "0.768"]);
    expect(within(cards()[0]).getByRole("link")).toHaveAttribute("href", "/listing/MLS_A/A2?city=Springfield&targetBudget=500000");
  });

  it("sends the typed filters, trimmed, and resets to page 1 on a new search", async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn().mockResolvedValue(ok(page([listing({})], { totalPages: 3, total: 25 })));
    vi.stubGlobal("fetch", fetchMock);

    renderApp();
    await screen.findByText("123 Main St");

    await user.click(screen.getByRole("button", { name: "Next" }));
    await waitFor(() => expect(lastRequestUrl(fetchMock)).toBe("/api/listings?pageSize=10&page=2"));

    await user.type(screen.getByLabelText("City"), "  Reston ");
    await user.type(screen.getByLabelText("Min bedrooms"), "3");
    await user.type(screen.getByLabelText("Target budget (USD)"), "500000");
    await user.selectOptions(screen.getByLabelText("Results per page"), "25");
    await user.click(screen.getByRole("button", { name: "Search" }));

    await waitFor(() =>
      expect(lastRequestUrl(fetchMock)).toBe("/api/listings?minBedrooms=3&city=Reston&targetBudget=500000&pageSize=25&page=1"),
    );
  });

  it("writes each search and page change to the URL", async () => {
    const user = userEvent.setup();
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(ok(page([listing({})], { totalPages: 3, total: 25 }))));

    renderApp();
    await screen.findByText("123 Main St");
    expect(currentLocation()).toBe("/");

    await user.type(screen.getByLabelText("City"), " Springfield ");
    await user.type(screen.getByLabelText("Target budget (USD)"), "500000");
    await user.click(screen.getByRole("button", { name: "Search" }));
    await waitFor(() => expect(currentLocation()).toBe("/?city=Springfield&targetBudget=500000"));

    await screen.findByText("123 Main St");
    await user.click(screen.getByRole("button", { name: "Next" }));
    await waitFor(() => expect(currentLocation()).toBe("/?city=Springfield&targetBudget=500000&page=2"));
  });

  it("starts from the search in the URL: the form is filled in and that page is requested", async () => {
    const fetchMock = vi.fn().mockResolvedValue(ok(page([listing({})], { page: 2, total: 12, totalPages: 3, pageSize: 5 })));
    vi.stubGlobal("fetch", fetchMock);

    renderApp("/?city=Springfield&targetBudget=500000&pageSize=5&page=2");

    await screen.findByText("123 Main St");
    expect(lastRequestUrl(fetchMock)).toBe("/api/listings?city=Springfield&targetBudget=500000&pageSize=5&page=2");
    expect(screen.getByLabelText("City")).toHaveValue("Springfield");
    expect(screen.getByLabelText("Target budget (USD)")).toHaveValue("500000");
    expect(screen.getByLabelText("Results per page")).toHaveValue("5");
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

  it("re-runs the search and restores its filters on browser Back", async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn().mockImplementation((url: string) => {
      const city = new URL(url, "http://localhost").searchParams.get("city") ?? "anywhere";
      return Promise.resolve(ok(page([listing({ address: `House in ${city}` })])));
    });
    vi.stubGlobal("fetch", fetchMock);

    renderApp("/?city=Reston");
    await screen.findByText("House in Reston");

    await user.clear(screen.getByLabelText("City"));
    await user.type(screen.getByLabelText("City"), "Vienna");
    await user.click(screen.getByRole("button", { name: "Search" }));
    await screen.findByText("House in Vienna");

    await user.click(screen.getByRole("button", { name: "Browser back" }));

    expect(await screen.findByText("House in Reston")).toBeInTheDocument();
    expect(screen.getByLabelText("City")).toHaveValue("Reston");
    expect(lastRequestUrl(fetchMock)).toBe("/api/listings?city=Reston&pageSize=10&page=1");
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
    await user.click(screen.getByRole("button", { name: "Search" }));

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("minPrice (900,000) must not be greater than maxPrice (100,000)");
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
    await user.click(screen.getByRole("button", { name: "Search" }));

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("minPrice must be a number");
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

    await user.click(screen.getByRole("button", { name: "Search" }));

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
    await user.click(screen.getByRole("button", { name: "Search" }));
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

    renderApp("/?city=Springfield&targetBudget=500000");
    await screen.findByText("456 Oak Ave");

    await user.clear(screen.getByLabelText("Target budget (USD)"));
    await user.type(screen.getByLabelText("Target budget (USD)"), "abc");
    await user.click(screen.getByRole("button", { name: "Search" }));
    await screen.findByRole("alert");

    expect(within(cards()[0]).getByRole("link")).toHaveAttribute("href", "/listing/MLS_A/A2?city=Springfield&targetBudget=500000");
  });

  it("opens a listing from its card, and the back link returns to the same filtered results and page", async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn().mockImplementation((url: string) =>
      Promise.resolve(ok(url.startsWith("/api/listings/MLS_A/A2") ? A2_DETAIL : { ...SPRINGFIELD_500K, page: 2, total: 14, totalPages: 4 })),
    );
    vi.stubGlobal("fetch", fetchMock);

    renderApp("/?city=Springfield&targetBudget=500000&pageSize=5&page=2");
    await screen.findByText("456 Oak Ave");

    await user.click(within(cards()[0]).getByRole("link"));

    expect(await screen.findByRole("heading", { level: 1, name: "456 Oak Ave" })).toBeInTheDocument();
    expect(currentLocation()).toBe("/listing/MLS_A/A2?city=Springfield&targetBudget=500000&pageSize=5&page=2");
    expect(lastRequestUrl(fetchMock)).toBe("/api/listings/MLS_A/A2?targetBudget=500000");
    expect(screen.getByRole("img", { name: "Exterior of 456 Oak Ave, Springfield" })).toBeInTheDocument();
    expect(screen.getByRole("img", { name: "Interior of 456 Oak Ave, Springfield" })).toBeInTheDocument();

    await user.click(screen.getByRole("link", { name: "Back to results" }));

    await screen.findByRole("list", { name: "Listings" });
    expect(currentLocation()).toBe("/?city=Springfield&targetBudget=500000&pageSize=5&page=2");
    expect(lastRequestUrl(fetchMock)).toBe("/api/listings?city=Springfield&targetBudget=500000&pageSize=5&page=2");
    expect(screen.getByLabelText("City")).toHaveValue("Springfield");
    expect(screen.getByLabelText("Target budget (USD)")).toHaveValue("500000");
    expect(screen.getByText(/Page 2 of 4/)).toBeInTheDocument();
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
    expect(screen.getByText("MLS A · A 2/b")).toBeInTheDocument();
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

    expect(await screen.findByText(/No listings match these filters/)).toBeInTheDocument();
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
    await user.type(screen.getByLabelText("City"), "Reston");
    await user.click(screen.getByRole("button", { name: "Search" }));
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
    await user.type(screen.getByLabelText("City"), "Reston");
    await user.click(screen.getByRole("button", { name: "Search" }));
    await waitFor(() => expect(lastRequestUrl(fetchMock)).toContain("city=Reston"));

    await user.click(screen.getByRole("button", { name: "Reset" }));

    expect(screen.getByLabelText("City")).toHaveValue("");
    await waitFor(() => expect(lastRequestUrl(fetchMock)).toBe("/api/listings?pageSize=10&page=1"));
    expect(currentLocation()).toBe("/");
  });
});
