import type { FieldError, SearchFormValues, SearchRequest, SearchResponse } from "./types";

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

const TEXT_FIELDS: Array<keyof SearchFormValues> = [
  "minPrice",
  "maxPrice",
  "minBedrooms",
  "city",
  "keyword",
  "targetBudget",
  "pageSize",
];

/** Blank inputs are left out entirely so the API treats them as "no filter". */
export function buildQueryString(request: SearchRequest): string {
  const params = new URLSearchParams();
  for (const field of TEXT_FIELDS) {
    const value = request[field].trim();
    if (value !== "") params.set(field, value);
  }
  params.set("page", String(request.page));
  return params.toString();
}

export function isAbortError(error: unknown): boolean {
  return typeof error === "object" && error !== null && (error as { name?: unknown }).name === "AbortError";
}

export async function searchListings(request: SearchRequest, signal?: AbortSignal): Promise<SearchResponse> {
  let response: Response;
  try {
    response = await fetch(`/api/listings?${buildQueryString(request)}`, { signal });
  } catch (error) {
    if (isAbortError(error)) throw error;
    throw new ApiRequestError(
      "Could not reach the listings API. Make sure the backend is running on http://127.0.0.1:8000, then search again.",
    );
  }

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
  const body = await readJson<SearchResponse>(response);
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
