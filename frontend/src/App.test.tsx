import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { App } from "./App";
import type { ListingResult, SearchResponse } from "./api/types";

function listing(overrides: Partial<ListingResult>): ListingResult {
  return {
    key: "MLS_A:A1",
    id: "A1",
    source: "MLS_A",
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

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("App", () => {
  it("loads and displays listings with address, price, bedrooms and score", async () => {
    const fetchMock = vi.fn().mockResolvedValue(ok(page([listing({}), listing({ key: "MLS_B:B7", id: "B7", source: "MLS_B", address: "456 Oak Ave", price: 525000, bedrooms: 3, relevanceScore: 0.5 })])));
    vi.stubGlobal("fetch", fetchMock);

    render(<App />);

    expect(await screen.findByText("123 Main St")).toBeInTheDocument();
    const rows = within(screen.getByRole("table")).getAllByRole("row").slice(1);
    expect(rows).toHaveLength(2);
    expect(within(rows[0]).getByText("$450,000")).toBeInTheDocument();
    expect(within(rows[0]).getByText("2")).toBeInTheDocument();
    expect(within(rows[0]).getByText("0.768")).toBeInTheDocument();
    expect(screen.getByText(/Showing 1–2 of 2 results/)).toBeInTheDocument();
    expect(lastRequestUrl(fetchMock)).toBe("/api/listings?pageSize=10&page=1");
  });

  it("sends the typed filters, trimmed, and resets to page 1 on a new search", async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn().mockResolvedValue(ok(page([listing({})], { totalPages: 3, total: 25 })));
    vi.stubGlobal("fetch", fetchMock);

    render(<App />);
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

  it("moves between pages with Previous and Next and disables them at the edges", async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn().mockImplementation((url: string) => {
      const pageNumber = Number(new URL(url, "http://localhost").searchParams.get("page"));
      return Promise.resolve(ok(page([listing({ address: `Page ${pageNumber} house` })], { page: pageNumber, total: 2, pageSize: 1, totalPages: 2 })));
    });
    vi.stubGlobal("fetch", fetchMock);

    render(<App />);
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

  it("shows validation errors from the API next to the field and in a summary", async () => {
    const user = userEvent.setup();
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(ok(page([listing({})])))
      .mockResolvedValueOnce(badRequest([{ field: "minPrice", message: "minPrice (900,000) must not be greater than maxPrice (100,000)" }]));
    vi.stubGlobal("fetch", fetchMock);

    render(<App />);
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

    render(<App />);
    await screen.findByText("123 Main St");

    await user.type(screen.getByLabelText("Min price (USD)"), "abc");
    await user.click(screen.getByRole("button", { name: "Search" }));

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("minPrice must be a number");
    expect(alert).toHaveTextContent("The results below are from your previous search.");
    expect(within(screen.getByRole("table")).getByText("123 Main St")).toBeInTheDocument();
  });

  it("keeps the previous results on screen when a later request fails", async () => {
    const user = userEvent.setup();
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(ok(page([listing({ address: "123 Main St" })])))
      .mockRejectedValueOnce(new TypeError("Failed to fetch"));
    vi.stubGlobal("fetch", fetchMock);

    render(<App />);
    await screen.findByText("123 Main St");

    await user.click(screen.getByRole("button", { name: "Search" }));

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(/backend is running/);
    expect(alert).toHaveTextContent("The results below are from your previous search.");
    expect(within(screen.getByRole("table")).getByText("123 Main St")).toBeInTheDocument();
  });

  it("pages the results on screen, not the rejected search, after a validation error", async () => {
    const user = userEvent.setup();
    const twoPages = page([listing({ key: "MLS_A:A1", address: "123 Main St" })], { total: 2, totalPages: 2, pageSize: 1 });
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(ok(twoPages))
      .mockResolvedValueOnce(badRequest([{ field: "minPrice", message: "minPrice must be a number" }]))
      .mockResolvedValueOnce(ok(page([listing({ key: "MLS_A:A2", address: "456 Oak Ave" })], { total: 2, totalPages: 2, pageSize: 1, page: 2 })));
    vi.stubGlobal("fetch", fetchMock);

    render(<App />);
    await screen.findByText("123 Main St");

    await user.type(screen.getByLabelText("Min price (USD)"), "abc");
    await user.click(screen.getByRole("button", { name: "Search" }));
    await screen.findByRole("alert");

    await user.click(screen.getByRole("button", { name: "Next" }));
    await screen.findByText("456 Oak Ave");

    // Page 2 of the search that produced the table: no minPrice=abc.
    const url = lastRequestUrl(fetchMock);
    expect(url).toContain("page=2");
    expect(url).not.toContain("minPrice");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("shows an actionable message when the API cannot be reached", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("Failed to fetch")));

    render(<App />);

    expect(await screen.findByRole("alert")).toHaveTextContent(/backend is running on http:\/\/127\.0\.0\.1:8000/);
  });

  it("shows a no-results state", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(ok(page([]))));

    render(<App />);

    expect(await screen.findByText(/No listings match these filters/)).toBeInTheDocument();
    expect(screen.getByText(/0 results/)).toBeInTheDocument();
  });

  it("shows a loading state while a request is in flight", async () => {
    const pending = deferred<Response>();
    vi.stubGlobal("fetch", vi.fn().mockReturnValue(pending.promise));

    render(<App />);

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

    render(<App />);
    await user.type(screen.getByLabelText("City"), "Reston");
    await user.click(screen.getByRole("button", { name: "Search" }));
    expect(fetchMock).toHaveBeenCalledTimes(2);

    second.resolve(ok(page([listing({ address: "Newer result" })])));
    expect(await screen.findByText("Newer result")).toBeInTheDocument();

    first.resolve(ok(page([listing({ address: "Stale result" })])));
    await new Promise((r) => setTimeout(r, 0));
    expect(screen.getByText("Newer result")).toBeInTheDocument();
    expect(screen.queryByText("Stale result")).not.toBeInTheDocument();
  });

  it("Reset clears the form and shows the unfiltered first page again", async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn().mockResolvedValue(ok(page([listing({})])));
    vi.stubGlobal("fetch", fetchMock);

    render(<App />);
    await screen.findByText("123 Main St");
    await user.type(screen.getByLabelText("City"), "Reston");
    await user.click(screen.getByRole("button", { name: "Search" }));
    await waitFor(() => expect(lastRequestUrl(fetchMock)).toContain("city=Reston"));

    await user.click(screen.getByRole("button", { name: "Reset" }));

    expect(screen.getByLabelText("City")).toHaveValue("");
    await waitFor(() => expect(lastRequestUrl(fetchMock)).toBe("/api/listings?pageSize=10&page=1"));
  });
});
