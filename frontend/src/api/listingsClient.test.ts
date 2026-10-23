import { afterEach, describe, expect, it, vi } from "vitest";

import { ApiRequestError, ApiValidationError, buildQueryString, searchListings } from "./listingsClient";
import type { SearchRequest } from "./types";

const BASE: SearchRequest = {
  minPrice: "",
  maxPrice: "",
  minBedrooms: "",
  city: "",
  keyword: "",
  targetBudget: "",
  pageSize: "10",
  page: 1,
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

  it("trims values and encodes every supplied filter", () => {
    const query = buildQueryString({
      ...BASE,
      minPrice: " 100000 ",
      maxPrice: "500000",
      minBedrooms: "2",
      city: " Springfield ",
      keyword: "pet friendly",
      targetBudget: "450000",
      pageSize: "25",
      page: 3,
    });
    expect(query).toBe(
      "minPrice=100000&maxPrice=500000&minBedrooms=2&city=Springfield&keyword=pet+friendly&targetBudget=450000&pageSize=25&page=3",
    );
  });
});

describe("searchListings", () => {
  it("returns the parsed body on success", async () => {
    const body = { items: [], total: 0, page: 1, pageSize: 10, totalPages: 0, referenceDate: "2026-10-23" };
    const fetchMock = vi.fn().mockResolvedValue(mockResponse(200, body));
    vi.stubGlobal("fetch", fetchMock);

    await expect(searchListings({ ...BASE, city: "Reston" })).resolves.toEqual(body);
    expect(fetchMock).toHaveBeenCalledWith("/api/listings?city=Reston&pageSize=10&page=1", expect.anything());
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
