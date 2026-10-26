/** What the user types. Everything is a string so blank means "no filter". */
export interface SearchFormValues {
  minPrice: string;
  maxPrice: string;
  minBedrooms: string;
  location: string;
  keyword: string;
  targetBudget: string;
  pageSize: string;
}

/** The API's `sort` values (see the README). */
export type SortOption = "fit" | "price_asc" | "price_desc" | "newest" | "size_desc" | "price_per_sqft_asc";

/** A form submission plus the page to fetch and the order to fetch it in. */
export interface SearchRequest extends SearchFormValues {
  page: number;
  sort: SortOption;
}

export interface ScoreBreakdown {
  budget: number | null;
  recency: number;
}

export interface Photo {
  /** Served by the API, e.g. "/api/photos/MLS_A-A2-exterior.jpg". */
  url: string;
  caption: string;
}

/** Another feed's record of the same home (see the README's de-duplication section). */
export interface AlsoListed {
  key: string;
  source: string;
  id: string;
  price: number;
  listedDate: string;
}

export interface ListingResult {
  key: string;
  id: string;
  source: string;
  address: string;
  city: string;
  state: string;
  zip: string;
  price: number;
  bedrooms: number;
  bathrooms: number;
  sqft: number;
  latitude: number;
  longitude: number;
  listedDate: string;
  status: string;
  description: string;
  /** In manifest order: the exterior first, then the interior. Empty when the listing has none. */
  photos: Photo[];
  relevanceScore: number;
  scoreBreakdown: ScoreBreakdown;
  /** The home's other records, newest first; empty when it is on one feed only. */
  alsoListed: AlsoListed[];
  /** This price minus the previous record's: negative is a cut. Null when there is no earlier record or no change. */
  priceChange: number | null;
}

export interface SearchResponse {
  items: ListingResult[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  /** The order the items are in (a Map response is always "fit"). */
  sort: SortOption;
  referenceDate: string;
}

/** GET /api/listings/{source}/{id}: one listing, scored, with what it was scored against. */
export interface ListingDetailResponse extends ListingResult {
  /** The date recency was measured from. */
  referenceDate: string;
  /** The parsed `targetBudget` the budget score used; null when none was given (budget then unscored). */
  targetBudget: number | null;
}

export interface FieldError {
  field: string;
  message: string;
}

export const PLACE_KINDS = ["city", "zip", "county", "region", "state", "street"] as const;
export type PlaceKind = (typeof PLACE_KINDS)[number];

/** One entry of GET /api/places. `value` is the text the Location blank receives. */
export interface PlaceSuggestion {
  label: string;
  value: string;
  kind: PlaceKind;
  detail?: string;
  /** How many homes searching `value` returns. */
  count: number;
}
