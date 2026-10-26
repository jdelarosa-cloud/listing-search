import { FILTER_FIELDS } from "../searchState";
import { PLACE_KINDS } from "./types";
import type { FieldError, ListingDetailResponse, PlaceSuggestion, SearchRequest, SearchResponse } from "./types";

/** The API rejected the parameters (HTTP 400) and said which ones. */
export class ApiValidationError extends Error {
  readonly details: FieldError[];

  constructor(details: FieldError[]) {
    super("Some search values are invalid.");
    this.name = "ApiValidationError";
    this.details = details;
  }
}

/** The API could not be reached or returned an unexpected status. */
export class ApiRequestError extends Error {
  readonly status: number | undefined;

  constructor(message: string, status?: number) {
    super(message);
    this.name = "ApiRequestError";
    this.status = status;
  }
}

/** There is no listing with that source + id (HTTP 404 from the single-listing endpoint). */
export class ApiNotFoundError extends Error {
  readonly source: string;
  readonly id: string;

  constructor(source: string, id: string) {
    super(`Listing ${source}:${id} was not found.`);
    this.name = "ApiNotFoundError";
    this.source = source;
    this.id = id;
  }
}

/** Blank inputs are left out entirely so the API treats them as "no filter". */
export function buildQueryString(request: SearchRequest): string {
  const params = new URLSearchParams();
  for (const field of [...FILTER_FIELDS, "pageSize"] as const) {
    const value = request[field].trim();
    if (value !== "") params.set(field, value);
  }
  params.set("page", String(request.page));
  if (request.sort !== "fit") params.set("sort", request.sort);
  return params.toString();
}

export function isAbortError(error: unknown): boolean {
  return typeof error === "object" && error !== null && (error as { name?: unknown }).name === "AbortError";
}

export async function searchListings(request: SearchRequest, signal?: AbortSignal): Promise<SearchResponse> {
  const response = await callApi(`/api/listings?${buildQueryString(request)}`, signal, "search again");
  return readResult<SearchResponse>(response);
}

/**
 * Suggestions for the place being typed. Entries that do not have the documented shape are dropped, so an
 * unexpected body can never put a malformed row in the list.
 */
export async function fetchPlaces(q: string, limit: number, signal?: AbortSignal): Promise<PlaceSuggestion[]> {
  const response = await callApi(`/api/places?${new URLSearchParams({ q, limit: String(limit) })}`, signal, "try again");
  const body = await readResult<{ items?: unknown }>(response);
  return Array.isArray(body.items) ? body.items.filter(isPlaceSuggestion) : [];
}

function isPlaceSuggestion(value: unknown): value is PlaceSuggestion {
  if (typeof value !== "object" || value === null) return false;
  const item = value as Record<string, unknown>;
  return (
    typeof item.label === "string" &&
    typeof item.value === "string" &&
    PLACE_KINDS.some((kind) => kind === item.kind) &&
    typeof item.count === "number" &&
    (item.detail === undefined || typeof item.detail === "string")
  );
}

/** One listing by its identity, scored against `targetBudget` (recency only when it is blank or omitted). */
export async function getListing(
  source: string,
  id: string,
  targetBudget?: string,
  signal?: AbortSignal,
): Promise<ListingDetailResponse> {
  const budget = targetBudget?.trim() ?? "";
  const query = budget === "" ? "" : `?${new URLSearchParams({ targetBudget: budget })}`;
  const url = `/api/listings/${encodeURIComponent(source)}/${encodeURIComponent(id)}${query}`;
  const response = await callApi(url, signal, "reload the page");
  if (response.status === 404) throw new ApiNotFoundError(source, id);
  return readResult<ListingDetailResponse>(response);
}

async function callApi(url: string, signal: AbortSignal | undefined, retry: string): Promise<Response> {
  try {
    return await fetch(url, { signal });
  } catch (error) {
    if (isAbortError(error)) throw error;
    throw new ApiRequestError(
      `Could not reach the listings API. Make sure the backend is running on http://127.0.0.1:8000, then ${retry}.`,
    );
  }
}

async function readResult<T>(response: Response): Promise<T> {
  if (response.status === 400) {
    // Only our API's own 400 carries `details`; a proxy or gateway 400 (often
    // HTML, not JSON) is reported as a request error instead of crashing on parse.
    const body = await readJson<{ details?: unknown }>(response);
    if (body && Array.isArray(body.details)) throw new ApiValidationError(body.details as FieldError[]);
    throw new ApiRequestError("The listings API rejected the request (HTTP 400) without saying why. Try again.", 400);
  }
  if (!response.ok) {
    throw new ApiRequestError(`The listings API returned an unexpected error (HTTP ${response.status}). Try again.`, response.status);
  }
  const body = await readJson<T>(response);
  if (!body) throw new ApiRequestError("The listings API returned an unreadable response. Try again.", response.status);
  return body;
}

/** `response.json()` throws on an empty or non-JSON body; treat that as "no body". */
async function readJson<T>(response: Response): Promise<T | null> {
  try {
    return (await response.json()) as T;
  } catch {
    return null;
  }
}
