import { afterEach, describe, expect, it, vi } from "vitest";

import { ApiNotFoundError, ApiRequestError, ApiValidationError, buildQueryString, fetchPlaces, getListing, searchListings } from "./listingsClient";
import type { SearchRequest } from "./types";

const BASE: SearchRequest = {
  minPrice: "",
  maxPrice: "",
  minBedrooms: "",
  location: "",
  keyword: "",
  targetBudget: "",
  pageSize: "10",
  page: 1,
  sort: "fit",
};

function mockResponse(status: number, body: unknown): Response {
  return { ok: status >= 200 && status < 300, status, json: async () => body } as unknown as Response;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("buildQueryString", () => {
  it("omits blank inputs and always includes page", () => {
    expect(buildQueryString(BASE)).toBe("pageSize=10&page=1");
  });

  it("includes sort only when it is not fit", () => {
    expect(buildQueryString({ ...BASE, sort: "price_asc" })).toBe("pageSize=10&page=1&sort=price_asc");
    expect(buildQueryString({ ...BASE, sort: "fit" })).toBe("pageSize=10&page=1");
  });

  it("trims values and encodes every supplied filter", () => {
    const query = buildQueryString({
      ...BASE,
      minPrice: " 100000 ",
      maxPrice: "500000",
      minBedrooms: "2",
      location: " Springfield ",
      keyword: "pet friendly",
      targetBudget: "450000",
      pageSize: "25",
      page: 3,
    });
    expect(query).toBe(
      "minPrice=100000&maxPrice=500000&minBedrooms=2&location=Springfield&keyword=pet+friendly&targetBudget=450000&pageSize=25&page=3",
    );
  });
});

describe("searchListings", () => {
  it("returns the parsed body on success", async () => {
    const body = { items: [], total: 0, page: 1, pageSize: 10, totalPages: 0, referenceDate: "2026-10-23" };
    const fetchMock = vi.fn().mockResolvedValue(mockResponse(200, body));
    vi.stubGlobal("fetch", fetchMock);

    await expect(searchListings({ ...BASE, location: "Reston" })).resolves.toEqual(body);
    expect(fetchMock).toHaveBeenCalledWith("/api/listings?location=Reston&pageSize=10&page=1", expect.anything());
  });

  it("turns a 400 into an ApiValidationError carrying the field details", async () => {
    const details = [{ field: "minPrice", message: "minPrice must be a number" }];
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(mockResponse(400, { error: "validation_error", details })));

    const error = await searchListings(BASE).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiValidationError);
    expect((error as ApiValidationError).details).toEqual(details);
  });

  it("treats a 400 without `details` (e.g. a proxy's HTML page) as a request error, not a crash", async () => {
    const htmlResponse = {
      ok: false,
      status: 400,
      json: async () => {
        throw new SyntaxError("Unexpected token <");
      },
    } as unknown as Response;
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(htmlResponse));

    const error = await searchListings(BASE).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiRequestError);
    expect((error as ApiRequestError).status).toBe(400);
    expect((error as Error).message).toMatch(/HTTP 400/);
  });

  it("treats a 200 with an unreadable body as a request error", async () => {
    const broken = {
      ok: true,
      status: 200,
      json: async () => {
        throw new SyntaxError("Unexpected end of JSON input");
      },
    } as unknown as Response;
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(broken));

    const error = await searchListings(BASE).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiRequestError);
    expect((error as Error).message).toMatch(/unreadable/);
  });

  it("turns a network failure into an actionable ApiRequestError", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("Failed to fetch")));

    const error = await searchListings(BASE).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiRequestError);
    expect((error as Error).message).toMatch(/backend is running/);
  });

  it("turns a 500 into an ApiRequestError with the status", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(mockResponse(500, {})));

    const error = await searchListings(BASE).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiRequestError);
    expect((error as ApiRequestError).status).toBe(500);
  });

  it("re-throws aborts untouched so callers can ignore them", async () => {
    const abort = new DOMException("Aborted", "AbortError");
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(abort));

    await expect(searchListings(BASE)).rejects.toBe(abort);
  });
});

describe("getListing", () => {
  const DETAIL = { key: "MLS_A:A2", id: "A2", source: "MLS_A", referenceDate: "2026-10-23" };

  it("requests the listing scored for the trimmed target budget and returns the body", async () => {
    const fetchMock = vi.fn().mockResolvedValue(mockResponse(200, DETAIL));
    vi.stubGlobal("fetch", fetchMock);

    await expect(getListing("MLS_A", "A2", " 500000 ")).resolves.toEqual(DETAIL);
    expect(fetchMock).toHaveBeenCalledWith("/api/listings/MLS_A/A2?targetBudget=500000", expect.anything());
  });

  it.each([undefined, "", "   "])("leaves targetBudget out when it is %j", async (targetBudget) => {
    const fetchMock = vi.fn().mockResolvedValue(mockResponse(200, DETAIL));
    vi.stubGlobal("fetch", fetchMock);

    await getListing("MLS_A", "A2", targetBudget);
    expect(fetchMock).toHaveBeenCalledWith("/api/listings/MLS_A/A2", expect.anything());
  });

  it("encodes the source and id as path segments", async () => {
    const fetchMock = vi.fn().mockResolvedValue(mockResponse(200, DETAIL));
    vi.stubGlobal("fetch", fetchMock);

    await getListing("MLS A", "a/b?");
    expect(fetchMock).toHaveBeenCalledWith("/api/listings/MLS%20A/a%2Fb%3F", expect.anything());
  });

  it("passes the abort signal through", async () => {
    const fetchMock = vi.fn().mockResolvedValue(mockResponse(200, DETAIL));
    vi.stubGlobal("fetch", fetchMock);
    const controller = new AbortController();

    await getListing("MLS_A", "A2", undefined, controller.signal);
    expect(fetchMock).toHaveBeenCalledWith("/api/listings/MLS_A/A2", { signal: controller.signal });
  });

  it("turns a 404 into an ApiNotFoundError naming the listing", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(mockResponse(404, { error: "not_found", message: "Listing MLS_A:nope not found", details: [] })));

    const error = await getListing("MLS_A", "nope").catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiNotFoundError);
    expect((error as ApiNotFoundError).source).toBe("MLS_A");
    expect((error as ApiNotFoundError).id).toBe("nope");
    expect((error as Error).message).toBe("Listing MLS_A:nope was not found.");
  });

  it("turns a 400 into an ApiValidationError carrying the field details", async () => {
    const details = [{ field: "targetBudget", message: "targetBudget must be a number" }];
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(mockResponse(400, { error: "validation_error", details })));

    const error = await getListing("MLS_A", "A2", "abc").catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiValidationError);
    expect((error as ApiValidationError).details).toEqual(details);
  });

  it("turns a network failure into an actionable ApiRequestError", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("Failed to fetch")));

    const error = await getListing("MLS_A", "A2").catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiRequestError);
    expect((error as Error).message).toMatch(/backend is running on http:\/\/127\.0\.0\.1:8000, then reload the page/);
  });

  it("turns a 500 into an ApiRequestError with the status", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(mockResponse(500, {})));

    const error = await getListing("MLS_A", "A2").catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiRequestError);
    expect((error as ApiRequestError).status).toBe(500);
  });

  it("re-throws aborts untouched", async () => {
    const abort = new DOMException("Aborted", "AbortError");
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(abort));

    await expect(getListing("MLS_A", "A2")).rejects.toBe(abort);
  });
});

describe("fetchPlaces", () => {
  const item = { label: "Reston, VA", value: "Reston, VA", kind: "city", count: 2 };

  it("asks /api/places with the text and limit and returns well-formed items only", async () => {
    const fetchMock = vi.fn().mockResolvedValue(mockResponse(200, { items: [item, { label: 3 }, null] }));
    vi.stubGlobal("fetch", fetchMock);
    const controller = new AbortController();
    await expect(fetchPlaces("Res & more", 8, controller.signal)).resolves.toEqual([item]);
    expect(fetchMock).toHaveBeenCalledWith("/api/places?q=Res+%26+more&limit=8", { signal: controller.signal });
  });

  it("drops an item whose kind is not one of the documented kinds", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(mockResponse(200, { items: [item, { ...item, kind: "planet" }] })));
    await expect(fetchPlaces("r", 8)).resolves.toEqual([item]);
  });

  it("returns no items for a body without a list", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(mockResponse(200, { items: "x" })));
    await expect(fetchPlaces("r", 8)).resolves.toEqual([]);
  });

  it("rejects with ApiRequestError when the API cannot be reached or errors", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("offline")));
    await expect(fetchPlaces("r", 8)).rejects.toBeInstanceOf(ApiRequestError);
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(mockResponse(500, {})));
    await expect(fetchPlaces("r", 8)).rejects.toBeInstanceOf(ApiRequestError);
  });
});
