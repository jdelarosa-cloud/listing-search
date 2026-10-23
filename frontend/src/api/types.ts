/** What the user types. Everything is a string so blank means "no filter". */
export interface SearchFormValues {
  minPrice: string;
  maxPrice: string;
  minBedrooms: string;
  city: string;
  keyword: string;
  targetBudget: string;
  pageSize: string;
}

/** A form submission plus the page to fetch. */
export interface SearchRequest extends SearchFormValues {
  page: number;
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
}

export interface SearchResponse {
  items: ListingResult[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  referenceDate: string;
}

/** GET /api/listings/{source}/{id}: one listing, scored, and the date recency was measured from. */
export interface ListingDetailResponse extends ListingResult {
  referenceDate: string;
}

export interface FieldError {
  field: string;
  message: string;
}
