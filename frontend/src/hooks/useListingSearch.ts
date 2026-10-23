import { useCallback, useEffect, useRef, useState } from "react";

import { ApiValidationError, isAbortError, searchListings } from "../api/listingsClient";
import type { FieldError, SearchRequest, SearchResponse } from "../api/types";

export type SearchStatus = "idle" | "loading" | "success" | "error";

export type SearchError =
  | { kind: "validation"; details: FieldError[] }
  | { kind: "request"; message: string };

export interface ListingSearchState {
  status: SearchStatus;
  /** The last successful response. A later failed request does not clear it,
   *  so a typo in one field never wipes the results the user was looking at. */
  data: SearchResponse | null;
  /** The request that produced `data`. Paging re-uses its filters, which are
   *  not necessarily those of the most recent (possibly rejected) search. */
  dataRequest: SearchRequest | null;
  error: SearchError | null;
  search: (request: SearchRequest) => void;
  reset: () => void;
}

/**
 * Owns the request lifecycle. Only the most recent request may update state:
 * older in-flight requests are aborted, and if one still resolves (e.g. the
 * mock in tests, or a fetch that cannot be cancelled) its result is ignored.
 */
export function useListingSearch(): ListingSearchState {
  const [status, setStatus] = useState<SearchStatus>("idle");
  const [data, setData] = useState<SearchResponse | null>(null);
  const [dataRequest, setDataRequest] = useState<SearchRequest | null>(null);
  const [error, setError] = useState<SearchError | null>(null);

  const latestRequestId = useRef(0);
  const controller = useRef<AbortController | null>(null);

  const search = useCallback((request: SearchRequest) => {
    controller.current?.abort();
    const abort = new AbortController();
    controller.current = abort;
    const requestId = ++latestRequestId.current;

    setStatus("loading");
    setError(null);

    searchListings(request, abort.signal).then(
      (result) => {
        if (requestId !== latestRequestId.current) return; // stale
        setData(result);
        setDataRequest(request);
        setStatus("success");
      },
      (err: unknown) => {
        if (requestId !== latestRequestId.current || isAbortError(err)) return; // stale or cancelled
        // `data` is deliberately left alone: it is still the last good result.
        setError(
          err instanceof ApiValidationError
            ? { kind: "validation", details: err.details }
            : { kind: "request", message: err instanceof Error ? err.message : "Unexpected error." },
        );
        setStatus("error");
      },
    );
  }, []);

  const reset = useCallback(() => {
    controller.current?.abort();
    latestRequestId.current += 1;
    setStatus("idle");
    setData(null);
    setDataRequest(null);
    setError(null);
  }, []);

  // Cancel whatever is in flight if the component unmounts.
  useEffect(() => () => controller.current?.abort(), []);

  return { status, data, dataRequest, error, search, reset };
}
