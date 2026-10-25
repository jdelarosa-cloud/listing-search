import { describe, expect, it } from "vitest";

import { EMPTY_FORM, fieldRequest, filterKey, formFromRequest, isFieldRequest, requestFromSearchParams, searchParamsFromRequest, viewFromSearchParams } from "./searchState";

describe("search state in the URL", () => {
  it("writes the default search as an empty query string", () => {
    expect(searchParamsFromRequest({ ...EMPTY_FORM, page: 1 }).toString()).toBe("");
  });

  it("writes trimmed filters, and page size and page only when not the defaults", () => {
    const params = searchParamsFromRequest({ ...EMPTY_FORM, city: " Springfield ", targetBudget: "500000", keyword: "  ", pageSize: "25", page: 2 });
    expect(params.toString()).toBe("city=Springfield&targetBudget=500000&pageSize=25&page=2");
  });

  it("reads back what it writes", () => {
    const request = { ...EMPTY_FORM, minPrice: "100000", maxPrice: "600000", minBedrooms: "2", city: "Reston", keyword: "pets", targetBudget: "450000", pageSize: "5", page: 3 };
    expect(requestFromSearchParams(searchParamsFromRequest(request))).toEqual(request);
  });

  it("passes filter values through untouched so the API can report a bad one", () => {
    expect(requestFromSearchParams(new URLSearchParams("minPrice=abc")).minPrice).toBe("abc");
  });

  it.each(["0", "-1", "1.5", "abc", ""])("falls back to page 1 for page=%j", (page) => {
    expect(requestFromSearchParams(new URLSearchParams({ page })).page).toBe(1);
  });

  it.each(["7", "100", "abc"])("falls back to the default page size for pageSize=%j", (pageSize) => {
    expect(requestFromSearchParams(new URLSearchParams({ pageSize })).pageSize).toBe("10");
  });

  it("drops the page when turning a request back into form values", () => {
    expect(formFromRequest({ ...EMPTY_FORM, city: "Vienna", page: 4 })).toEqual({ ...EMPTY_FORM, city: "Vienna" });
  });

  it("writes view=list only when it is not the default Field view, after the paging", () => {
    const request = { ...EMPTY_FORM, city: "Reston", pageSize: "5", page: 2 };
    expect(searchParamsFromRequest(request).toString()).toBe("city=Reston&pageSize=5&page=2");
    expect(searchParamsFromRequest(request, "field").toString()).toBe("city=Reston&pageSize=5&page=2");
    expect(searchParamsFromRequest(request, "list").toString()).toBe("city=Reston&pageSize=5&page=2&view=list");
    expect(searchParamsFromRequest({ ...EMPTY_FORM, page: 1 }, "list").toString()).toBe("view=list");
  });

  it("reads the view back, treating anything but list as Field", () => {
    expect(viewFromSearchParams(new URLSearchParams("view=list"))).toBe("list");
    expect(viewFromSearchParams(new URLSearchParams(""))).toBe("field");
    expect(viewFromSearchParams(new URLSearchParams("view=field"))).toBe("field");
    expect(viewFromSearchParams(new URLSearchParams("view=grid"))).toBe("field");
  });

  it("derives the Field request as the same filters on page 1 with 100 per page", () => {
    const request = { ...EMPTY_FORM, city: "Reston", pageSize: "5", page: 3 };
    const derived = fieldRequest(request);
    expect(derived).toEqual({ ...request, page: 1, pageSize: "100" });
    expect(isFieldRequest(derived)).toBe(true);
    expect(isFieldRequest(request)).toBe(false);
  });

  it("keys a search by its filters alone", () => {
    expect(filterKey({ ...EMPTY_FORM, city: "Reston", pageSize: "50", page: 4 })).toBe(filterKey({ ...EMPTY_FORM, city: "Reston", page: 1 }));
    expect(filterKey({ ...EMPTY_FORM, city: "Reston", page: 1 })).not.toBe(filterKey({ ...EMPTY_FORM, city: "Vienna", page: 1 }));
  });
});
