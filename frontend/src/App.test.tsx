import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { StrictMode } from "react";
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

/**
 * Opens the search page in the given view. The default view follows the budget (List without one, Field with one), so
 * the other one is asked for explicitly in the URL.
 */
function inView(path: string, view: "field" | "list"): string {
  if (path !== "/" && !path.startsWith("/?")) return path;
  const url = new URL(path, "http://test");
  const hasBudget = (url.searchParams.get("targetBudget") ?? "").trim() !== "";
  if (view === "list" && hasBudget) url.searchParams.set("view", "list");
  if (view === "field" && !hasBudget) url.searchParams.set("view", "field");
  return `${url.pathname}${url.search}`;
}

function renderApp(path = "/", view: "field" | "list" = "list") {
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
    expect(cards().map((card) => card.querySelector(".fit-badge__value")?.textContent)).toEqual(["85% fit", "83% fit", "77% fit", "77% fit"]);
    expect(within(cards()[0]).getByRole("link")).toHaveAttribute("href", "/listing/MLS_A/A2?city=Springfield&targetBudget=500000&view=list");
  });

  it("sends the typed filters, trimmed, and resets to page 1 on a new search", async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn().mockResolvedValue(ok(page([listing({})], { totalPages: 3, total: 25 })));
    vi.stubGlobal("fetch", fetchMock);

    renderApp();
    await screen.findByText("123 Main St");

    await user.click(screen.getByRole("button", { name: "Next" }));
    await waitFor(() => expect(lastRequestUrl(fetchMock)).toBe("/api/listings?pageSize=12&page=2"));

    await user.type(screen.getByLabelText("City"), "  Reston ");
    await user.type(screen.getByLabelText("Min bedrooms"), "3");
    await user.type(screen.getByLabelText("Target budget (USD)"), "500000");
    await user.selectOptions(screen.getByLabelText("Per page"), "24");
    await user.click(screen.getByRole("button", { name: "Find homes" }));

    // A budget moves the search to the Field, which asks for every match in one page; the chosen size waits in the URL.
    await waitFor(() =>
      expect(lastRequestUrl(fetchMock)).toBe("/api/listings?minBedrooms=3&city=Reston&targetBudget=500000&pageSize=100&page=1"),
    );
    expect(currentLocation()).toBe("/?minBedrooms=3&city=Reston&targetBudget=500000&pageSize=24");
  });

  it("writes each search and page change to the URL", async () => {
    const user = userEvent.setup();
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(ok(page([listing({})], { totalPages: 3, total: 25 }))));

    // An explicit view=list keeps the List when the budget arrives.
    renderInView("/?view=list");
    await screen.findByText("123 Main St");
    expect(currentLocation()).toBe("/?view=list");

    await user.type(screen.getByLabelText("City"), " Springfield ");
    await user.type(screen.getByLabelText("Target budget (USD)"), "500000");
    await user.click(screen.getByRole("button", { name: "Find homes" }));
    await waitFor(() => expect(currentLocation()).toBe("/?city=Springfield&targetBudget=500000&view=list"));

    await screen.findByText("123 Main St");
    await user.click(screen.getByRole("button", { name: "Next" }));
    await waitFor(() => expect(currentLocation()).toBe("/?city=Springfield&targetBudget=500000&page=2&view=list"));
  });

  it("starts from the search in the URL: the form is filled in and that page is requested", async () => {
    const fetchMock = vi.fn().mockResolvedValue(ok(page([listing({})], { page: 2, total: 12, totalPages: 3, pageSize: 5 })));
    vi.stubGlobal("fetch", fetchMock);

    renderApp("/?city=Springfield&targetBudget=500000&pageSize=6&page=2");

    await screen.findByText("123 Main St");
    expect(lastRequestUrl(fetchMock)).toBe("/api/listings?city=Springfield&targetBudget=500000&pageSize=6&page=2");
    expect(screen.getByLabelText("City")).toHaveValue("Springfield");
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
      const city = new URL(url, "http://localhost").searchParams.get("city") ?? "anywhere";
      return Promise.resolve(ok(page([listing({ address: `House in ${city}` })])));
    });
    vi.stubGlobal("fetch", fetchMock);

    renderApp("/?city=Reston");
    await screen.findByText("House in Reston");

    await user.clear(screen.getByLabelText("City"));
    await user.type(screen.getByLabelText("City"), "Vienna");
    await user.click(screen.getByRole("button", { name: "Find homes" }));
    await screen.findByText("House in Vienna");

    await user.click(screen.getByRole("button", { name: "Browser back" }));

    expect(await screen.findByText("House in Reston")).toBeInTheDocument();
    expect(screen.getByLabelText("City")).toHaveValue("Reston");
    expect(lastRequestUrl(fetchMock)).toBe("/api/listings?city=Reston&pageSize=12&page=1");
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
    await user.click(screen.getByRole("button", { name: "Find homes" }));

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

    renderApp("/?city=Springfield&targetBudget=500000");
    await screen.findByText("456 Oak Ave");

    await user.clear(screen.getByLabelText("Target budget (USD)"));
    await user.type(screen.getByLabelText("Target budget (USD)"), "abc");
    await user.click(screen.getByRole("button", { name: "Find homes" }));
    await screen.findByRole("alert");

    expect(within(cards()[0]).getByRole("link")).toHaveAttribute("href", "/listing/MLS_A/A2?city=Springfield&targetBudget=500000&view=list");
  });

  it("opens a listing from its card, and the back link returns to the same filtered results and page", async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn().mockImplementation((url: string) =>
      Promise.resolve(ok(url.startsWith("/api/listings/MLS_A/A2") ? A2_DETAIL : { ...SPRINGFIELD_500K, page: 2, total: 14, totalPages: 4 })),
    );
    vi.stubGlobal("fetch", fetchMock);

    renderApp("/?city=Springfield&targetBudget=500000&pageSize=6&page=2");
    await screen.findByText("456 Oak Ave");

    await user.click(within(cards()[0]).getByRole("link"));

    expect(await screen.findByRole("heading", { level: 1, name: "456 Oak Ave" })).toBeInTheDocument();
    expect(currentLocation()).toBe("/listing/MLS_A/A2?city=Springfield&targetBudget=500000&pageSize=6&page=2&view=list");
    expect(lastRequestUrl(fetchMock)).toBe("/api/listings/MLS_A/A2?targetBudget=500000");
    expect(screen.getByRole("img", { name: "Exterior of 456 Oak Ave, Springfield" })).toBeInTheDocument();
    expect(screen.getByText("1 of 7")).toBeInTheDocument();

    await user.click(screen.getByRole("link", { name: "Back to your 14 homes" }));

    await screen.findByRole("list", { name: "Listings" });
    expect(currentLocation()).toBe("/?city=Springfield&targetBudget=500000&pageSize=6&page=2&view=list");
    expect(lastRequestUrl(fetchMock)).toBe("/api/listings?city=Springfield&targetBudget=500000&pageSize=6&page=2");
    expect(screen.getByLabelText("City")).toHaveValue("Springfield");
    expect(screen.getByLabelText("Target budget (USD)")).toHaveValue("500000");
    expect(screen.getByText(/Page 2 of 4/)).toBeInTheDocument();
  });

  it("flips a card's photo with its Next button without leaving the results", async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn().mockResolvedValue(ok(SPRINGFIELD_500K));
    vi.stubGlobal("fetch", fetchMock);

    renderApp("/?city=Springfield&targetBudget=500000");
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

    renderApp("/?city=Springfield&targetBudget=500000");
    await screen.findByText("456 Oak Ave");

    await user.click(within(cards()[0]).getByRole("link", { name: "456 Oak Ave" }));
    expect(await screen.findByRole("heading", { level: 1, name: "456 Oak Ave" })).toBeInTheDocument();
    expect(currentLocation()).toBe("/listing/MLS_A/A2?city=Springfield&targetBudget=500000&view=list");

    await user.click(screen.getByRole("link", { name: "Back to your 4 homes" }));
    await screen.findByRole("list", { name: "Listings" });

    await user.click(photoLink(cards()[0]));
    expect(await screen.findByRole("heading", { level: 1, name: "456 Oak Ave" })).toBeInTheDocument();
    expect(currentLocation()).toBe("/listing/MLS_A/A2?city=Springfield&targetBudget=500000&view=list");
  });

  it("does not open the listing from the click that follows a swipe, but does from the next tap", async () => {
    vi.stubGlobal("fetch", vi.fn().mockImplementation((url: string) => Promise.resolve(ok(url.startsWith("/api/listings/MLS_A/A2") ? A2_DETAIL : SPRINGFIELD_500K))));

    renderApp("/?city=Springfield&targetBudget=500000");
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

    renderApp("/?city=Springfield&targetBudget=500000");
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

    renderApp("/?city=Springfield&targetBudget=500000");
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
    expect(link).toHaveAttribute("href", "/listing/MLS%20A/A%202%26b?targetBudget=500000&view=list");

    await user.click(link);

    expect(await screen.findByRole("heading", { level: 1, name: "9 Odd Key Rd" })).toBeInTheDocument();
    expect(currentLocation()).toBe("/listing/MLS%20A/A%202%26b?targetBudget=500000&view=list");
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
    await user.type(screen.getByLabelText("City"), "Reston");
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
    await user.type(screen.getByLabelText("City"), "Reston");
    await user.click(screen.getByRole("button", { name: "Find homes" }));
    await waitFor(() => expect(lastRequestUrl(fetchMock)).toContain("city=Reston"));

    await user.click(screen.getByRole("button", { name: "Clear" }));

    expect(screen.getByLabelText("City")).toHaveValue("");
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
  const city = params.get("city");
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

    renderApp("/?city=Springfield&targetBudget=500000");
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

    renderApp("/?city=Springfield&targetBudget=500000");

    expect(await screen.findByRole("heading", { level: 2, name: "4 homes fit · sorted by fit" })).toBeInTheDocument();
    expect(screen.getByText("Showing 1–4 of 4 results · Page 1 of 1")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Clear" }));
    expect(await screen.findByRole("heading", { level: 2, name: "12 homes fit · sorted by fit" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Remove filter/ })).not.toBeInTheDocument();

    await user.type(screen.getByLabelText("City"), "Vienna");
    await user.click(screen.getByRole("button", { name: "Find homes" }));
    expect(await screen.findByRole("heading", { level: 2, name: "1 home fits · sorted by fit" })).toBeInTheDocument();
  });

  it("shows a × after each filled blank, in sentence order, named by the filter it removes", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(ok(page([listing({})]))));

    renderApp("/?minPrice=400000&maxPrice=600000&minBedrooms=3&city=Springfield&keyword=pets&targetBudget=500000");

    await screen.findByText("123 Main St");
    const clears = screen.getAllByRole("button", { name: /^Remove filter/ });
    expect(clears.map((clear) => clear.getAttribute("aria-label"))).toEqual([
      "Remove filter: Springfield",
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

  it("clicking the × after the city searches again without the city, from page 1, and clears the City input", async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn().mockImplementation(sampleApi);
    vi.stubGlobal("fetch", fetchMock);

    renderApp("/?city=Springfield&targetBudget=500000");
    await screen.findByRole("heading", { level: 2, name: "4 homes fit · sorted by fit" });

    await user.click(screen.getByRole("button", { name: "Remove filter: Springfield" }));

    expect(await screen.findByRole("heading", { level: 2, name: "12 homes fit · sorted by fit" })).toBeInTheDocument();
    expect(lastRequestUrl(fetchMock)).toBe("/api/listings?targetBudget=500000&pageSize=12&page=1");
    expect(currentLocation()).toBe("/?targetBudget=500000&view=list");
    expect(screen.getByLabelText("City")).toHaveValue("");
    expect(screen.getByLabelText("Target budget (USD)")).toHaveValue("500000");
  });

  it("moves focus to the cleared blank after a ×, so keyboard users keep their place", async () => {
    const user = userEvent.setup();
    vi.stubGlobal("fetch", vi.fn().mockImplementation(sampleApi));

    renderApp("/?city=Springfield&targetBudget=500000");
    await screen.findByRole("heading", { level: 2, name: "4 homes fit · sorted by fit" });

    await user.click(screen.getByRole("button", { name: "Remove filter: Springfield" }));

    expect(screen.getByLabelText("City")).toHaveFocus();
    await screen.findByRole("heading", { level: 2, name: "12 homes fit · sorted by fit" });
    expect(screen.getByLabelText("City")).toHaveFocus();
  });

  it("clearing a blank from a later page starts again from page 1 with the other filters", async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn().mockImplementation(sampleApi);
    vi.stubGlobal("fetch", fetchMock);

    renderApp("/?city=Reston&targetBudget=500000&pageSize=6&page=2");
    await screen.findByText("7 Reston Pkwy");

    await user.click(screen.getByRole("button", { name: "Remove filter: Near $500,000" }));

    await waitFor(() => expect(lastRequestUrl(fetchMock)).toBe("/api/listings?city=Reston&pageSize=6&page=1"));
    expect(await screen.findByText("Showing 1–6 of 7 results · Page 1 of 2")).toBeInTheDocument();
    expect(currentLocation()).toBe("/?city=Reston&pageSize=6");
    expect(screen.getByLabelText("Target budget (USD)")).toHaveValue("");
    expect(screen.getByLabelText("City")).toHaveValue("Reston");
  });

  it("changing Per page re-runs the search on screen from page 1 and leaves a rejected typed value in the form", async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn().mockImplementation((url: string) =>
      new URL(url, "http://localhost").searchParams.get("minPrice") === "abc"
        ? Promise.resolve(badRequest([{ field: "minPrice", message: "minPrice must be a number" }]))
        : sampleApi(url),
    );
    vi.stubGlobal("fetch", fetchMock);

    renderApp("/?city=Reston&targetBudget=500000&pageSize=6&page=2");
    await screen.findByText("7 Reston Pkwy");
    await user.type(screen.getByLabelText("Min price (USD)"), "abc");
    await user.click(screen.getByRole("button", { name: "Find homes" }));
    await screen.findByRole("alert");

    await user.selectOptions(screen.getByLabelText("Per page"), "24");

    expect(await screen.findByText("Showing 1–7 of 7 results · Page 1 of 1")).toBeInTheDocument();
    expect(lastRequestUrl(fetchMock)).toBe("/api/listings?city=Reston&targetBudget=500000&pageSize=24&page=1");
    expect(currentLocation()).toBe("/?city=Reston&targetBudget=500000&pageSize=24&view=list");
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
    await user.type(screen.getByLabelText("City"), "Vienna");

    await user.selectOptions(screen.getByLabelText("Per page"), "6");

    expect(await screen.findByText("Showing 1–6 of 12 results · Page 1 of 2")).toBeInTheDocument();
    expect(cards()).toHaveLength(6);
    expect(lastRequestUrl(fetchMock)).toBe("/api/listings?pageSize=6&page=1");
    expect(currentLocation()).toBe("/?pageSize=6");
    expect(screen.getByLabelText("City")).toHaveValue("Vienna");

    await user.click(screen.getByRole("button", { name: "Find homes" }));
    await waitFor(() => expect(lastRequestUrl(fetchMock)).toBe("/api/listings?city=Vienna&pageSize=6&page=1"));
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

    expect(await screen.findByRole("alert")).toHaveTextContent("pageSize must be at most 20");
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

  it("offers only the applicable ways out of an empty result, and Clear city searches again without the city", async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn().mockImplementation(sampleApi);
    vi.stubGlobal("fetch", fetchMock);

    renderApp("/?city=Nowhere");

    expect(await screen.findByRole("heading", { level: 2, name: "No homes in Nowhere fit yet." })).toBeInTheDocument();
    expect(emptyStateButtons()).toEqual(["Clear city", "Reset all filters"]);

    await user.click(screen.getByRole("button", { name: "Clear city" }));

    expect(await screen.findByRole("heading", { level: 2, name: "12 homes fit · sorted by fit" })).toBeInTheDocument();
    expect(lastRequestUrl(fetchMock)).toBe("/api/listings?pageSize=12&page=1");
    expect(currentLocation()).toBe("/");
    expect(screen.getByLabelText("City")).toHaveValue("");
  });

  it("each empty-state action clears just its own filters and keeps the page size", async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn().mockImplementation(sampleApi);
    vi.stubGlobal("fetch", fetchMock);

    renderApp("/?minPrice=1&maxPrice=2&minBedrooms=4&city=Nowhere&keyword=pool&targetBudget=500000&pageSize=24");
    await screen.findByText(/^No homes (in .+ )?fit yet\.$/);
    expect(emptyStateButtons()).toEqual(["Clear city", "Widen price range", "Clear keyword", "Reset all filters"]);

    await user.click(screen.getByRole("button", { name: "Widen price range" }));
    await waitFor(() =>
      expect(lastRequestUrl(fetchMock)).toBe("/api/listings?minBedrooms=4&city=Nowhere&keyword=pool&targetBudget=500000&pageSize=24&page=1"),
    );
    expect(screen.getByLabelText("Min price (USD)")).toHaveValue("");
    expect(screen.getByLabelText("Max price (USD)")).toHaveValue("");
    await waitFor(() => expect(emptyStateButtons()).toEqual(["Clear city", "Clear keyword", "Reset all filters"]));

    await user.click(screen.getByRole("button", { name: "Clear keyword" }));
    await waitFor(() => expect(lastRequestUrl(fetchMock)).toBe("/api/listings?minBedrooms=4&city=Nowhere&targetBudget=500000&pageSize=24&page=1"));
    await waitFor(() => expect(emptyStateButtons()).toEqual(["Clear city", "Reset all filters"]));

    await user.click(screen.getByRole("button", { name: "Reset all filters" }));
    await waitFor(() => expect(lastRequestUrl(fetchMock)).toBe("/api/listings?pageSize=24&page=1"));
    expect(await screen.findByRole("heading", { level: 2, name: "12 homes fit · sorted by fit" })).toBeInTheDocument();
    expect(currentLocation()).toBe("/?pageSize=24");
    expect(screen.getByLabelText("Min bedrooms")).toHaveValue("");
    expect(screen.getByLabelText("Target budget (USD)")).toHaveValue("");
  });

  it.each([
    ["minPrice", "Min price (USD)", "/?minPrice=900000&city=Nowhere"],
    ["maxPrice", "Max price (USD)", "/?maxPrice=1&city=Nowhere"],
  ])("offers Widen price range when only %s is set, and it clears both price bounds", async (_field, label, path) => {
    const user = userEvent.setup();
    const fetchMock = vi.fn().mockImplementation(sampleApi);
    vi.stubGlobal("fetch", fetchMock);

    renderApp(path);
    await screen.findByText(/^No homes (in .+ )?fit yet\.$/);
    expect(emptyStateButtons()).toEqual(["Clear city", "Widen price range", "Reset all filters"]);
    expect(screen.getByLabelText(label)).not.toHaveValue("");

    await user.click(screen.getByRole("button", { name: "Widen price range" }));

    await waitFor(() => expect(lastRequestUrl(fetchMock)).toBe("/api/listings?city=Nowhere&pageSize=12&page=1"));
    expect(currentLocation()).toBe("/?city=Nowhere");
    expect(screen.getByLabelText("Min price (USD)")).toHaveValue("");
    expect(screen.getByLabelText("Max price (USD)")).toHaveValue("");
    await waitFor(() => expect(emptyStateButtons()).toEqual(["Clear city", "Reset all filters"]));
  });

  it("labels the × buttons from the typed text: money text the API accepts is formatted, padded text is trimmed", async () => {
    const fetchMock = vi.fn().mockImplementation(sampleApi);
    vi.stubGlobal("fetch", fetchMock);

    // "400000." and "+500000" pass the API's plain-decimal rule; "+" must be %2B in a query string.
    renderApp("/?city=%20Reston%20&minPrice=400000.&targetBudget=%2B500000");

    expect(await screen.findByRole("heading", { level: 2, name: "7 homes fit · sorted by fit" })).toBeInTheDocument();
    expect(lastRequestUrl(fetchMock)).toBe("/api/listings?minPrice=400000.&city=Reston&targetBudget=%2B500000&pageSize=12&page=1");
    const clears = screen.getAllByRole("button", { name: /^Remove filter/ });
    expect(clears.map((clear) => clear.getAttribute("aria-label"))).toEqual(["Remove filter: Reston", "Remove filter: Near $500,000", "Remove filter: From $400,000"]);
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

    renderApp("/?city=Reston&targetBudget=500000");
    await screen.findByRole("heading", { level: 2, name: "7 homes fit · sorted by fit" });
    await user.type(screen.getByLabelText("Min price (USD)"), "abc");
    await user.click(screen.getByRole("button", { name: "Find homes" }));
    await screen.findByRole("alert");

    await user.click(screen.getByRole("button", { name: "Remove filter: Near $500,000" }));

    await waitFor(() => expect(lastRequestUrl(fetchMock)).toBe("/api/listings?city=Reston&pageSize=12&page=1"));
    await waitFor(() => expect(screen.queryByRole("alert")).not.toBeInTheDocument());
    expect(currentLocation()).toBe("/?city=Reston");
    // The form follows the search that was sent, so the rejected "abc" is gone.
    expect(screen.getByLabelText("Min price (USD)")).toHaveValue("");
    expect(screen.getByLabelText("Target budget (USD)")).toHaveValue("");
    expect(screen.getByLabelText("City")).toHaveValue("Reston");
  });

  it("offers Go to page 1 on a page past the last one, with the same filters", async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn().mockImplementation(sampleApi);
    vi.stubGlobal("fetch", fetchMock);

    renderApp("/?city=Springfield&page=9");
    expect(await screen.findByText("This page is past the last page of results.")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Go to page 1" }));

    await screen.findByText("456 Oak Ave");
    expect(cards()).toHaveLength(4);
    expect(lastRequestUrl(fetchMock)).toBe("/api/listings?city=Springfield&pageSize=12&page=1");
    expect(currentLocation()).toBe("/?city=Springfield");
  });
});

describe("App sentence, index rows and footer", () => {
  it("reads as a sentence with the filled blanks, showing money as dollars until the blank is focused", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(ok(SPRINGFIELD_500K)));

    const { container } = renderApp("/?city=Springfield&targetBudget=500000");
    await screen.findByText("456 Oak Ave");

    const lead = container.querySelector(".sentence--lead")!;
    expect(lead.textContent).toContain("Show me homes in ");
    expect(screen.getByLabelText("City")).toHaveValue("Springfield");
    // The input keeps the typed text; the dollars are a display overlay that gives way to the text on focus.
    expect(screen.getByLabelText("Target budget (USD)")).toHaveValue("500000");
    expect(lead.querySelector(".blank__display")).toHaveTextContent("$500,000");
    expect(screen.getByRole("button", { name: "Remove filter: Springfield" })).toBeInTheDocument();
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

    renderApp("/?city=Springfield&targetBudget=500000");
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

    renderApp("/?city=Springfield&targetBudget=500000");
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

    renderApp("/?city=Springfield&targetBudget=500000");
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
const FIELD_500K = page(
  SPRINGFIELD_500K.items.map((item, index) => ({ ...item, listedDate: ["2026-09-02", "2026-09-03", "2026-09-04", "2026-09-03"][index] })),
);
const FIELD_PATH = "/?city=Springfield&targetBudget=500000";

function homeButtons(): HTMLElement[] {
  return within(screen.getByRole("group", { name: "Homes by fit" })).getAllByRole("button");
}

function focusCard(): HTMLElement {
  return screen.getByRole("region", { name: "Selected home" });
}

function selectedAddress(): string | null {
  return within(focusCard()).getByRole("heading", { level: 3 }).textContent;
}

function fieldFetch(response: SearchResponse = FIELD_500K) {
  const fetchMock = vi.fn().mockImplementation((url: string) => Promise.resolve(ok(url.startsWith("/api/listings/MLS_") ? A2_DETAIL : response)));
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

function withoutBudget(response: SearchResponse): SearchResponse {
  return { ...response, items: response.items.map((item) => ({ ...item, scoreBreakdown: { budget: null, recency: item.scoreBreakdown.recency } })) };
}

/** The budget prompt is there while the first search loads too; wait for the results so the one tested is the settled one. */
async function findBudgetPrompt(): Promise<HTMLElement> {
  await screen.findByRole("heading", { level: 2, name: /homes? fit/ });
  return screen.getByText("Plot homes around your budget");
}

describe("App fit field", () => {
  it("opens in the Field view and asks for every match in one page of 100, leaving the URL as the search", async () => {
    const fetchMock = fieldFetch();

    renderApp(FIELD_PATH, "field");

    await waitFor(() => expect(homeButtons()).toHaveLength(4));
    expect(lastRequestUrl(fetchMock)).toBe("/api/listings?city=Springfield&targetBudget=500000&pageSize=100&page=1");
    expect(currentLocation()).toBe(FIELD_PATH);
    expect(screen.queryByRole("list", { name: "Listings" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Field" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "List" })).toHaveAttribute("aria-pressed", "false");
    expect(screen.queryByLabelText("Per page")).not.toBeInTheDocument();
  });

  it("names each home with its address, price, fit, gap to the budget and age, in rank order", async () => {
    fieldFetch();

    renderApp(FIELD_PATH, "field");

    await waitFor(() => expect(homeButtons()).toHaveLength(4));
    expect(homeButtons().map((button) => button.getAttribute("aria-label"))).toEqual([
      "456 Oak Ave, $525,000, 85% fit, $25,000 over budget, listed 51 days ago",
      "456 Oak Avenue, $527,500, 83% fit, $27,500 over budget, listed 50 days ago",
      "123 Main Street, Unit 4B, $452,000, 77% fit, $48,000 under budget, listed 49 days ago",
      "123 Main St, Apt 4B, $450,000, 77% fit, $50,000 under budget, listed 50 days ago",
    ]);
  });

  it("precedes the field with a summary naming the budget and the best fit", async () => {
    fieldFetch();

    renderApp(FIELD_PATH, "field");

    expect(await screen.findByText("4 homes plotted by price against your $500,000 budget and by days listed. Best fit: 456 Oak Ave, 85%.")).toBeInTheDocument();
  });

  it("plots each home where its price and age put it, over homes right of centre and under homes left", async () => {
    fieldFetch();

    renderApp(FIELD_PATH, "field");

    await waitFor(() => expect(homeButtons()).toHaveLength(4));
    const position = (button: HTMLElement) => [Number(button.style.getPropertyValue("--x")), Number(button.style.getPropertyValue("--y"))];
    const [a2, b8, b7, a1] = homeButtons().map(position);
    expect(a2[0]).toBeCloseTo(0.55, 6);
    expect(a2[1]).toBeCloseTo(51 / 180, 6);
    expect(b8[0]).toBeCloseTo(0.555, 6);
    expect(b7[0]).toBeCloseTo(0.404, 6);
    expect(a1[0]).toBeCloseTo(0.4, 6);
    expect(homeButtons()[0]).toHaveClass("fit-home--over");
    expect(homeButtons()[2]).toHaveClass("fit-home--under");
  });

  it("draws the crosshair, the three fit zones and the axis labels when there is a budget", async () => {
    fieldFetch();

    const { container } = renderApp(FIELD_PATH, "field");

    await waitFor(() => expect(homeButtons()).toHaveLength(4));
    expect(container.querySelectorAll(".fit-zone")).toHaveLength(3);
    expect(container.querySelectorAll(".fit-target")).toHaveLength(2);
    for (const text of ["80% fit", "60% fit", "40% fit", "your target", "← under budget", "over budget →", "listed today", "180+ days"]) {
      expect(container.querySelector(".fit-plot__svg")).toHaveTextContent(text);
    }
    expect(screen.queryByText("Plot homes around your budget")).not.toBeInTheDocument();
  });

  it("selects the best fit first and shows it in the focus card with its reason and a link to the detail page", async () => {
    fieldFetch();

    renderApp(FIELD_PATH, "field");

    await waitFor(() => expect(homeButtons()).toHaveLength(4));
    expect(selectedAddress()).toBe("456 Oak Ave");
    expect(homeButtons()[0]).toHaveClass("fit-home--selected");
    const card = within(focusCard());
    expect(card.getByText("$525,000")).toBeInTheDocument();
    expect(card.getByText("85% fit")).toBeInTheDocument();
    expect(card.getByText("$25k over · listed 51 days ago")).toBeInTheDocument();
    expect(card.getByRole("link", { name: "Open home →" })).toHaveAttribute("href", "/listing/MLS_A/A2?city=Springfield&targetBudget=500000");
  });

  it("selects a home on hover and on focus", async () => {
    const user = userEvent.setup();
    fieldFetch();

    renderApp(FIELD_PATH, "field");

    await waitFor(() => expect(homeButtons()).toHaveLength(4));
    await user.hover(homeButtons()[2]);
    expect(selectedAddress()).toBe("123 Main Street, Unit 4B");
    expect(homeButtons()[2]).toHaveClass("fit-home--selected");
    expect(homeButtons()[0]).not.toHaveClass("fit-home--selected");

    act(() => homeButtons()[1].focus());
    expect(selectedAddress()).toBe("456 Oak Avenue");
  });

  it("walks the homes in rank order with the arrow keys, Home and End, stopping at the ends", async () => {
    const user = userEvent.setup();
    fieldFetch();

    renderApp(FIELD_PATH, "field");

    await waitFor(() => expect(homeButtons()).toHaveLength(4));
    act(() => homeButtons()[0].focus());

    const order = ["456 Oak Ave", "456 Oak Avenue", "123 Main Street, Unit 4B", "123 Main St, Apt 4B"];
    await user.keyboard("{ArrowRight}");
    expect(selectedAddress()).toBe(order[1]);
    expect(homeButtons()[1]).toHaveFocus();
    await user.keyboard("{ArrowDown}");
    expect(selectedAddress()).toBe(order[2]);
    await user.keyboard("{ArrowRight}{ArrowRight}");
    expect(selectedAddress()).toBe(order[3]);
    expect(homeButtons()[3]).toHaveFocus();
    await user.keyboard("{ArrowUp}");
    expect(selectedAddress()).toBe(order[2]);
    await user.keyboard("{ArrowLeft}");
    expect(selectedAddress()).toBe(order[1]);
    await user.keyboard("{End}");
    expect(selectedAddress()).toBe(order[3]);
    await user.keyboard("{Home}");
    expect(selectedAddress()).toBe(order[0]);
    await user.keyboard("{ArrowLeft}");
    expect(selectedAddress()).toBe(order[0]);
  });

  it("makes every home a button in the tab order, ranked", async () => {
    fieldFetch();

    renderApp(FIELD_PATH, "field");

    await waitFor(() => expect(homeButtons()).toHaveLength(4));
    expect(homeButtons().map((button) => button.tagName)).toEqual(["BUTTON", "BUTTON", "BUTTON", "BUTTON"]);
    expect(homeButtons().map((button) => button.tabIndex)).toEqual([0, 0, 0, 0]);
    expect(homeButtons()[0].getAttribute("aria-label")).toMatch(/^456 Oak Ave,/);
  });

  it("opens the detail page on Enter, and its back link returns to the Field view of the same search", async () => {
    const user = userEvent.setup();
    const fetchMock = fieldFetch();

    renderApp(FIELD_PATH, "field");
    await waitFor(() => expect(homeButtons()).toHaveLength(4));

    act(() => homeButtons()[2].focus());
    await user.keyboard("{Enter}");

    expect(await screen.findByRole("heading", { level: 1 })).toBeInTheDocument();
    expect(currentLocation()).toBe("/listing/MLS_B/B7?city=Springfield&targetBudget=500000");

    await user.click(screen.getByRole("link", { name: "Back to your 4 homes" }));

    await waitFor(() => expect(homeButtons()).toHaveLength(4));
    expect(currentLocation()).toBe(FIELD_PATH);
    expect(lastRequestUrl(fetchMock)).toBe("/api/listings?city=Springfield&targetBudget=500000&pageSize=100&page=1");
  });

  it("opens a List-view home's detail page with view=list so the back link returns to the List", async () => {
    const user = userEvent.setup();
    fieldFetch(page(SPRINGFIELD_500K.items));

    renderApp(FIELD_PATH);
    await screen.findByRole("list", { name: "Listings" });
    await user.click(within(cards()[0]).getByRole("link"));
    expect(await screen.findByRole("heading", { level: 1 })).toBeInTheDocument();
    expect(currentLocation()).toBe("/listing/MLS_A/A2?city=Springfield&targetBudget=500000&view=list");

    await user.click(screen.getByRole("link", { name: "Back to your 4 homes" }));
    expect(await screen.findByRole("list", { name: "Listings" })).toBeInTheDocument();
    expect(currentLocation()).toBe("/?city=Springfield&targetBudget=500000&view=list");
  });

  it("on touch, the first tap selects a home and the second opens it", async () => {
    fieldFetch();

    renderApp(FIELD_PATH, "field");
    await waitFor(() => expect(homeButtons()).toHaveLength(4));
    const b7 = homeButtons()[2];

    fireEvent.pointerDown(b7, { pointerType: "touch", pointerId: 3, isPrimary: true });
    act(() => b7.focus());
    fireEvent.click(b7);

    expect(selectedAddress()).toBe("123 Main Street, Unit 4B");
    expect(currentLocation()).toBe(FIELD_PATH);

    fireEvent.pointerDown(b7, { pointerType: "touch", pointerId: 4, isPrimary: true });
    fireEvent.click(b7);

    expect(await screen.findByRole("heading", { level: 1 })).toBeInTheDocument();
    expect(currentLocation()).toBe("/listing/MLS_B/B7?city=Springfield&targetBudget=500000");
  });

  it("swipes the focus card to the next and previous home by rank, but leaves the photo's own swipe alone", async () => {
    fieldFetch();

    renderApp(FIELD_PATH, "field");
    await waitFor(() => expect(homeButtons()).toHaveLength(4));
    const body = focusCard().querySelector<HTMLElement>(".focus-card__body")!;

    fireEvent.pointerDown(body, { clientX: 250, clientY: 80, pointerId: 1, isPrimary: true });
    fireEvent.pointerUp(body, { clientX: 150, clientY: 84, pointerId: 1, isPrimary: true });
    expect(selectedAddress()).toBe("456 Oak Avenue");
    expect(homeButtons()[1]).toHaveClass("fit-home--selected");

    fireEvent.pointerDown(body, { clientX: 150, clientY: 80, pointerId: 2, isPrimary: true });
    fireEvent.pointerUp(body, { clientX: 250, clientY: 84, pointerId: 2, isPrimary: true });
    expect(selectedAddress()).toBe("456 Oak Ave");

    const photo = focusCard().querySelector<HTMLElement>(".card-carousel")!;
    fireEvent.pointerDown(photo, { clientX: 250, clientY: 80, pointerId: 5, isPrimary: true });
    fireEvent.pointerUp(photo, { clientX: 150, clientY: 84, pointerId: 5, isPrimary: true });
    expect(selectedAddress()).toBe("456 Oak Ave");
    expect(within(focusCard()).getByRole("img")).toHaveAttribute("src", "/api/photos/MLS_A-A2-living-room.jpg");
  });

  it("without a budget shows a ghosted field and a budget prompt: no crosshair, zones, labels or homes", async () => {
    fieldFetch(withoutBudget(FIELD_500K));

    const { container } = renderApp("/", "field");

    expect(await findBudgetPrompt()).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "Budget to plot around" })).toHaveValue("");
    expect(screen.getByRole("button", { name: "Show fit" })).toBeInTheDocument();
    expect(container.querySelector(".fit-plot")).toHaveClass("fit-plot--ghost");
    expect(container.querySelectorAll(".fit-ghost")).toHaveLength(5);
    expect(container.querySelectorAll(".fit-zone")).toHaveLength(0);
    expect(container.querySelectorAll(".fit-target")).toHaveLength(0);
    expect(container.querySelector(".fit-plot__svg")).toHaveTextContent("");
    expect(container.querySelectorAll(".fit-home")).toHaveLength(0);
    expect(screen.getByText("Set a budget to compare homes.")).toBeInTheDocument();
    expect(screen.queryByText("Add a budget to see your fit zones.")).not.toBeInTheDocument();
    expect(screen.getByLabelText("Target budget (USD)")).toHaveValue("");
  });

  it("submits the prompt's budget as a re-filter: the sentence's blank fills in, the URL gains it, page 1, and the field draws", async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn().mockImplementation((url: string) => Promise.resolve(ok(url.includes("targetBudget") ? FIELD_500K : withoutBudget(FIELD_500K))));
    vi.stubGlobal("fetch", fetchMock);

    const { container } = renderApp("/?view=field&pageSize=24&page=2", "field");
    await findBudgetPrompt();
    expect(container.querySelectorAll(".fit-target-pulse")).toHaveLength(0);

    await user.type(screen.getByRole("textbox", { name: "Budget to plot around" }), "500000");
    await user.click(screen.getByRole("button", { name: "Show fit" }));

    await waitFor(() => expect(container.querySelectorAll(".fit-zone")).toHaveLength(3));
    expect(container.querySelectorAll(".fit-target-pulse")).toHaveLength(1);
    expect(screen.queryByText("Plot homes around your budget")).not.toBeInTheDocument();
    expect(screen.getByLabelText("Target budget (USD)")).toHaveValue("500000");
    expect(currentLocation()).toBe("/?targetBudget=500000&pageSize=24");
    expect(lastRequestUrl(fetchMock)).toBe("/api/listings?targetBudget=500000&pageSize=100&page=1");
    expect(homeButtons()[0]).toHaveAttribute("aria-label", expect.stringContaining("$25,000 over budget"));
  });

  it("submits the prompt with Enter, and shows the API's complaint about a bad budget in the usual places", async () => {
    const user = userEvent.setup();
    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation((url: string) =>
        Promise.resolve(url.includes("targetBudget=abc") ? badRequest([{ field: "targetBudget", message: "targetBudget must be a number" }]) : ok(withoutBudget(FIELD_500K))),
      ),
    );

    renderApp("/", "field");
    await findBudgetPrompt();

    await user.type(screen.getByRole("textbox", { name: "Budget to plot around" }), "abc{Enter}");

    expect(await screen.findByRole("alert")).toHaveTextContent("targetBudget must be a number");
    expect(screen.getByLabelText("Target budget (USD)")).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByLabelText("Target budget (USD)")).toHaveValue("abc");
    expect(screen.getByRole("textbox", { name: "Budget to plot around" })).toHaveValue("abc");
    expect(screen.queryByText("The results below are from your previous search.")).not.toBeInTheDocument();
  });

  it("reads a budget only as the API does: 1e5 is no budget, so the prompt shows and nothing is drawn at $100,000 while the search loads", async () => {
    const response = deferred<Response>();
    vi.stubGlobal("fetch", vi.fn().mockReturnValue(response.promise));

    const { container } = renderInView("/?view=field&targetBudget=1e5");

    expect(screen.getByText("Loading listings…")).toBeInTheDocument();
    expect(screen.getByText("Plot homes around your budget")).toBeInTheDocument();
    expect(container.querySelector(".fit-plot")).toHaveClass("fit-plot--ghost");
    expect(container.querySelectorAll(".fit-target")).toHaveLength(0);
    expect(document.body.innerHTML).not.toContain("100,000");

    await act(async () => response.resolve(badRequest([{ field: "targetBudget", message: "targetBudget must be a number" }])));

    expect(await screen.findByRole("alert")).toHaveTextContent("targetBudget must be a number");
    expect(screen.getByLabelText("Target budget (USD)")).toHaveValue("1e5");
    expect(document.body.innerHTML).not.toContain("100,000");
  });

  it("empties the budget prompt once a budget lands, so it is blank when the Field is without one again; a rejected budget stays to be corrected", async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn().mockImplementation((url: string) => {
      const budget = new URL(url, "http://localhost").searchParams.get("targetBudget");
      if (budget === "abc") return Promise.resolve(badRequest([{ field: "targetBudget", message: "targetBudget must be a number" }]));
      return Promise.resolve(ok(budget ? FIELD_500K : withoutBudget(FIELD_500K)));
    });
    vi.stubGlobal("fetch", fetchMock);

    const { container } = renderInView("/?view=field");
    await findBudgetPrompt();
    await user.type(screen.getByRole("textbox", { name: "Budget to plot around" }), "500000");
    await user.click(screen.getByRole("button", { name: "Show fit" }));
    await waitFor(() => expect(homeButtons()).toHaveLength(4));
    expect(currentLocation()).toBe("/?targetBudget=500000");

    // Browser Back to the Field without a budget: the prompt is back, as blank as the sentence's budget.
    await user.click(screen.getByRole("button", { name: "Browser back" }));
    await waitFor(() => expect(container.querySelectorAll(".fit-home")).toHaveLength(0));
    await settled();
    expect(currentLocation()).toBe("/?view=field");
    expect(screen.getByLabelText("Target budget (USD)")).toHaveValue("");
    expect(screen.getByRole("textbox", { name: "Budget to plot around" })).toHaveValue("");

    // The same after the sentence's ×, which returns to the List (the default without a budget); the Field then asks afresh.
    await user.type(screen.getByRole("textbox", { name: "Budget to plot around" }), "500000{Enter}");
    await waitFor(() => expect(homeButtons()).toHaveLength(4));
    await user.click(screen.getByRole("button", { name: "Remove filter: Near $500,000" }));
    await screen.findByRole("list", { name: "Listings" });
    await user.click(screen.getByRole("button", { name: "Field" }));
    await settled();
    expect(screen.getByLabelText("Target budget (USD)")).toHaveValue("");
    expect(screen.getByRole("textbox", { name: "Budget to plot around" })).toHaveValue("");

    // A rejected budget leaves the Field without one, so its text stays in the prompt to be corrected.
    await user.type(screen.getByRole("textbox", { name: "Budget to plot around" }), "abc{Enter}");
    expect(await screen.findByRole("alert")).toHaveTextContent("targetBudget must be a number");
    expect(screen.getByRole("textbox", { name: "Budget to plot around" })).toHaveValue("abc");
  });

  it("does not pulse the crosshair when the field opens with a budget already set", async () => {
    fieldFetch();

    const { container } = renderApp(FIELD_PATH, "field");

    await waitFor(() => expect(container.querySelectorAll(".fit-zone")).toHaveLength(3));
    await waitFor(() => expect(homeButtons()).toHaveLength(4));
    expect(container.querySelectorAll(".fit-target-pulse")).toHaveLength(0);
  });

  it("keeps a home's button when results change, so it can glide, and drops the ones that left", async () => {
    const user = userEvent.setup();
    const narrowed = page([FIELD_500K.items[0]]);
    const fetchMock = vi.fn().mockImplementation((url: string) => Promise.resolve(ok(url.includes("minBedrooms=3") ? narrowed : FIELD_500K)));
    vi.stubGlobal("fetch", fetchMock);

    renderApp(FIELD_PATH, "field");
    await waitFor(() => expect(homeButtons()).toHaveLength(4));
    const a2 = homeButtons()[0];

    await user.type(screen.getByLabelText("Min bedrooms"), "3");
    await user.click(screen.getByRole("button", { name: "Find homes" }));

    await waitFor(() => expect(homeButtons()).toHaveLength(1));
    expect(homeButtons()[0]).toBe(a2);
  });

  it("says when more homes matched than the field plots", async () => {
    fieldFetch(page(FIELD_500K.items, { total: 140, pageSize: 100, totalPages: 2 }));

    renderApp(FIELD_PATH, "field");

    expect(await screen.findByText("Showing the top 100 of 140 homes")).toBeInTheDocument();
    expect(screen.getByText(/4 of 140 homes plotted/)).toBeInTheDocument();
  });

  it("shows the empty state, not an empty field, when nothing matches", async () => {
    fieldFetch(page([]));

    renderApp("/?city=Nowhere", "field");

    expect(await screen.findByText("No homes in Nowhere fit yet.")).toBeInTheDocument();
    expect(screen.queryByRole("group", { name: "Homes by fit" })).not.toBeInTheDocument();
  });

  it("shows the axes and zones at once while the first results load, then the homes", async () => {
    const pending = deferred<Response>();
    vi.stubGlobal("fetch", vi.fn().mockReturnValue(pending.promise));

    const { container } = renderApp(FIELD_PATH, "field");

    expect(container.querySelectorAll(".fit-zone")).toHaveLength(3);
    expect(screen.queryAllByRole("button", { name: /% fit,/ })).toHaveLength(0);

    await act(async () => pending.resolve(ok(FIELD_500K)));
    await waitFor(() => expect(homeButtons()).toHaveLength(4));
  });
});

describe("App view toggle", () => {
  it("switches to the paged List without touching the typed form, writing view=list and requesting the URL's paging", async () => {
    const user = userEvent.setup();
    const fetchMock = fieldFetch();

    renderApp("/?city=Springfield&targetBudget=500000&pageSize=6&page=2", "field");
    await waitFor(() => expect(homeButtons()).toHaveLength(4));
    expect(lastRequestUrl(fetchMock)).toBe("/api/listings?city=Springfield&targetBudget=500000&pageSize=100&page=1");

    await user.type(screen.getByLabelText("City"), "x");
    await user.click(screen.getByRole("button", { name: "List" }));

    await screen.findByRole("list", { name: "Listings" });
    expect(lastRequestUrl(fetchMock)).toBe("/api/listings?city=Springfield&targetBudget=500000&pageSize=6&page=2");
    expect(currentLocation()).toBe("/?city=Springfield&targetBudget=500000&pageSize=6&page=2&view=list");
    expect(screen.getByLabelText("City")).toHaveValue("Springfieldx");
    expect(screen.getByLabelText("Per page")).toHaveValue("6");
  });

  it("switches back to the Field with a single page of 100 and returns to List with the same paging", async () => {
    const user = userEvent.setup();
    const fetchMock = fieldFetch(page(FIELD_500K.items, { total: 14, totalPages: 3, page: 2, pageSize: 5 }));

    renderApp("/?city=Springfield&targetBudget=500000&pageSize=6&page=2");
    await screen.findByRole("list", { name: "Listings" });

    await user.click(screen.getByRole("button", { name: "Field" }));
    await waitFor(() => expect(homeButtons()).toHaveLength(4));
    expect(lastRequestUrl(fetchMock)).toBe("/api/listings?city=Springfield&targetBudget=500000&pageSize=100&page=1");
    expect(currentLocation()).toBe("/?city=Springfield&targetBudget=500000&pageSize=6&page=2");

    await user.click(screen.getByRole("button", { name: "List" }));
    await screen.findByRole("list", { name: "Listings" });
    expect(lastRequestUrl(fetchMock)).toBe("/api/listings?city=Springfield&targetBudget=500000&pageSize=6&page=2");
    const perPage = screen.getByLabelText<HTMLSelectElement>("Per page");
    expect(perPage).toHaveValue("6");
    expect(Array.from(perPage.options).map((option) => option.value)).not.toContain("100");
  });

  it("never offers 100 in Per page, even after a filter is cleared from the Field view", async () => {
    const user = userEvent.setup();
    const fetchMock = fieldFetch();

    renderApp("/?city=Springfield&targetBudget=500000&pageSize=24", "field");
    await waitFor(() => expect(homeButtons()).toHaveLength(4));

    await user.click(screen.getByRole("button", { name: "Remove filter: Springfield" }));
    await waitFor(() => expect(lastRequestUrl(fetchMock)).toBe("/api/listings?targetBudget=500000&pageSize=100&page=1"));
    expect(currentLocation()).toBe("/?targetBudget=500000&pageSize=24");

    await user.click(screen.getByRole("button", { name: "List" }));
    await screen.findByRole("list", { name: "Listings" });
    expect(screen.getByLabelText("Per page")).toHaveValue("24");
    expect(lastRequestUrl(fetchMock)).toBe("/api/listings?targetBudget=500000&pageSize=24&page=1");
  });

  it("round-trips view=list through the URL and keeps the List's Sort and Per page", async () => {
    fieldFetch();

    renderApp("/?view=list");

    expect(await screen.findByRole("list", { name: "Listings" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "List" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByLabelText("Sort")).toBeInTheDocument();
    expect(screen.getByLabelText("Per page")).toBeInTheDocument();
    // One page of results has nowhere to page to, so Previous / Next stay out of the way.
    expect(screen.queryByRole("navigation", { name: "Pagination" })).not.toBeInTheDocument();
  });

  it("keeps the view when the search changes", async () => {
    const user = userEvent.setup();
    fieldFetch();

    renderApp("/?view=list");
    await screen.findByRole("list", { name: "Listings" });
    await user.type(screen.getByLabelText("City"), "Reston");
    await user.click(screen.getByRole("button", { name: "Find homes" }));

    await waitFor(() => expect(currentLocation()).toBe("/?city=Reston"));
  });
});

describe("App fit field motion", () => {
  function stubAnimate() {
    const animate = vi.fn();
    Object.defineProperty(HTMLElement.prototype, "animate", { value: animate, configurable: true, writable: true });
    return animate;
  }

  afterEach(() => {
    delete (HTMLElement.prototype as { animate?: unknown }).animate;
  });

  async function setBudgetOnField() {
    const user = userEvent.setup();
    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation((url: string) => Promise.resolve(ok(url.includes("targetBudget") ? FIELD_500K : withoutBudget(FIELD_500K)))),
    );
    renderApp("/", "field");
    await findBudgetPrompt();
    await user.type(screen.getByLabelText("Target budget (USD)"), "500000");
    await user.click(screen.getByRole("button", { name: "Find homes" }));
    await waitFor(() => expect(screen.queryByText("Plot homes around your budget")).not.toBeInTheDocument());
  }

  async function changeBudget(text: string) {
    const user = userEvent.setup();
    await user.clear(screen.getByLabelText("Target budget (USD)"));
    await user.type(screen.getByLabelText("Target budget (USD)"), text);
    await user.click(screen.getByRole("button", { name: "Find homes" }));
  }

  it("fades the homes in when they first arrive and glides them to their new places when results change", async () => {
    const animate = stubAnimate();

    await setBudgetOnField();
    await changeBudget("450000");
    await waitFor(() => expect(animate.mock.calls.filter(([frames]) => "transform" in frames[0]).length).toBeGreaterThan(0));

    const fades = animate.mock.calls.filter(([frames]) => "opacity" in frames[0]);
    const glides = animate.mock.calls.filter(([frames]) => "transform" in frames[0]);
    expect(fades).toHaveLength(4);
    expect(glides.length).toBeGreaterThan(0);
    expect(glides[0][1]).toMatchObject({ duration: 400 });
    expect(glides[0][0][0].transform).toMatch(/^translate\(/);
    expect(glides[0][0][0].transform).not.toBe(glides[0][0][1].transform);
  });

  it("does not glide or fade under prefers-reduced-motion", async () => {
    const animate = stubAnimate();
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: query.includes("prefers-reduced-motion"), media: query, addEventListener() {}, removeEventListener() {} }));

    await setBudgetOnField();
    await changeBudget("450000");
    // Only the 450000 results name 123 Main St as on budget; the 500000 Field already had homes plotted.
    await screen.findByRole("button", { name: /123 Main St.*on budget/ });

    expect(animate).not.toHaveBeenCalled();
  });
  it("restarts a glide that is still running from where the home is on screen, cancelling the old one", async () => {
    const running = new Set<Element>();
    const glides: Array<{ element: HTMLElement; from: string; cancel: ReturnType<typeof vi.fn> }> = [];
    Object.defineProperty(HTMLElement.prototype, "animate", {
      configurable: true,
      writable: true,
      value: function (this: HTMLElement, frames: Keyframe[]) {
        if (!("transform" in frames[0])) return { cancel() {}, onfinish: null };
        const cancel = vi.fn(() => running.delete(this));
        running.add(this);
        glides.push({ element: this, from: String(frames[0].transform), cancel });
        return { cancel, onfinish: null };
      },
    });
    // Mid-glide, a home is drawn 7 px right of and 3 px below the place its button is given.
    const measure = Element.prototype.getBoundingClientRect;
    const rect = vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
      if (!running.has(this)) return measure.call(this);
      return { left: 7, top: 3, right: 7, bottom: 3, x: 7, y: 3, width: 0, height: 0, toJSON: () => ({}) } as DOMRect;
    });
    try {
      // The plot keeps its 640 x 427 fallback size here: 532 x 361 px inside the margins (96 px left for the age labels).
      const place = (button: Element): [number, number] => {
        const style = (button as HTMLElement).style;
        return [
          Number(style.getPropertyValue("--x")) * 532 + parseFloat(style.getPropertyValue("--nx")),
          Number(style.getPropertyValue("--y")) * 361 + parseFloat(style.getPropertyValue("--ny")),
        ];
      };

      await setBudgetOnField();
      await changeBudget("450000");
      await waitFor(() => expect(glides.length).toBeGreaterThan(0));
      const first = [...glides];
      const before = new Map(homeButtons().map((button) => [button, place(button)]));

      // A new budget lands while those glides still run.
      await changeBudget("420000");
      await waitFor(() => expect(glides.length).toBeGreaterThan(first.length));

      for (const glide of first) expect(glide.cancel).toHaveBeenCalledTimes(1);
      for (const glide of glides.slice(first.length)) {
        const [x0, y0] = before.get(glide.element)!;
        const [x1, y1] = place(glide.element);
        const [, fromX, fromY] = /^translate\((-?[\d.]+)px, (-?[\d.]+)px\)$/.exec(glide.from)!.map(Number);
        expect(fromX).toBeCloseTo(x0 + 7 - x1, 0);
        expect(fromY).toBeCloseTo(y0 + 3 - y1, 0);
      }
    } finally {
      rect.mockRestore();
    }
  });
});

const PREVIOUS_NOTE = "The results below are from your previous search.";

/** What can go wrong with the request right after a view switch: the API unreachable, or a 400. */
const FAILURES: Array<[string, () => Promise<Response>, RegExp]> = [
  ["the request fails", () => Promise.reject(new TypeError("Failed to fetch")), /backend is running/],
  ["the API rejects it", () => Promise.resolve(badRequest([{ field: "keyword", message: "keyword must be at most 100 characters" }])), /keyword must be at most 100 characters/],
];

function rowText(selector: string): Array<string | null | undefined> {
  return cards().map((card) => card.querySelector(selector)?.textContent);
}

const RESTON_2_TO_7 = ["2 Reston Pkwy", "3 Reston Pkwy", "4 Reston Pkwy", "5 Reston Pkwy", "6 Reston Pkwy", "7 Reston Pkwy"];

describe("App view switch whose request fails", () => {
  it.each(FAILURES)("Field to List, when %s: the List shows its page cut from the plotted homes, with the note, and no skeleton", async (_case, failure, message) => {
    const user = userEvent.setup();
    const gate = deferred<void>();
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(ok(page(SAMPLE_HOMES, { pageSize: 100 })))
      .mockImplementationOnce(() => gate.promise.then(failure))
      .mockImplementation(sampleApi);
    vi.stubGlobal("fetch", fetchMock);

    // The budget keeps the Field the default view; without one the Field is only a budget prompt.
    const { container } = renderApp("/?targetBudget=500000&pageSize=6&page=2", "field");
    await waitFor(() => expect(homeButtons()).toHaveLength(12));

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
    expect(currentLocation()).toBe("/?targetBudget=500000&pageSize=6&page=2&view=list");
    expect(rowText(".listing-card__address")).toEqual(RESTON_2_TO_7);
    expect(rowText(".listing-card__rank")).toEqual(["07", "08", "09", "10", "11", "12"]);
    expect(screen.getByText("Showing 7–12 of 12 results · Page 2 of 2")).toBeInTheDocument();
    expect(screen.getByRole("list", { name: "Listings" })).not.toHaveClass("card-grid--busy");
    expect(container.querySelector(".card-grid[aria-hidden]")).toBeNull();
    expect(screen.queryByText("Loading listings…")).not.toBeInTheDocument();

    // Previous / Next page from that page, not from the Field's single page.
    await user.click(screen.getByRole("button", { name: "Previous" }));
    await screen.findByText("Showing 1–6 of 12 results · Page 1 of 2");
    expect(lastRequestUrl(fetchMock)).toBe("/api/listings?targetBudget=500000&pageSize=6&page=1");
  });

  it.each(FAILURES)("List to Field, when %s: the field plots the List page's homes and says how many and which, with the note", async (_case, failure, message) => {
    const user = userEvent.setup();
    const gate = deferred<void>();
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(ok(page(SAMPLE_HOMES.slice(6, 12), { total: 12, page: 2, pageSize: 6, totalPages: 2 })))
      .mockImplementationOnce(() => gate.promise.then(failure));
    vi.stubGlobal("fetch", fetchMock);

    const { container } = renderApp("/?targetBudget=500000&pageSize=6&page=2&view=list");
    await screen.findByText("2 Reston Pkwy");

    await user.click(screen.getByRole("button", { name: "Field" }));
    expect(lastRequestUrl(fetchMock)).toBe("/api/listings?targetBudget=500000&pageSize=100&page=1");
    // While the Field's own request loads, the plot is empty: a List page is never passed off as every match.
    expect(screen.queryAllByRole("button", { name: /% fit,/ })).toHaveLength(0);

    await act(async () => gate.resolve());

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(message);
    expect(alert).toHaveTextContent(PREVIOUS_NOTE);
    expect(screen.getByRole("button", { name: "Field" })).toHaveAttribute("aria-pressed", "true");
    expect(homeButtons().map((button) => button.getAttribute("aria-label")?.split(",")[0])).toEqual(RESTON_2_TO_7);
    expect(selectedAddress()).toBe("2 Reston Pkwy");
    expect(screen.getByText("Showing the 6 homes from your previous search, ranked 7–12 of 12")).toBeInTheDocument();
    expect(
      screen.getByText("Showing the 6 homes from your previous search, ranked 7–12 of 12, plotted by price against your $500,000 budget and by days listed. Best fit shown: 2 Reston Pkwy, 77%."),
    ).toBeInTheDocument();
    expect(container.querySelector(".card-grid[aria-hidden]")).toBeNull();
    expect(screen.queryByText("Loading listings…")).not.toBeInTheDocument();
  });

  it("List to Field with every match on the List page: says it shows the homes from the previous search, not that they were plotted afresh", async () => {
    const user = userEvent.setup();
    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(ok(FIELD_500K)).mockRejectedValueOnce(new TypeError("Failed to fetch")));

    renderApp(FIELD_PATH);
    await screen.findByText("456 Oak Ave");
    await user.click(screen.getByRole("button", { name: "Field" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(PREVIOUS_NOTE);
    await waitFor(() => expect(homeButtons()).toHaveLength(4));
    expect(screen.getByText("Showing the 4 homes from your previous search")).toBeInTheDocument();
    expect(
      screen.getByText("Showing the 4 homes from your previous search, plotted by price against your $500,000 budget and by days listed. Best fit: 456 Oak Ave, 85%."),
    ).toBeInTheDocument();
  });

  it("Field to List on a page past the 100 plotted homes, when the request fails: says the page could not be loaded and offers page 1, with no note", async () => {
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

    const { container } = renderApp("/?targetBudget=500000&pageSize=48&page=3", "field");
    await waitFor(() => expect(homeButtons()).toHaveLength(100));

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
    expect(currentLocation()).toBe("/?targetBudget=500000&pageSize=48&view=list");
  });
});

describe("App fit field through errors, stale responses and empty results", () => {
  it("keeps the plotted homes on screen when a search is rejected, marks the blank and says so", async () => {
    const user = userEvent.setup();
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValueOnce(ok(FIELD_500K))
        .mockResolvedValueOnce(badRequest([{ field: "minPrice", message: "minPrice must be a number" }])),
    );

    renderApp(FIELD_PATH, "field");
    await waitFor(() => expect(homeButtons()).toHaveLength(4));

    await user.type(screen.getByLabelText("Min price (USD)"), "abc");
    await user.click(screen.getByRole("button", { name: "Find homes" }));

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("minPrice must be a number");
    expect(alert).toHaveTextContent(PREVIOUS_NOTE);
    expect(screen.getByLabelText("Min price (USD)")).toHaveAttribute("aria-invalid", "true");
    expect(homeButtons()).toHaveLength(4);
    expect(selectedAddress()).toBe("456 Oak Ave");
    expect(screen.getByText(/^4 homes plotted by price against your \$500,000 budget/)).toBeInTheDocument();
    expect(screen.getByRole("group", { name: "Homes by fit" }).closest(".fit-plot")).not.toHaveClass("fit-plot--busy");
  });

  it("keeps the plotted homes on screen when a later request fails, and says so", async () => {
    const user = userEvent.setup();
    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(ok(FIELD_500K)).mockRejectedValueOnce(new TypeError("Failed to fetch")));

    renderApp(FIELD_PATH, "field");
    await waitFor(() => expect(homeButtons()).toHaveLength(4));

    await user.click(screen.getByRole("button", { name: "Find homes" }));

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(/backend is running/);
    expect(alert).toHaveTextContent(PREVIOUS_NOTE);
    expect(homeButtons()).toHaveLength(4);
    expect(selectedAddress()).toBe("456 Oak Ave");
  });

  it("ignores a stale response that arrives after a newer search", async () => {
    const user = userEvent.setup();
    const first = deferred<Response>();
    const second = deferred<Response>();
    const fetchMock = vi.fn().mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    vi.stubGlobal("fetch", fetchMock);

    renderApp("/?targetBudget=500000", "field");
    await user.type(screen.getByLabelText("City"), "Reston");
    await user.click(screen.getByRole("button", { name: "Find homes" }));
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(lastRequestUrl(fetchMock)).toBe("/api/listings?city=Reston&targetBudget=500000&pageSize=100&page=1");

    second.resolve(ok(page([listing({ address: "Newer result" })], { pageSize: 100 })));
    await waitFor(() => expect(homeButtons()).toHaveLength(1));
    expect(selectedAddress()).toBe("Newer result");

    // act() returns only once React has drained the response chain, so the stale result has had every chance to render.
    await act(async () =>
      first.resolve(ok(page([listing({ id: "S1", address: "Stale result" }), listing({ id: "S2", address: "Stale two" })], { pageSize: 100 }))),
    );
    expect(homeButtons()).toHaveLength(1);
    expect(selectedAddress()).toBe("Newer result");
    expect(screen.queryByRole("button", { name: /^Stale/ })).not.toBeInTheDocument();
  });

  it("Clear city from the Field's empty state searches again in the Field and keeps the List's page size in the URL", async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn().mockImplementation(sampleApi);
    vi.stubGlobal("fetch", fetchMock);

    renderApp("/?city=Nowhere&targetBudget=500000&pageSize=24", "field");

    expect(await screen.findByRole("heading", { level: 2, name: "No homes in Nowhere fit yet." })).toBeInTheDocument();
    expect(lastRequestUrl(fetchMock)).toBe("/api/listings?city=Nowhere&targetBudget=500000&pageSize=100&page=1");
    expect(emptyStateButtons()).toEqual(["Clear city", "Reset all filters"]);

    await user.click(screen.getByRole("button", { name: "Clear city" }));

    await waitFor(() => expect(homeButtons()).toHaveLength(12));
    expect(lastRequestUrl(fetchMock)).toBe("/api/listings?targetBudget=500000&pageSize=100&page=1");
    expect(currentLocation()).toBe("/?targetBudget=500000&pageSize=24");
    expect(screen.getByLabelText("City")).toHaveValue("");
    expect(screen.getByRole("button", { name: "Field" })).toHaveAttribute("aria-pressed", "true");
  });

  it("Reset all filters from an explicit Field's empty state starts over: every filter and the view=field go, and the List opens with the page size kept", async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn().mockImplementation(sampleApi);
    vi.stubGlobal("fetch", fetchMock);

    renderInView("/?city=Nowhere&keyword=pool&targetBudget=500000&pageSize=24&view=field");
    await screen.findByRole("heading", { level: 2, name: "No homes in Nowhere fit yet." });
    expect(emptyStateButtons()).toEqual(["Clear city", "Clear keyword", "Reset all filters"]);

    await user.click(screen.getByRole("button", { name: "Reset all filters" }));

    // Like Clear, it starts over, so the new search opens in its own default view: the List, with no budget.
    expect(currentLocation()).toBe("/?pageSize=24");
    await screen.findByText("Showing 1–12 of 12 results · Page 1 of 1");
    expect(lastRequestUrl(fetchMock)).toBe("/api/listings?pageSize=24&page=1");
    expect(cards()).toHaveLength(12);
    expect(screen.getByRole("button", { name: "List" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.queryByText("Plot homes around your budget")).not.toBeInTheDocument();
    expect(screen.getByLabelText("City")).toHaveValue("");
    expect(screen.getByLabelText("Keyword in description")).toHaveValue("");
    expect(screen.getByLabelText("Target budget (USD)")).toHaveValue("");
    expect(screen.getByLabelText("Per page")).toHaveValue("24");
  });

  it("Clear from an explicit Field without a budget starts over in the List: the URL is / and every home shows once the response lands", async () => {
    const user = userEvent.setup();
    const gate = deferred<void>();
    const fetchMock = vi
      .fn()
      .mockImplementationOnce(sampleApi)
      .mockImplementationOnce((url: string) => gate.promise.then(() => sampleApi(url)));
    vi.stubGlobal("fetch", fetchMock);

    renderInView("/?view=field");
    await findBudgetPrompt();
    expect(lastRequestUrl(fetchMock)).toBe("/api/listings?pageSize=100&page=1");

    await user.click(screen.getByRole("button", { name: "Clear" }));

    expect(currentLocation()).toBe("/");
    expect(lastRequestUrl(fetchMock)).toBe("/api/listings?pageSize=12&page=1");
    // The List is the empty search's default, so (like any default-driven change) it waits for the response.
    expect(screen.getByText("Plot homes around your budget")).toBeInTheDocument();

    await act(async () => gate.resolve());

    expect(await screen.findByText("Showing 1–12 of 12 results · Page 1 of 1")).toBeInTheDocument();
    expect(cards()).toHaveLength(12);
    expect(screen.getByRole("button", { name: "List" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.queryByText("Plot homes around your budget")).not.toBeInTheDocument();
    expect(currentLocation()).toBe("/");
  });

  it.each([
    ["/?city=Nowhere&targetBudget=500000&view=list", "/?targetBudget=500000&view=list", "/api/listings?targetBudget=500000&pageSize=12&page=1"],
    ["/?city=Nowhere&view=field", "/?view=field", "/api/listings?pageSize=100&page=1"],
  ])("Clear city from %s keeps the explicit view", async (path, expected, request) => {
    const user = userEvent.setup();
    const fetchMock = vi.fn().mockImplementation(sampleApi);
    vi.stubGlobal("fetch", fetchMock);

    renderInView(path);
    await screen.findByRole("heading", { level: 2, name: "No homes in Nowhere fit yet." });

    await user.click(screen.getByRole("button", { name: "Clear city" }));

    expect(currentLocation()).toBe(expected);
    await screen.findByRole("heading", { level: 2, name: "12 homes fit · sorted by fit" });
    expect(lastRequestUrl(fetchMock)).toBe(request);
    expect(screen.getByRole("button", { name: path.includes("view=list") ? "List" : "Field" })).toHaveAttribute("aria-pressed", "true");
  });

  it("a × in the Field rewrites the form from the search on screen and searches page 1; switching view then keeps the typed form", async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn().mockImplementation(sampleApi);
    vi.stubGlobal("fetch", fetchMock);

    // view=field is asked for explicitly, so it survives the budget going away (the default Field would return to the List).
    renderInView("/?city=Springfield&targetBudget=500000&pageSize=6&page=2&view=field");
    await waitFor(() => expect(homeButtons()).toHaveLength(4));

    // Typed but not searched: a × re-filters the search on screen, so this is dropped.
    await user.type(screen.getByLabelText("Min bedrooms"), "3");
    await user.click(screen.getByRole("button", { name: "Remove filter: Near $500,000" }));

    await waitFor(() => expect(lastRequestUrl(fetchMock)).toBe("/api/listings?city=Springfield&pageSize=100&page=1"));
    expect(currentLocation()).toBe("/?city=Springfield&pageSize=6&view=field");
    expect(await findBudgetPrompt()).toBeInTheDocument();
    expect(screen.getByLabelText("Target budget (USD)")).toHaveValue("");
    expect(screen.getByLabelText("Min bedrooms")).toHaveValue("");
    expect(screen.getByLabelText("City")).toHaveValue("Springfield");

    // Switching view re-views the same results: the typed form stays as it is.
    await user.type(screen.getByLabelText("Min bedrooms"), "4");
    await user.click(screen.getByRole("button", { name: "List" }));

    await screen.findByRole("list", { name: "Listings" });
    expect(lastRequestUrl(fetchMock)).toBe("/api/listings?city=Springfield&pageSize=6&page=1");
    expect(currentLocation()).toBe("/?city=Springfield&pageSize=6");
    expect(screen.getByLabelText("Min bedrooms")).toHaveValue("4");
  });
});

const SAMPLE_PAGE = page([...SPRINGFIELD_500K.items]);

describe("App list-first default and the Grid / Rows switch", () => {
  it("opens the unfiltered search as the List grid, asking for 12 per page, with Grid pressed and no Field", async () => {
    const fetchMock = vi.fn().mockResolvedValue(ok(SAMPLE_PAGE));
    vi.stubGlobal("fetch", fetchMock);

    const { container } = renderInView("/");

    await screen.findByText("456 Oak Ave");
    expect(lastRequestUrl(fetchMock)).toBe("/api/listings?pageSize=12&page=1");
    expect(screen.getByRole("button", { name: "List" })).toHaveAttribute("aria-pressed", "true");
    expect(within(screen.getByRole("group", { name: "Layout" })).getByRole("button", { name: "Grid" })).toHaveAttribute("aria-pressed", "true");
    expect(container.querySelector(".card-grid")).not.toBeNull();
    expect(container.querySelector(".index-list")).toBeNull();
    expect(screen.queryByRole("group", { name: "Homes by fit" })).not.toBeInTheDocument();
    expect(screen.getByLabelText("Per page")).toHaveValue("12");
    expect(within(screen.getByLabelText("Per page")).getAllByRole("option").map((option) => option.textContent)).toEqual(["6", "12", "24", "48"]);
    expect(currentLocation()).toBe("/");
  });

  it("numbers each card, links the whole card through the address, and keeps a button out of every link", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(ok(SPRINGFIELD_500K)));

    renderInView("/?city=Springfield&targetBudget=500000&view=list");
    await screen.findByText("456 Oak Ave");

    expect(cards().map((card) => card.querySelector(".listing-card__rank")?.textContent)).toEqual(["01", "02", "03", "04"]);
    for (const card of cards()) {
      expect(card.querySelector(".listing-card__link")).toBe(within(card).getByRole("link"));
      expect(card.querySelector("a button, a a")).toBeNull();
      expect(card.querySelectorAll("img")).toHaveLength(1);
      expect(within(card).getAllByRole("button")).toHaveLength(2);
    }
  });

  it("a budget typed into the sentence and submitted with Enter moves to the Field without writing a view", async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn().mockImplementation((url: string) => Promise.resolve(ok(url.includes("targetBudget") ? FIELD_500K : SAMPLE_PAGE)));
    vi.stubGlobal("fetch", fetchMock);

    const { container } = renderInView("/");
    await screen.findByText("456 Oak Ave");

    await user.type(screen.getByLabelText("Target budget (USD)"), "500000{Enter}");

    await waitFor(() => expect(container.querySelectorAll(".fit-zone")).toHaveLength(3));
    expect(homeButtons()).toHaveLength(4);
    expect(container.querySelectorAll(".fit-target")).toHaveLength(2);
    expect(currentLocation()).toBe("/?targetBudget=500000");
    expect(lastRequestUrl(fetchMock)).toBe("/api/listings?targetBudget=500000&pageSize=100&page=1");
    expect(screen.getByRole("button", { name: "Field" })).toHaveAttribute("aria-pressed", "true");
  });

  it("keeps an explicit view=list when a budget is in the URL, and clearing the budget from the default Field returns to the List", async () => {
    const user = userEvent.setup();
    vi.stubGlobal("fetch", vi.fn().mockImplementation((url: string) => Promise.resolve(ok(url.includes("pageSize=100") ? FIELD_500K : SAMPLE_PAGE))));

    const first = renderInView("/?targetBudget=500000&view=list");
    await screen.findByText("456 Oak Ave");
    expect(screen.getByRole("button", { name: "List" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.queryByRole("group", { name: "Homes by fit" })).not.toBeInTheDocument();
    first.unmount();

    renderInView("/?targetBudget=500000");
    await waitFor(() => expect(homeButtons()).toHaveLength(4));
    await user.click(screen.getByRole("button", { name: "Remove filter: Near $500,000" }));

    await waitFor(() => expect(screen.getByRole("button", { name: "List" })).toHaveAttribute("aria-pressed", "true"));
    expect(await screen.findByRole("list", { name: "Listings" })).toBeInTheDocument();
    expect(currentLocation()).toBe("/");
    expect(screen.getByLabelText("Target budget (USD)")).toHaveValue("");
  });

  it("switches Grid to Rows without a new request, keeping the typed form, and back again", async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn().mockResolvedValue(ok(SPRINGFIELD_500K));
    vi.stubGlobal("fetch", fetchMock);

    const { container } = renderInView("/?city=Springfield&targetBudget=500000&view=list");
    await screen.findByText("456 Oak Ave");
    await user.type(screen.getByLabelText("Min bedrooms"), "3");
    const requests = fetchMock.mock.calls.length;

    await user.click(screen.getByRole("button", { name: "Rows" }));

    expect(fetchMock).toHaveBeenCalledTimes(requests);
    expect(currentLocation()).toBe("/?city=Springfield&targetBudget=500000&view=list&layout=rows");
    expect(screen.getByRole("button", { name: "Rows" })).toHaveAttribute("aria-pressed", "true");
    expect(container.querySelector(".card-grid")).toBeNull();
    expect(container.querySelectorAll(".listing-row")).toHaveLength(4);
    expect(screen.getByLabelText("Min bedrooms")).toHaveValue("3");
    expect(screen.getByLabelText("City")).toHaveValue("Springfield");

    await user.click(screen.getByRole("button", { name: "Grid" }));

    expect(fetchMock).toHaveBeenCalledTimes(requests);
    expect(currentLocation()).toBe("/?city=Springfield&targetBudget=500000&view=list");
    expect(container.querySelectorAll(".listing-card")).toHaveLength(4);
    expect(screen.getByLabelText("Min bedrooms")).toHaveValue("3");
  });

  it("browser Back / Forward across Grid / Rows switches lays the homes out as the URL says without searching again or touching the typed form", async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn().mockResolvedValue(ok(SPRINGFIELD_500K));
    vi.stubGlobal("fetch", fetchMock);

    const { container } = renderWithForward("/?city=Springfield&targetBudget=500000&view=list");
    await screen.findByText("456 Oak Ave");
    await user.type(screen.getByLabelText("Min bedrooms"), "3");
    const requests = fetchMock.mock.calls.length;
    await user.click(screen.getByRole("button", { name: "Rows" }));
    await user.click(screen.getByRole("button", { name: "Grid" }));

    await user.click(screen.getByRole("button", { name: "Browser back" }));
    expect(currentLocation()).toBe("/?city=Springfield&targetBudget=500000&view=list&layout=rows");
    expect(screen.getByRole("button", { name: "Rows" })).toHaveAttribute("aria-pressed", "true");
    expect(container.querySelectorAll(".listing-row")).toHaveLength(4);

    await user.click(screen.getByRole("button", { name: "Browser back" }));
    expect(currentLocation()).toBe("/?city=Springfield&targetBudget=500000&view=list");
    expect(screen.getByRole("button", { name: "Grid" })).toHaveAttribute("aria-pressed", "true");
    expect(container.querySelectorAll(".listing-card")).toHaveLength(4);

    await user.click(screen.getByRole("button", { name: "Browser forward" }));
    expect(currentLocation()).toBe("/?city=Springfield&targetBudget=500000&view=list&layout=rows");
    expect(container.querySelectorAll(".listing-row")).toHaveLength(4);

    // Let any effect that would search run before counting.
    await act(async () => {});
    expect(fetchMock).toHaveBeenCalledTimes(requests);
    expect(screen.queryByText("Loading listings…")).not.toBeInTheDocument();
    expect(screen.getByLabelText("Min bedrooms")).toHaveValue("3");
    expect(screen.getByLabelText("City")).toHaveValue("Springfield");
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
        <MemoryRouter initialEntries={["/?city=Springfield&targetBudget=500000&view=list"]}>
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
    expect(currentLocation()).toBe("/?city=Springfield&targetBudget=500000&view=list");
    expect(fetchMock).toHaveBeenCalledTimes(requests);
    expect(cards()).toHaveLength(4);
  });

  it("browser Back across a filter change still searches and resyncs the form, past a layout switch, and Search on the same URL searches again", async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn().mockImplementation(sampleApi);
    vi.stubGlobal("fetch", fetchMock);

    renderWithForward("/?city=Springfield");
    await screen.findByText("456 Oak Ave");
    await user.clear(screen.getByLabelText("City"));
    await user.type(screen.getByLabelText("City"), "Reston");
    await user.click(screen.getByRole("button", { name: "Find homes" }));
    await screen.findByText("7 Reston Pkwy");
    await user.click(screen.getByRole("button", { name: "Rows" }));
    const requests = fetchMock.mock.calls.length;

    // Back across the layout switch alone: the same search, so no request.
    await user.click(screen.getByRole("button", { name: "Browser back" }));
    expect(currentLocation()).toBe("/?city=Reston");
    await act(async () => {});
    expect(fetchMock).toHaveBeenCalledTimes(requests);

    // Back across the filter change: another search, and the form follows it.
    await user.click(screen.getByRole("button", { name: "Browser back" }));
    expect(currentLocation()).toBe("/?city=Springfield");
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(requests + 1));
    expect(lastRequestUrl(fetchMock)).toBe("/api/listings?city=Springfield&pageSize=12&page=1");
    expect(await screen.findByText("456 Oak Ave")).toBeInTheDocument();
    expect(screen.getByLabelText("City")).toHaveValue("Springfield");

    // Forward onto the Reston search runs it again too.
    await user.click(screen.getByRole("button", { name: "Browser forward" }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(requests + 2));
    expect(lastRequestUrl(fetchMock)).toBe("/api/listings?city=Reston&pageSize=12&page=1");
    expect(screen.getByLabelText("City")).toHaveValue("Reston");
    await screen.findByText("7 Reston Pkwy");

    // Search on the URL already shown is not a history step: it searches again.
    await user.click(screen.getByRole("button", { name: "Find homes" }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(requests + 3));
    expect(currentLocation()).toBe("/?city=Reston");
    expect(lastRequestUrl(fetchMock)).toBe("/api/listings?city=Reston&pageSize=12&page=1");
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

    const { container } = renderInView("/?city=Springfield&targetBudget=500000&view=list&layout=rows");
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

  it("the Field's budget prompt is a re-filter: it rewrites the typed form from the search on screen and the URL gains the budget", async () => {
    const user = userEvent.setup();
    vi.stubGlobal("fetch", vi.fn().mockImplementation((url: string) => Promise.resolve(ok(url.includes("targetBudget") ? FIELD_500K : withoutBudget(FIELD_500K)))));

    renderInView("/?view=field&keyword=pool");
    await findBudgetPrompt();
    await user.type(screen.getByLabelText("Min bedrooms"), "3");
    await user.type(screen.getByRole("textbox", { name: "Budget to plot around" }), "500000");
    await user.click(screen.getByRole("button", { name: "Show fit" }));

    await waitFor(() => expect(homeButtons()).toHaveLength(4));
    expect(screen.getByLabelText("Target budget (USD)")).toHaveValue("500000");
    expect(screen.getByLabelText("Min bedrooms")).toHaveValue("");
    expect(screen.getByLabelText("Keyword in description")).toHaveValue("pool");
    expect(currentLocation()).toBe("/?keyword=pool&targetBudget=500000");
  });
});

const SERVER_ERROR = (): Promise<Response> => Promise.resolve({ ok: false, status: 500, json: async () => ({}) } as unknown as Response);

describe("App budget-derived default view", () => {
  it.each(["abc", "0", "-5"])("keeps the List, the cards and the note when %s is searched as the budget from the default List", async (text) => {
    const user = userEvent.setup();
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockImplementationOnce(sampleApi)
        .mockResolvedValueOnce(badRequest([{ field: "targetBudget", message: "targetBudget must be a positive number" }])),
    );

    renderApp("/");
    await screen.findByText("1 Reston Pkwy");

    await user.type(screen.getByLabelText("Target budget (USD)"), text);
    await user.click(screen.getByRole("button", { name: "Find homes" }));

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("targetBudget must be a positive number");
    expect(alert).toHaveTextContent(PREVIOUS_NOTE);
    expect(cards()).toHaveLength(12);
    expect(screen.getByRole("button", { name: "List" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByLabelText("Target budget (USD)")).toHaveAttribute("aria-invalid", "true");
    expect(new URLSearchParams(currentLocation().split("?")[1]).get("view")).toBeNull();
    expect(screen.queryByText("Set a budget to compare homes.")).not.toBeInTheDocument();
  });

  it("keeps the Field and its plotted homes, with the note, when an invalid budget is searched from the default Field", async () => {
    const user = userEvent.setup();
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValueOnce(ok(FIELD_500K))
        .mockResolvedValueOnce(badRequest([{ field: "targetBudget", message: "targetBudget must be a number" }])),
    );

    renderApp(FIELD_PATH, "field");
    await waitFor(() => expect(homeButtons()).toHaveLength(4));

    await user.clear(screen.getByLabelText("Target budget (USD)"));
    await user.type(screen.getByLabelText("Target budget (USD)"), "abc");
    await user.click(screen.getByRole("button", { name: "Find homes" }));

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(PREVIOUS_NOTE);
    expect(homeButtons()).toHaveLength(4);
    expect(screen.getByRole("button", { name: "Field" })).toHaveAttribute("aria-pressed", "true");
    expect(currentLocation()).toBe("/?city=Springfield&targetBudget=abc");
    expect(screen.getByLabelText("Target budget (USD)")).toHaveAttribute("aria-invalid", "true");
  });

  it("holds the List, dimmed, while a valid budget's request is in flight, then switches to the Field with the crosshair pulsing", async () => {
    const user = userEvent.setup();
    const gate = deferred<void>();
    vi.stubGlobal("fetch", vi.fn().mockImplementationOnce(sampleApi).mockImplementationOnce(() => gate.promise.then(() => ok(FIELD_500K))));

    const { container } = renderApp("/");
    await screen.findByText("1 Reston Pkwy");

    await user.type(screen.getByLabelText("Target budget (USD)"), "500000");
    await user.click(screen.getByRole("button", { name: "Find homes" }));

    await waitFor(() => expect(screen.getByRole("list", { name: "Listings" })).toHaveClass("card-grid--busy"));
    expect(cards()).toHaveLength(12);
    expect(container.querySelector(".fit-plot")).toBeNull();
    expect(screen.queryByText("Set a budget to compare homes.")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "List" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText(/^Showing 1–12 of 12 results · Page 1 of 1/)).toBeInTheDocument();

    await act(async () => gate.resolve());

    await waitFor(() => expect(homeButtons()).toHaveLength(4));
    expect(screen.getByRole("button", { name: "Field" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.queryByRole("list", { name: "Listings" })).not.toBeInTheDocument();
    expect(container.querySelectorAll(".fit-target-pulse")).toHaveLength(1);
    expect(currentLocation()).toBe("/?targetBudget=500000");
  });

  it.each([
    ["answers 500", SERVER_ERROR, /./],
    ["fails at network level", () => Promise.reject(new TypeError("Failed to fetch")), /backend is running/],
  ] as Array<[string, () => Promise<Response>, RegExp]>)(
    "keeps the List with the note, and a header that claims only what is shown, when the valid budget's request %s",
    async (_case, failure, message) => {
      const user = userEvent.setup();
      vi.stubGlobal("fetch", vi.fn().mockImplementationOnce(sampleApi).mockImplementationOnce(failure).mockImplementation(sampleApi));

      const { container } = renderApp("/");
      await screen.findByText("1 Reston Pkwy");

      await user.type(screen.getByLabelText("Target budget (USD)"), "450000");
      await user.click(screen.getByRole("button", { name: "Find homes" }));

      const alert = await screen.findByRole("alert");
      expect(alert).toHaveTextContent(message);
      expect(alert).toHaveTextContent(PREVIOUS_NOTE);
      expect(cards()).toHaveLength(12);
      expect(container.querySelector(".fit-plot")).toBeNull();
      expect(screen.getByRole("list", { name: "Listings" })).not.toHaveClass("card-grid--busy");
      expect(screen.getByRole("button", { name: "List" })).toHaveAttribute("aria-pressed", "true");
      expect(screen.queryByText(/from your previous search, /)).not.toBeInTheDocument();
      expect(screen.queryByText(/Showing the \d+ homes from your previous search/)).not.toBeInTheDocument();
      expect(screen.queryByText("Set a budget to compare homes.")).not.toBeInTheDocument();
    },
  );

  it("the budget panel's placeholder is a plain number the API accepts, and typing it searches that budget", async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn().mockImplementation((url: string) => Promise.resolve(ok(url.includes("targetBudget") ? FIELD_500K : withoutBudget(FIELD_500K))));
    vi.stubGlobal("fetch", fetchMock);

    renderApp("/", "field");
    await findBudgetPrompt();
    const input = screen.getByRole("textbox", { name: "Budget to plot around" });
    const example = input.getAttribute("placeholder")!;
    expect(example).toBe("500000");

    await user.type(input, `${example}{Enter}`);

    await waitFor(() => expect(homeButtons()).toHaveLength(4));
    expect(lastRequestUrl(fetchMock)).toBe("/api/listings?targetBudget=500000&pageSize=100&page=1");
  });
});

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

describe("App rendered view: implicit changes wait for a successful response", () => {
  it("submitting a budget from the Field's own panel keeps the Field on screen in flight and homes it on success, never showing the List", async () => {
    const user = userEvent.setup();
    const gate = deferred<void>();
    vi.stubGlobal("fetch", vi.fn().mockImplementationOnce(sampleApi).mockImplementationOnce(() => gate.promise.then(() => ok(FIELD_500K))));

    const { container } = renderInView("/?view=field");
    await findBudgetPrompt();
    const list = watchForList();
    await user.type(screen.getByRole("textbox", { name: "Budget to plot around" }), "500000{Enter}");

    await waitFor(() => expect(currentLocation()).toBe("/?targetBudget=500000"));
    list.check();
    expect(screen.queryByRole("list", { name: "Listings" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Field" })).toHaveAttribute("aria-pressed", "true");
    expect(container.querySelector(".fit-budget")).not.toBeNull();
    expect(container.querySelector(".fit-plot--busy")).not.toBeNull();

    await act(async () => gate.resolve());
    await waitFor(() => expect(homeButtons()).toHaveLength(4));
    expect(screen.queryByRole("list", { name: "Listings" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Field" })).toHaveAttribute("aria-pressed", "true");
    expect(container.querySelectorAll(".fit-target-pulse")).toHaveLength(1);
    expect(list.ever()).toBe(false);
  });

  it.each(VIEW_FAILURES)("keeps the Field panel with the alert, and no List or note, when a budget submitted from the panel %s", async (_case, failure, message) => {
    const user = userEvent.setup();
    vi.stubGlobal("fetch", vi.fn().mockImplementationOnce(sampleApi).mockImplementationOnce(failure));

    const { container } = renderInView("/?view=field");
    await findBudgetPrompt();
    const list = watchForList();
    await user.type(screen.getByRole("textbox", { name: "Budget to plot around" }), "500000{Enter}");

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(message);
    expect(alert).not.toHaveTextContent(PREVIOUS_NOTE);
    expect(screen.getByRole("button", { name: "Field" })).toHaveAttribute("aria-pressed", "true");
    expect(container.querySelector(".fit-budget")).not.toBeNull();
    expect(screen.queryByRole("list", { name: "Listings" })).not.toBeInTheDocument();
    expect(list.ever()).toBe(false);
  });

  it("after an invalid budget on the default Field, clearing the budget keeps the Field while the search loads and lands on the List with all homes at '/'", async () => {
    const user = userEvent.setup();
    const gate = deferred<void>();
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValueOnce(ok(FIELD_500K))
        .mockResolvedValueOnce(badRequest([{ field: "targetBudget", message: "targetBudget must be a number" }]))
        .mockImplementationOnce((url: string) => gate.promise.then(() => sampleApi(url))),
    );

    renderInView("/?targetBudget=500000");
    await waitFor(() => expect(homeButtons()).toHaveLength(4));
    await user.clear(screen.getByLabelText("Target budget (USD)"));
    await user.type(screen.getByLabelText("Target budget (USD)"), "abc");
    await user.click(screen.getByRole("button", { name: "Find homes" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(PREVIOUS_NOTE);
    expect(currentLocation()).toBe("/?targetBudget=abc");

    await user.clear(screen.getByLabelText("Target budget (USD)"));
    await user.click(screen.getByRole("button", { name: "Find homes" }));
    await waitFor(() => expect(currentLocation()).toBe("/"));
    expect(homeButtons()).toHaveLength(4);
    expect(screen.queryByRole("list", { name: "Listings" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Field" })).toHaveAttribute("aria-pressed", "true");

    await act(async () => gate.resolve());
    await waitFor(() => expect(cards()).toHaveLength(12));
    expect(screen.getByRole("button", { name: "List" })).toHaveAttribute("aria-pressed", "true");
    expect(currentLocation()).toBe("/");
  });

  it.each(VIEW_FAILURES)("keeps the plotted Field with the note, and writes no view to the URL, when clearing the budget on the default Field %s", async (_case, failure, message) => {
    const user = userEvent.setup();
    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(ok(FIELD_500K)).mockImplementationOnce(failure));

    renderInView("/?targetBudget=500000");
    await waitFor(() => expect(homeButtons()).toHaveLength(4));
    await user.click(screen.getByRole("button", { name: /Remove filter/ }));

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(message);
    expect(alert).toHaveTextContent(PREVIOUS_NOTE);
    expect(homeButtons()).toHaveLength(4);
    expect(screen.getByRole("button", { name: "Field" })).toHaveAttribute("aria-pressed", "true");
    expect(currentLocation()).toBe("/");
  });

  it("an explicit toggle takes effect at once, before its request answers", async () => {
    const user = userEvent.setup();
    const gate = deferred<void>();
    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(ok(FIELD_500K)).mockImplementationOnce((url: string) => gate.promise.then(() => sampleApi(url))));

    renderInView("/?targetBudget=500000");
    await waitFor(() => expect(homeButtons()).toHaveLength(4));
    await user.click(screen.getByRole("button", { name: "List" }));

    expect(screen.getByRole("button", { name: "List" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.queryByRole("group", { name: "Homes by fit" })).not.toBeInTheDocument();
    await act(async () => gate.resolve());
    await waitFor(() => expect(cards().length).toBeGreaterThan(0));
  });
});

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
    other.setAttribute("aria-label", "Homes by fit");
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

const BUDGET_MESSAGE = [{ field: "targetBudget", message: "targetBudget must be a number" }];

describe("App rendered view through a listing's page and browser history", () => {
  it("browser Back from a listing returns to the Field held after an invalid budget, with the note, and never shows the List", async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn().mockImplementation((url: string) =>
      Promise.resolve(url.startsWith("/api/listings/MLS_") ? ok(A2_DETAIL) : url.includes("targetBudget=abc") ? badRequest(BUDGET_MESSAGE) : ok(FIELD_500K)),
    );
    vi.stubGlobal("fetch", fetchMock);

    renderInView(FIELD_PATH);
    await waitFor(() => expect(homeButtons()).toHaveLength(4));
    await user.clear(screen.getByLabelText("Target budget (USD)"));
    await user.type(screen.getByLabelText("Target budget (USD)"), "abc");
    await user.click(screen.getByRole("button", { name: "Find homes" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(PREVIOUS_NOTE);
    expect(currentLocation()).toBe("/?city=Springfield&targetBudget=abc");

    act(() => homeButtons()[0].focus());
    await user.keyboard("{Enter}");
    expect(await screen.findByRole("heading", { level: 1, name: "456 Oak Ave" })).toBeInTheDocument();
    expect(currentLocation()).toBe("/listing/MLS_A/A2?city=Springfield&targetBudget=500000");

    const list = watchForList();
    const requests = fetchMock.mock.calls.length;
    await user.click(screen.getByRole("button", { name: "Browser back" }));
    await waitFor(() => expect(fetchMock.mock.calls.length).toBe(requests + 1));
    await settled();

    expect(currentLocation()).toBe("/?city=Springfield&targetBudget=abc");
    expect(lastRequestUrl(fetchMock)).toBe("/api/listings?city=Springfield&targetBudget=abc&pageSize=12&page=1");
    expect(screen.getByRole("alert")).toHaveTextContent(PREVIOUS_NOTE);
    expect(screen.getByRole("button", { name: "Field" })).toHaveAttribute("aria-pressed", "true");
    expect(homeButtons()).toHaveLength(4);
    expect(list.ever()).toBe(false);
  });

  it("browser Back from a listing returns to the List held after a budgeted search failed, never the budget panel; a retry then opens the Field with one pulse", async () => {
    const user = userEvent.setup();
    const gate = deferred<void>();
    let budgeted = 0;
    const fetchMock = vi.fn().mockImplementation((url: string) => {
      if (url.startsWith("/api/listings/MLS_")) return Promise.resolve(ok(A2_DETAIL));
      if (!url.includes("targetBudget=")) return sampleApi(url);
      budgeted += 1;
      if (budgeted === 1) return SERVER_ERROR();
      if (budgeted === 2) return gate.promise.then(SERVER_ERROR);
      return Promise.resolve(ok(FIELD_500K));
    });
    vi.stubGlobal("fetch", fetchMock);

    const { container } = renderInView("/");
    await screen.findByText("1 Reston Pkwy");
    await user.type(screen.getByLabelText("Target budget (USD)"), "450000");
    await user.click(screen.getByRole("button", { name: "Find homes" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(PREVIOUS_NOTE);
    expect(cards()).toHaveLength(12);

    await user.click(within(cards()[0]).getByRole("link"));
    expect(await screen.findByRole("heading", { level: 1, name: "456 Oak Ave" })).toBeInTheDocument();
    expect(currentLocation()).toBe("/listing/MLS_A/A2");

    const field = watchFor(".fit-plot");
    await user.click(screen.getByRole("button", { name: "Browser back" }));
    await waitFor(() => expect(currentLocation()).toBe("/?targetBudget=450000"));
    await waitFor(() => expect(screen.getByRole("list", { name: "Listings" })).toHaveClass("card-grid--busy"));
    expect(cards()).toHaveLength(12);
    expect(screen.getByRole("button", { name: "List" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.queryByText("Plot homes around your budget")).not.toBeInTheDocument();

    await act(async () => gate.resolve());
    await settled();
    expect(screen.getByRole("alert")).toHaveTextContent(PREVIOUS_NOTE);
    expect(cards()).toHaveLength(12);
    expect(screen.getByRole("button", { name: "List" })).toHaveAttribute("aria-pressed", "true");
    expect(field.ever()).toBe(false);

    await user.click(screen.getByRole("button", { name: "Find homes" }));
    await waitFor(() => expect(homeButtons()).toHaveLength(4));
    expect(screen.getByRole("button", { name: "Field" })).toHaveAttribute("aria-pressed", "true");
    expect(container.querySelectorAll(".fit-target-pulse")).toHaveLength(1);
  });

  it("a Field that opened with the pulse does not pulse again when browser Back returns to it from a listing", async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn().mockImplementation((url: string) =>
      url.startsWith("/api/listings/MLS_") ? Promise.resolve(ok(A2_DETAIL)) : url.includes("targetBudget=") ? Promise.resolve(ok(FIELD_500K)) : sampleApi(url),
    );
    vi.stubGlobal("fetch", fetchMock);

    const { container } = renderInView("/");
    await screen.findByText("1 Reston Pkwy");
    await user.type(screen.getByLabelText("Target budget (USD)"), "500000");
    await user.click(screen.getByRole("button", { name: "Find homes" }));
    await waitFor(() => expect(homeButtons()).toHaveLength(4));
    expect(container.querySelectorAll(".fit-target-pulse")).toHaveLength(1);

    act(() => homeButtons()[0].focus());
    await user.keyboard("{Enter}");
    expect(await screen.findByRole("heading", { level: 1, name: "456 Oak Ave" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Browser back" }));
    await waitFor(() => expect(homeButtons()).toHaveLength(4));
    await settled();

    expect(currentLocation()).toBe("/?targetBudget=500000");
    expect(container.querySelectorAll(".fit-target-pulse")).toHaveLength(0);
  });

  it.each([
    ["succeeds", (url: string) => sampleApi(url), null],
    ...VIEW_FAILURES,
  ] as Array<[string, (url: string) => Promise<Response>, RegExp | null]>)(
    "browser Back from /?view=field to / shows the List at once, before its request answers, and keeps it when that request %s",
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

      const { container } = renderInView("/");
      await screen.findByText("1 Reston Pkwy");
      await user.click(screen.getByRole("button", { name: "Field" }));
      await settled();
      expect(currentLocation()).toBe("/?view=field");
      expect(screen.getByText("Plot homes around your budget")).toBeInTheDocument();

      const field = watchFor(".fit-plot");
      await user.click(screen.getByRole("button", { name: "Browser back" }));
      await waitFor(() => expect(currentLocation()).toBe("/"));
      expect(screen.getByRole("button", { name: "List" })).toHaveAttribute("aria-pressed", "true");
      expect(cards()).toHaveLength(12);
      expect(container.querySelector(".fit-plot")).toBeNull();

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
      expect(field.ever()).toBe(false);
    },
  );

  it("does not pulse when a valid budget opens the Field over a List whose results already had a budget", async () => {
    const user = userEvent.setup();
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValueOnce(ok(page(SPRINGFIELD_500K.items)))
        .mockResolvedValueOnce(badRequest(BUDGET_MESSAGE))
        .mockResolvedValueOnce(ok(FIELD_500K)),
    );

    const { container } = renderInView("/?targetBudget=500000&view=list");
    await waitFor(() => expect(cards()).toHaveLength(4));
    await user.clear(screen.getByLabelText("Target budget (USD)"));
    await user.type(screen.getByLabelText("Target budget (USD)"), "abc");
    await user.click(screen.getByRole("button", { name: "Find homes" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(PREVIOUS_NOTE);
    expect(currentLocation()).toBe("/?targetBudget=abc");

    await user.clear(screen.getByLabelText("Target budget (USD)"));
    await user.type(screen.getByLabelText("Target budget (USD)"), "400000");
    await user.click(screen.getByRole("button", { name: "Find homes" }));
    await waitFor(() => expect(homeButtons()).toHaveLength(4));
    expect(currentLocation()).toBe("/?targetBudget=400000");
    expect(screen.getByRole("button", { name: "Field" })).toHaveAttribute("aria-pressed", "true");
    expect(container.querySelectorAll(".fit-target-pulse")).toHaveLength(0);
  });

  it("browser Back from an explicit List to the default Field shows the Field at once and does not pulse; Forward returns to the List at once", async () => {
    const user = userEvent.setup();
    const back = deferred<void>();
    const forward = deferred<void>();
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValueOnce(ok(FIELD_500K))
        .mockResolvedValueOnce(ok(page(SPRINGFIELD_500K.items)))
        .mockImplementationOnce(() => back.promise.then(() => ok(FIELD_500K)))
        .mockImplementationOnce(() => forward.promise.then(() => ok(page(SPRINGFIELD_500K.items)))),
    );

    const { container } = renderWithForward("/?targetBudget=500000");
    await waitFor(() => expect(homeButtons()).toHaveLength(4));
    await user.click(screen.getByRole("button", { name: "List" }));
    await settled();
    expect(currentLocation()).toBe("/?targetBudget=500000&view=list");
    expect(cards()).toHaveLength(4);

    const list = watchForList();
    await user.click(screen.getByRole("button", { name: "Browser back" }));
    await waitFor(() => expect(currentLocation()).toBe("/?targetBudget=500000"));
    expect(screen.getByRole("button", { name: "Field" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.queryByRole("list", { name: "Listings" })).not.toBeInTheDocument();
    expect(container.querySelector(".fit-plot")).not.toBeNull();
    expect(list.ever()).toBe(false);

    await act(async () => back.resolve());
    await waitFor(() => expect(homeButtons()).toHaveLength(4));
    expect(container.querySelectorAll(".fit-target-pulse")).toHaveLength(0);

    await user.click(screen.getByRole("button", { name: "Browser forward" }));
    await waitFor(() => expect(currentLocation()).toBe("/?targetBudget=500000&view=list"));
    expect(screen.getByRole("button", { name: "List" })).toHaveAttribute("aria-pressed", "true");
    expect(cards()).toHaveLength(4);
    await act(async () => forward.resolve());
    await settled();
    expect(cards()).toHaveLength(4);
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

  it("the Field asks without a sort, ranks by fit and has no Sort control; List then shows price order", async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn().mockImplementation(pricedApi);
    vi.stubGlobal("fetch", fetchMock);

    renderApp("/?targetBudget=500000&sort=price_asc", "field");
    await waitFor(() => expect(homeButtons()).toHaveLength(12));
    expect(lastRequestUrl(fetchMock)).toBe("/api/listings?targetBudget=500000&pageSize=100&page=1");
    expect(screen.queryByLabelText("Sort")).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 2, name: "12 homes fit · sorted by fit" })).toBeInTheDocument();
    expect(selectedAddress()).toBe(FIT_ORDER[0]);

    await user.click(screen.getByRole("button", { name: "List" }));

    await screen.findByRole("heading", { level: 2, name: "12 homes fit · sorted by price, low to high" });
    expect(lastRequestUrl(fetchMock)).toBe("/api/listings?targetBudget=500000&pageSize=12&page=1&sort=price_asc");
    expect(currentLocation()).toBe("/?targetBudget=500000&sort=price_asc&view=list");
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

    renderApp("/?targetBudget=500000&pageSize=6&page=2&sort=price_asc", "field");
    await waitFor(() => expect(homeButtons()).toHaveLength(12));

    await user.click(screen.getByRole("button", { name: "List" }));
    expect(addresses()).toEqual(BY_PRICE.slice(6, 12));

    await act(async () => gate.resolve());

    expect(await screen.findByRole("alert")).toHaveTextContent(PREVIOUS_NOTE);
    expect(addresses()).toEqual(BY_PRICE.slice(6, 12));
    expect(rowText(".listing-card__rank")).toEqual(["07", "08", "09", "10", "11", "12"]);
    expect(screen.getByRole("heading", { level: 2, name: "12 homes fit · sorted by price, low to high" })).toBeInTheDocument();
    expect(currentLocation()).toBe("/?targetBudget=500000&pageSize=6&page=2&sort=price_asc&view=list");
  });

  it("a failed toggle to the Field plots a price-sorted List page in fit order and does not claim fit ranks", async () => {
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

    renderApp("/?targetBudget=500000&pageSize=6&sort=price_asc&view=list");
    await screen.findByText("Showing 1–6 of 12 results · Page 1 of 2");
    await user.click(screen.getByRole("button", { name: "Field" }));
    await act(async () => gate.resolve());

    await screen.findByRole("alert");
    const fitOrdered = sortedPage.map((home) => home.address).sort((a, b) => FIT_ORDER.indexOf(a!) - FIT_ORDER.indexOf(b!)).map((address) => address!.split(",")[0]);
    expect(homeButtons().map((button) => button.getAttribute("aria-label")?.split(",")[0])).toEqual(fitOrdered);
    expect(selectedAddress()).toBe(fitOrdered[0]);
    expect(screen.getByText("Showing the 6 homes from your previous search")).toBeInTheDocument();
    expect(screen.queryByText(/ranked 1–6/)).not.toBeInTheDocument();
  });

  it("a sort other than fit cannot be cut from a Field response that holds only the top hundred", async () => {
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

    renderApp("/?targetBudget=500000&sort=price_asc", "field");
    await waitFor(() => expect(homeButtons()).toHaveLength(100));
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
      url.includes("city=Nowhere") ? Promise.resolve(ok(page([], { total: 0, totalPages: 0, pageSize: 12, sort: "price_asc" }))) : pricedApi(url),
    );
    vi.stubGlobal("fetch", fetchMock);

    renderApp("/?city=Nowhere&sort=price_asc");

    // An empty-state action is a re-filter: it drops the city and keeps the order.
    await user.click(await screen.findByRole("button", { name: "Clear city" }));
    await screen.findByText("Showing 1–12 of 12 results · Page 1 of 1");
    expect(lastRequestUrl(fetchMock)).toBe("/api/listings?pageSize=12&page=1&sort=price_asc");
    expect(currentLocation()).toBe("/?sort=price_asc");

    // Search keeps it.
    await user.type(screen.getByLabelText("City"), "Springfield");
    await user.click(screen.getByRole("button", { name: "Find homes" }));
    await waitFor(() => expect(currentLocation()).toBe("/?city=Springfield&sort=price_asc"));
    expect(lastRequestUrl(fetchMock)).toBe("/api/listings?city=Springfield&pageSize=12&page=1&sort=price_asc");

    // A sentence × keeps it.
    await user.click(await screen.findByRole("button", { name: "Remove filter: Springfield" }));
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
