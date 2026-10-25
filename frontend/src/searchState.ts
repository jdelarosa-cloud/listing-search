import type { ListingResult, SearchFormValues, SearchRequest, SearchResponse, SortOption } from "./api/types";
import { formatMoneyText, isPositiveBudget } from "./format";

export const DEFAULT_PAGE_SIZE = "12";
export const PAGE_SIZE_OPTIONS = ["6", "12", "24", "48"];

export const DEFAULT_SORT: SortOption = "fit";
/** In the API's order of options; the labels are the Sort control's. */
export const SORT_OPTIONS: { value: SortOption; label: string; summary: string }[] = [
  { value: "fit", label: "Best fit", summary: "sorted by fit" },
  { value: "price_asc", label: "Price: low to high", summary: "sorted by price, low to high" },
  { value: "price_desc", label: "Price: high to low", summary: "sorted by price, high to low" },
  { value: "newest", label: "Newest", summary: "newest first" },
  { value: "size_desc", label: "Largest", summary: "largest first" },
  { value: "price_per_sqft_asc", label: "Price per sq ft: low to high", summary: "sorted by price per sq ft, low to high" },
];

export function isSortOption(value: string | null): value is SortOption {
  return SORT_OPTIONS.some((option) => option.value === value);
}

export function describeSort(sort: SortOption): string {
  return SORT_OPTIONS.find((option) => option.value === sort)?.summary ?? SORT_OPTIONS[0].summary;
}

type Orderable = Pick<ListingResult, "id" | "source" | "price" | "sqft" | "listedDate" | "relevanceScore">;

/** Python's round(x, 9) for a non-negative score: exact decimal value, ties to even (toFixed would round a tie up). */
function roundScore(score: number): number {
  const digits = score.toFixed(60);
  const point = digits.indexOf(".");
  const kept = digits.slice(0, point + 10);
  const rest = digits.slice(point + 10);
  if (/^50*$/.test(rest) && Number(kept.slice(-1)) % 2 === 0) return Number(kept);
  return Number(score.toFixed(9));
}

function compare<T>(a: T, b: T): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** The API's `rank_key`: rounded score descending, newer, source, id. */
function compareFit(a: Orderable, b: Orderable): number {
  return (
    compare(roundScore(b.relevanceScore), roundScore(a.relevanceScore)) ||
    compare(b.listedDate, a.listedDate) ||
    compare(a.source, b.source) ||
    compare(a.id, b.id)
  );
}

/** Price per sq ft ascending as an exact quotient (cross-multiplied); homes with no sqft come after every other. */
function comparePricePerSqft(a: Orderable, b: Orderable): number {
  if (a.sqft <= 0 || b.sqft <= 0) return compare(a.sqft <= 0 ? 1 : 0, b.sqft <= 0 ? 1 : 0);
  return compare(a.price * b.sqft, b.price * a.sqft);
}

const PRIMARY: Record<Exclude<SortOption, "fit">, (a: Orderable, b: Orderable) => number> = {
  price_asc: (a, b) => compare(a.price, b.price),
  price_desc: (a, b) => compare(b.price, a.price),
  newest: (a, b) => compare(b.listedDate, a.listedDate),
  size_desc: (a, b) => compare(b.sqft, a.sqft),
  price_per_sqft_asc: comparePricePerSqft,
};

/** Mirrors the API's `order(items, sort)` exactly, so a List page cut from a Field response matches the API's. */
export function orderListings<T extends Orderable>(items: readonly T[], sort: SortOption): T[] {
  const primary = sort === "fit" ? null : PRIMARY[sort];
  return [...items].sort((a, b) => (primary ? primary(a, b) : 0) || compareFit(a, b));
}

export type ViewMode = "field" | "list";
export type LayoutMode = "grid" | "rows";
export const DEFAULT_LAYOUT: LayoutMode = "grid";

/** The view a search opens in when the URL does not say: the Field needs a budget to mean anything, so List until a positive plain-decimal one is set
 * (text the API would reject, "0" or a negative stays on the List so a failed search keeps the previous cards). */
export function defaultView(targetBudget: string): ViewMode {
  return isPositiveBudget(targetBudget) ? "field" : "list";
}

/** The API's page-size cap. Never a List option, so a response with this page size is a Field response. */
export const FIELD_PAGE_SIZE = "100";

export const EMPTY_FORM: SearchFormValues = {
  minPrice: "",
  maxPrice: "",
  minBedrooms: "",
  city: "",
  keyword: "",
  targetBudget: "",
  pageSize: DEFAULT_PAGE_SIZE,
};

/** The form's filter inputs, in the order they appear in a query string (page size and page are handled apart). */
export const FILTER_FIELDS = ["minPrice", "maxPrice", "minBedrooms", "city", "keyword", "targetBudget"] as const;

/**
 * The page URL's query string for a search: filters trimmed and blanks left
 * out, page size, page, view and layout only when they differ from the
 * defaults (the view's default depends on the budget), so the plain
 * unfiltered search is just "/".
 */
export function searchParamsFromRequest(
  request: SearchRequest,
  view: ViewMode = defaultView(request.targetBudget),
  layout: LayoutMode = DEFAULT_LAYOUT,
): URLSearchParams {
  const params = new URLSearchParams();
  for (const field of FILTER_FIELDS) {
    const value = request[field].trim();
    if (value !== "") params.set(field, value);
  }
  if (request.pageSize !== DEFAULT_PAGE_SIZE) params.set("pageSize", request.pageSize);
  if (request.page !== 1) params.set("page", String(request.page));
  if (request.sort !== DEFAULT_SORT) params.set("sort", request.sort);
  if (view !== defaultView(request.targetBudget)) params.set("view", view);
  if (layout !== DEFAULT_LAYOUT) params.set("layout", layout);
  return params;
}

/** The view the URL asks for, if it names one. */
export function explicitViewFromSearchParams(params: URLSearchParams): ViewMode | null {
  const view = params.get("view");
  return view === "list" || view === "field" ? view : null;
}

export function viewFromSearchParams(params: URLSearchParams): ViewMode {
  return explicitViewFromSearchParams(params) ?? defaultView(params.get("targetBudget") ?? "");
}

export function layoutFromSearchParams(params: URLSearchParams): LayoutMode {
  return params.get("layout") === "rows" ? "rows" : DEFAULT_LAYOUT;
}

/** What the Field view actually asks the API for: the same filters, every match in one page, always ranked by fit. */
export function fieldRequest(request: SearchRequest): SearchRequest {
  return { ...request, page: 1, pageSize: FIELD_PAGE_SIZE, sort: DEFAULT_SORT };
}

export function isFieldRequest(request: SearchRequest): boolean {
  return request.pageSize === FIELD_PAGE_SIZE;
}

/**
 * The List page `request` asks for, cut from a Field response for the same filters. The API ranks the whole
 * match set before it pages, so a Field response is the first FIELD_PAGE_SIZE homes of the same ranked list and
 * page N of the List is exactly its N-th slice. Another sort reorders the whole match set, so it is cut only
 * from a response that holds every match (ordered here exactly as the API would). Null when that page needs homes
 * past the ones the response holds.
 */
export function listPageFromField(response: SearchResponse, request: SearchRequest): SearchResponse | null {
  const pageSize = Number(request.pageSize);
  const start = (request.page - 1) * pageSize;
  const end = Math.min(start + pageSize, response.total);
  if (start < response.total && end > response.items.length) return null;
  if (request.sort !== DEFAULT_SORT && response.items.length < response.total) return null;
  const ordered = request.sort === DEFAULT_SORT ? response.items : orderListings(response.items, request.sort);
  return {
    items: ordered.slice(start, end),
    total: response.total,
    page: request.page,
    pageSize,
    totalPages: Math.ceil(response.total / pageSize),
    sort: request.sort,
    referenceDate: response.referenceDate,
  };
}

/** The filters alone (no view, page, page size or sort): two searches with the same key match the same homes. */
export function filterKey(request: SearchRequest): string {
  return searchParamsFromRequest({ ...request, page: 1, pageSize: DEFAULT_PAGE_SIZE, sort: DEFAULT_SORT }).toString();
}

/**
 * Reads a search back out of the page URL. Filters pass through untouched so
 * the API validates them as usual and a bad value is reported next to its
 * field. A page size the form cannot show, or a page that is not a positive
 * whole number, falls back to the default instead of producing an error the
 * user has no input to fix.
 */
export function requestFromSearchParams(params: URLSearchParams): SearchRequest {
  const request: SearchRequest = { ...EMPTY_FORM, page: 1, sort: DEFAULT_SORT };
  for (const field of FILTER_FIELDS) request[field] = params.get(field) ?? "";
  const pageSize = params.get("pageSize");
  if (pageSize !== null && PAGE_SIZE_OPTIONS.includes(pageSize)) request.pageSize = pageSize;
  const page = params.get("page");
  if (page !== null && /^[1-9][0-9]*$/.test(page)) request.page = Number(page);
  const sort = params.get("sort");
  if (isSortOption(sort)) request.sort = sort;
  return request;
}

export function formFromRequest(request: SearchRequest): SearchFormValues {
  const form: SearchFormValues = { ...EMPTY_FORM, pageSize: request.pageSize };
  for (const field of FILTER_FIELDS) form[field] = request[field];
  return form;
}

export type FilterField = (typeof FILTER_FIELDS)[number];

const FILTER_LABELS: Record<FilterField, (value: string) => string> = {
  city: (value) => value,
  targetBudget: (value) => `Near ${formatMoneyText(value)}`,
  minPrice: (value) => `From ${formatMoneyText(value)}`,
  maxPrice: (value) => `Up to ${formatMoneyText(value)}`,
  minBedrooms: (value) => `${value}+ beds`,
  keyword: (value) => `“${value}”`,
};

/** The wording of a set filter in "Remove filter: ..." ("Near $500,000", "3+ beds"). */
export function describeFilter(field: FilterField, value: string): string {
  return FILTER_LABELS[field](value.trim());
}
