import { describe, expect, it, vi } from "vitest";

import { buildQueryString } from "./api/listingsClient";
import type { ListingResult, SearchResponse, SortOption } from "./api/types";
import sortOrders from "./sortOrders.fixture.json";
import {
  DEFAULT_PAGE_SIZE,
  describeFieldError,
  describeFilter,
  DEFAULT_VIEW,
  EMPTY_FORM,
  explicitViewFromSearchParams,
  filterKey,
  formFromRequest,
  isMapRequest,
  layoutFromSearchParams,
  listPageFromMap,
  mapRequest,
  orderListings,
  PAGE_SIZE_OPTIONS,
  requestFromSearchParams,
  searchParamsFromRequest,
  SORT_OPTIONS,
  viewFromSearchParams,
} from "./searchState";

const REQ = { ...EMPTY_FORM, sort: "fit" as const };

describe("search state in the URL", () => {
  it("writes the default search as an empty query string", () => {
    expect(searchParamsFromRequest({ ...REQ, page: 1 }).toString()).toBe("");
  });

  it("writes trimmed filters, and page size and page only when not the defaults", () => {
    const params = searchParamsFromRequest({ ...REQ, location: " Springfield ", targetBudget: "500000", keyword: "  ", pageSize: "24", page: 2 });
    expect(params.toString()).toBe("location=Springfield&targetBudget=500000&pageSize=24&page=2");
  });

  it("reads back what it writes", () => {
    const request = { ...REQ, minPrice: "100000", maxPrice: "600000", minBedrooms: "2", location: "Reston", keyword: "pets", targetBudget: "450000", pageSize: "6", page: 3 };
    expect(requestFromSearchParams(searchParamsFromRequest(request))).toEqual(request);
  });

  it("passes filter values through untouched so the API can report a bad one", () => {
    expect(requestFromSearchParams(new URLSearchParams("minPrice=abc")).minPrice).toBe("abc");
  });

  it.each(["0", "-1", "1.5", "abc", ""])("falls back to page 1 for page=%j", (page) => {
    expect(requestFromSearchParams(new URLSearchParams({ page })).page).toBe(1);
  });

  it("offers 6 / 12 / 24 / 48 per page, 12 by default", () => {
    expect(PAGE_SIZE_OPTIONS).toEqual(["6", "12", "24", "48"]);
    expect(DEFAULT_PAGE_SIZE).toBe("12");
    expect(requestFromSearchParams(new URLSearchParams("")).pageSize).toBe("12");
    expect(requestFromSearchParams(new URLSearchParams("pageSize=48")).pageSize).toBe("48");
  });

  it.each(["7", "10", "25", "100", "abc"])("falls back to the default page size for pageSize=%j", (pageSize) => {
    expect(requestFromSearchParams(new URLSearchParams({ pageSize })).pageSize).toBe("12");
  });

  it("drops the page when turning a request back into form values", () => {
    expect(formFromRequest({ ...REQ, location: "Vienna", page: 4 })).toEqual({ ...EMPTY_FORM, location: "Vienna" });
  });

  it("opens every search in the List, budget or not", () => {
    expect(DEFAULT_VIEW).toBe("list");
    expect(viewFromSearchParams(new URLSearchParams(""))).toBe("list");
    expect(viewFromSearchParams(new URLSearchParams("targetBudget=500000"))).toBe("list");
    expect(viewFromSearchParams(new URLSearchParams("targetBudget=abc"))).toBe("list");
  });

  it("writes view=map only when the Map is chosen, after the paging, and never writes the List", () => {
    const plain = { ...REQ, location: "Reston", pageSize: "6", page: 2 };
    expect(searchParamsFromRequest(plain).toString()).toBe("location=Reston&pageSize=6&page=2");
    expect(searchParamsFromRequest(plain, "list").toString()).toBe("location=Reston&pageSize=6&page=2");
    expect(searchParamsFromRequest(plain, "map").toString()).toBe("location=Reston&pageSize=6&page=2&view=map");
    expect(searchParamsFromRequest({ ...REQ, page: 1 }, "map").toString()).toBe("view=map");

    const budgeted = { ...REQ, targetBudget: "500000", page: 1 };
    expect(searchParamsFromRequest(budgeted).toString()).toBe("targetBudget=500000");
    expect(searchParamsFromRequest(budgeted, "list").toString()).toBe("targetBudget=500000");
    expect(searchParamsFromRequest(budgeted, "map").toString()).toBe("targetBudget=500000&view=map");
  });

  it("round-trips view=map, whatever the budget", () => {
    const request = { ...REQ, location: "Reston", targetBudget: "500000", pageSize: "6", page: 2 };
    const params = searchParamsFromRequest(request, "map");
    expect(viewFromSearchParams(params)).toBe("map");
    expect(explicitViewFromSearchParams(params)).toBe("map");
    expect(requestFromSearchParams(params)).toEqual(request);
  });

  it("ignores view=field, the retired fit field's, and anything else but map and list", () => {
    expect(viewFromSearchParams(new URLSearchParams("view=field"))).toBe("list");
    expect(viewFromSearchParams(new URLSearchParams("targetBudget=500000&view=field"))).toBe("list");
    expect(explicitViewFromSearchParams(new URLSearchParams("view=field"))).toBeNull();
    expect(viewFromSearchParams(new URLSearchParams("view=grid"))).toBe("list");
    expect(explicitViewFromSearchParams(new URLSearchParams("view=list"))).toBe("list");
    expect(explicitViewFromSearchParams(new URLSearchParams("view=grid"))).toBeNull();
    expect(explicitViewFromSearchParams(new URLSearchParams(""))).toBeNull();
  });

  it("round-trips layout=rows, leaving Grid unwritten", () => {
    const request = { ...REQ, location: "Reston", page: 1 };
    expect(searchParamsFromRequest(request, undefined, "grid").toString()).toBe("location=Reston");
    expect(searchParamsFromRequest(request, undefined, "rows").toString()).toBe("location=Reston&layout=rows");
    expect(searchParamsFromRequest(request, "map", "rows").toString()).toBe("location=Reston&view=map&layout=rows");
    expect(layoutFromSearchParams(new URLSearchParams("layout=rows"))).toBe("rows");
    expect(layoutFromSearchParams(new URLSearchParams("layout=grid"))).toBe("grid");
    expect(layoutFromSearchParams(new URLSearchParams("layout=other"))).toBe("grid");
    expect(layoutFromSearchParams(new URLSearchParams(""))).toBe("grid");
  });

  it("derives the Map request as the same filters on page 1 with 100 per page", () => {
    const request = { ...REQ, location: "Reston", pageSize: "6", page: 3 };
    const derived = mapRequest(request);
    expect(derived).toEqual({ ...request, page: 1, pageSize: "100" });
    expect(isMapRequest(derived)).toBe(true);
    expect(isMapRequest(request)).toBe(false);
  });

  it("keys a search by its filters alone", () => {
    expect(filterKey({ ...REQ, location: "Reston", pageSize: "48", page: 4 })).toBe(filterKey({ ...REQ, location: "Reston", page: 1 }));
    expect(filterKey({ ...REQ, location: "Reston", page: 1 })).not.toBe(filterKey({ ...REQ, location: "Vienna", page: 1 }));
  });

  it("cuts a List page out of a Map response: the same ranked homes, sliced as the API pages them", () => {
    const homes = Array.from({ length: 12 }, (_, index) => ({ key: `MLS_A:H${index + 1}` }) as ListingResult);
    const mapResponse: SearchResponse = { items: homes, total: 12, page: 1, pageSize: 100, totalPages: 1, sort: "fit", referenceDate: "2026-10-23" };

    expect(listPageFromMap(mapResponse, { ...REQ, pageSize: "5", page: 3 })).toEqual({
      items: homes.slice(10, 12),
      total: 12,
      page: 3,
      pageSize: 5,
      totalPages: 3,
      sort: "fit",
      referenceDate: "2026-10-23",
    });
    // Past the last page there are honestly no homes, as the API would say.
    expect(listPageFromMap(mapResponse, { ...REQ, pageSize: "5", page: 4 })?.items).toEqual([]);
  });

  it("gives no List page that needs homes past the hundred a Map response holds", () => {
    const homes = Array.from({ length: 100 }, (_, index) => ({ key: `MLS_A:H${index + 1}` }) as ListingResult);
    const mapResponse: SearchResponse = { items: homes, total: 140, page: 1, pageSize: 100, totalPages: 2, sort: "fit", referenceDate: "2026-10-23" };

    expect(listPageFromMap(mapResponse, { ...REQ, pageSize: "50", page: 2 })?.items).toEqual(homes.slice(50, 100));
    expect(listPageFromMap(mapResponse, { ...REQ, pageSize: "50", page: 3 })).toBeNull();
    expect(listPageFromMap(mapResponse, { ...REQ, pageSize: "50", page: 4 })?.items).toEqual([]);
  });
});

interface FixtureItem {
  key: string;
  id: string;
  source: string;
  price: number;
  sqft: number;
  listedDate: string;
  relevanceScore: number;
}

interface FixtureScenario {
  name: string;
  fitItems: FixtureItem[];
  expected: Record<SortOption, string[]>;
}

const SORTS = SORT_OPTIONS.map((option) => option.value);

describe("sort in the URL and the request", () => {
  it("writes the sort only when it is not fit, and reads it back", () => {
    expect(searchParamsFromRequest({ ...REQ, page: 1, sort: "price_asc" }).toString()).toBe("sort=price_asc");
    expect(searchParamsFromRequest({ ...REQ, location: "Reston", pageSize: "24", page: 2, sort: "newest" }, "list", "rows").toString()).toBe(
      "location=Reston&pageSize=24&page=2&sort=newest&layout=rows",
    );
    for (const sort of SORTS) {
      expect(requestFromSearchParams(searchParamsFromRequest({ ...REQ, page: 1, sort })).sort).toBe(sort);
    }
  });

  it("falls back to fit for a sort the API does not know, including a wrong-case one", () => {
    expect(requestFromSearchParams(new URLSearchParams("sort=bogus")).sort).toBe("fit");
    expect(requestFromSearchParams(new URLSearchParams("sort=PRICE_ASC")).sort).toBe("fit");
    expect(requestFromSearchParams(new URLSearchParams("sort=")).sort).toBe("fit");
    expect(requestFromSearchParams(new URLSearchParams("")).sort).toBe("fit");
  });

  it("never lets a Map request carry a sort, and does not key a search by it", () => {
    expect(mapRequest({ ...REQ, page: 1, sort: "price_desc" }).sort).toBe("fit");
    expect(buildQueryString(mapRequest({ ...REQ, page: 1, sort: "price_desc" }))).toBe("pageSize=100&page=1");
    expect(buildQueryString({ ...REQ, page: 1, sort: "price_desc" })).toBe("pageSize=12&page=1&sort=price_desc");
    expect(filterKey({ ...REQ, page: 1, sort: "newest" })).toBe(filterKey({ ...REQ, page: 1 }));
  });
});

describe("orderListings mirrors the API's ordering", () => {
  const fixture = sortOrders as { scenarios: FixtureScenario[] };

  it.each(fixture.scenarios.map((scenario) => [scenario.name, scenario] as const))("%s: every sort matches the order the backend tests expect", (_name, scenario) => {
    for (const sort of SORTS) {
      expect(orderListings(scenario.fitItems, sort).map((item) => item.key)).toEqual(scenario.expected[sort]);
      expect(orderListings([...scenario.fitItems].reverse(), sort).map((item) => item.key)).toEqual(scenario.expected[sort]);
    }
  });

  it("does not modify its input", () => {
    const items = fixture.scenarios[0].fitItems;
    const before = items.map((item) => item.key);
    orderListings(items, "price_asc");
    expect(items.map((item) => item.key)).toEqual(before);
  });

  const base = { id: "x", source: "MLS_A", price: 1, sqft: 1, listedDate: "2026-10-01" };

  it("treats scores as tied at nine places, like the API", () => {
    const older = { ...base, id: "older", listedDate: "2026-09-01", relevanceScore: 0.9933333333333334 };
    const newer = { ...base, id: "newer", listedDate: "2026-10-01", relevanceScore: 0.9933333333333333 };
    expect(orderListings([older, newer], "fit").map((item) => item.id)).toEqual(["newer", "older"]);
  });

  it("rounds an exact tie at the ninth place to even, as Python's round does (toFixed would round it up)", () => {
    // 0.0009765625 is exactly 2**-10: halfway between 0.000976562 and 0.000976563. Python gives ...562.
    const exactHalf = { ...base, id: "half", listedDate: "2026-09-01", relevanceScore: 0.0009765625 };
    const justBelow = { ...base, id: "below", listedDate: "2026-10-01", relevanceScore: 0.000976562 };
    expect(orderListings([exactHalf, justBelow], "fit").map((item) => item.id)).toEqual(["below", "half"]);
    const oddHalf = { ...base, id: "odd", listedDate: "2026-09-01", relevanceScore: 0.0009765625 + 2 ** -30 };
    const nextUp = { ...base, id: "up", listedDate: "2026-10-01", relevanceScore: 0.000976563 };
    expect(orderListings([oddHalf, nextUp], "fit").map((item) => item.id)).toEqual(["up", "odd"]);
  });

  it("compares price per sq ft as an exact quotient and puts homes without sqft last", () => {
    const a = { ...base, id: "a", price: 333333, sqft: 1000, relevanceScore: 0.5 };
    const b = { ...base, id: "b", price: 333334, sqft: 1000, relevanceScore: 0.9 };
    const none = { ...base, id: "none", price: 1, sqft: 0, relevanceScore: 1 };
    expect(orderListings([none, b, a], "price_per_sqft_asc").map((item) => item.id)).toEqual(["a", "b", "none"]);
  });

  it("compares price per sq ft by the exact values of the doubles, where their float cross products tie", () => {
    // Found by search (backend/tests/test_ordering.py has the pair too): both are $315.55 a sq ft as decimals, and
    // 493520.2 * 1746 === 550950.3 * 1564 in floating point, but Fraction(493520.2) / 1564 < Fraction(550950.3) / 1746.
    // "dear" has the better fit, so a float comparison (a tie) would put it first.
    const cheap = { ...base, id: "cheap", price: 493520.2, sqft: 1564, relevanceScore: 0.5 };
    const dear = { ...base, id: "dear", price: 550950.3, sqft: 1746, relevanceScore: 0.9 };
    expect(cheap.price * dear.sqft).toBe(dear.price * cheap.sqft);
    expect(orderListings([dear, cheap], "price_per_sqft_asc").map((item) => item.id)).toEqual(["cheap", "dear"]);
    expect(orderListings([cheap, dear], "price_per_sqft_asc").map((item) => item.id)).toEqual(["cheap", "dear"]);
  });

  it("stays exact for any finite double: products that overflow to Infinity, and subnormal prices", () => {
    // 1.7e308 * 1000 and 1.6e308 * 1000 are both Infinity; the better-fit home would win that tie.
    const huge = { ...base, id: "huge", price: 1.7e308, sqft: 1000, relevanceScore: 0.9 };
    const large = { ...base, id: "large", price: 1.6e308, sqft: 1000, relevanceScore: 0.1 };
    // Subnormals have no implicit leading bit: 5e-324 is 2 ** -1074, 1e-320 is 2024 times that.
    const least = { ...base, id: "least", price: 5e-324, sqft: 3, relevanceScore: 0.1 };
    const tiny = { ...base, id: "tiny", price: 1e-320, sqft: 7, relevanceScore: 0.9 };
    const items = [huge, tiny, large, least];
    expect(orderListings(items, "price_per_sqft_asc").map((item) => item.id)).toEqual(["least", "tiny", "large", "huge"]);
    expect(orderListings([...items].reverse(), "price_per_sqft_asc").map((item) => item.id)).toEqual(["least", "tiny", "large", "huge"]);
  });

  it("works out each home's keys once, not in every comparison", () => {
    const homes = Array.from({ length: 60 }, (_, index) => ({
      ...base,
      id: `h${index}`,
      price: 300000 + ((index * 37) % 60) * 1234.56,
      sqft: index % 10 === 0 ? 0 : 900 + ((index * 11) % 60) * 13,
      relevanceScore: ((index * 7) % 60) / 60,
    }));
    const sized = homes.filter((home) => home.sqft > 0).length;
    // roundScore runs toFixed(60) once per call; the exact quotient reads each of price and sqft through a DataView once.
    const toFixed = vi.spyOn(Number.prototype, "toFixed");
    const setFloat64 = vi.spyOn(DataView.prototype, "setFloat64");
    try {
      for (const sort of SORTS) {
        toFixed.mockClear();
        setFloat64.mockClear();
        orderListings(homes, sort);
        expect(toFixed.mock.calls.filter(([digits]) => digits === 60)).toHaveLength(homes.length);
        expect(setFloat64).toHaveBeenCalledTimes(sort === "price_per_sqft_asc" ? 2 * sized : 0);
      }
    } finally {
      toFixed.mockRestore();
      setFloat64.mockRestore();
    }
  });
});

describe("a sorted List page cut from a Map response", () => {
  const scenario = (sortOrders as { scenarios: FixtureScenario[] }).scenarios[1];
  const homes = scenario.fitItems as unknown as ListingResult[];
  const mapResponse: SearchResponse = { items: homes, total: 12, page: 1, pageSize: 100, totalPages: 1, sort: "fit", referenceDate: "2026-10-23" };

  it("is the API's order, sliced, with its sort and ranks counted in that order", () => {
    const page = listPageFromMap(mapResponse, { ...REQ, pageSize: "6", page: 2, sort: "price_asc" });
    expect(page?.items.map((item) => item.key)).toEqual(scenario.expected.price_asc.slice(6, 12));
    expect(page?.sort).toBe("price_asc");
  });

  it("keeps the fit order for fit", () => {
    expect(listPageFromMap(mapResponse, { ...REQ, pageSize: "6", page: 1 })?.items.map((item) => item.key)).toEqual(scenario.expected.fit.slice(0, 6));
  });

  it("gives nothing when the response holds only the top hundred of a longer match set and another order is wanted", () => {
    const truncated = { ...mapResponse, total: 140, items: homes };
    expect(listPageFromMap(truncated, { ...REQ, pageSize: "6", page: 1, sort: "price_asc" })).toBeNull();
    expect(listPageFromMap(truncated, { ...REQ, pageSize: "6", page: 1 })?.items).toHaveLength(6);
  });
});

describe("money shorthand in the URL and the request", () => {
  it("writes plain decimals for the money fields only and leaves invalid text as typed", () => {
    const params = searchParamsFromRequest({ ...REQ, page: 1, targetBudget: "60k", minPrice: "$1.2m", maxPrice: "abc", minBedrooms: "3" });
    expect(params.toString()).toBe("minPrice=1200000&maxPrice=abc&minBedrooms=3&targetBudget=60000");
  });

  it("reads a link with shorthand as the plain decimal", () => {
    const request = requestFromSearchParams(new URLSearchParams("targetBudget=60k&maxPrice=abc&minBedrooms=3k"));
    expect(request.targetBudget).toBe("60000");
    expect(request.maxPrice).toBe("abc");
    expect(request.minBedrooms).toBe("3k");
  });
});

describe("the Location field in the URL", () => {
  it("reads location, and a legacy city link into the Location blank", () => {
    expect(requestFromSearchParams(new URLSearchParams("location=Reston%20or%20Vienna")).location).toBe("Reston or Vienna");
    expect(requestFromSearchParams(new URLSearchParams("city=Reston")).location).toBe("Reston");
    expect(requestFromSearchParams(new URLSearchParams("city=Reston&location=Vienna")).location).toBe("Vienna");
  });

  it("writes only location, never city", () => {
    const params = searchParamsFromRequest(requestFromSearchParams(new URLSearchParams("city=Reston&pageSize=6")));
    expect(params.toString()).toBe("location=Reston&pageSize=6");
    expect(params.has("city")).toBe(false);
  });

  it("words the chip as In {text}", () => {
    expect(describeFilter("location", " Reston or Vienna ")).toBe("In Reston or Vienna");
  });
});

describe("describeFieldError", () => {
  it.each([
    ["minBedrooms", "minBedrooms must be a whole number", "Min bedrooms must be a whole number"],
    ["city", "city must be at most 100 characters", "City must be at most 100 characters"],
    ["location", "location must be at most 200 characters", "Location must be at most 200 characters"],
    ["location", "location can name at most 10 places", "Location can name at most 10 places"],
    ["keyword", "keyword must be at most 100 characters", "Keyword must be at most 100 characters"],
    ["pageSize", "pageSize must be at most 100", "Per page must be at most 100"],
    ["page", "page must be 1 or greater", "Page must be 1 or greater"],
    ["sort", "sort must be one of: fit, price_asc", "Sort must be one of: fit, price_asc"],
    ["targetBudget", "targetBudget must be greater than 0", "Budget must be greater than 0"],
    ["minPrice", "minPrice must be 0 or greater", "Min price must be 0 or greater"],
    ["maxPrice", "maxPrice must be a finite number", "Max price must be a finite number"],
  ])("labels %s", (field, message, expected) => {
    expect(describeFieldError({ field, message })).toBe(expected);
  });

  it("labels both names in the cross-field message", () => {
    expect(describeFieldError({ field: "minPrice", message: "minPrice (500000) must not be greater than maxPrice (100000)" })).toBe(
      "Min price (500000) must not be greater than Max price (100000)",
    );
  });

  it("adds the money hint to a money field that is not a number", () => {
    expect(describeFieldError({ field: "targetBudget", message: "targetBudget must be a number" })).toBe(
      "Budget must be a number, like 450000, $450,000 or 450k.",
    );
    expect(describeFieldError({ field: "minBedrooms", message: "minBedrooms must be a number" })).toBe("Min bedrooms must be a number");
  });

  it("replaces whole words only and passes unknown text through", () => {
    expect(describeFieldError({ field: "sort", message: "homepage sorted by pageSize" })).toBe("homepage sorted by Per page");
    expect(describeFieldError({ field: "other", message: "something odd" })).toBe("something odd");
  });
});
