import { useEffect, useState } from "react";

import { ApiNotFoundError, ApiValidationError, getListing, isAbortError } from "../api/listingsClient";
import type { ListingDetailResponse } from "../api/types";
import type { SearchError } from "./useListingSearch";

export type ListingDetailState =
  | { status: "loading" }
  | { status: "success"; listing: ListingDetailResponse }
  | { status: "not-found" }
  | { status: "error"; error: SearchError };

/** Fetches one listing; a newer request (or unmounting) aborts and ignores the older one. */
export function useListingDetail(source: string, id: string, targetBudget: string): ListingDetailState {
  const [state, setState] = useState<ListingDetailState>({ status: "loading" });

  useEffect(() => {
    const controller = new AbortController();
    setState({ status: "loading" });

    getListing(source, id, targetBudget, controller.signal).then(
      (listing) => {
        if (!controller.signal.aborted) setState({ status: "success", listing });
      },
      (err: unknown) => {
        if (controller.signal.aborted || isAbortError(err)) return;
        if (err instanceof ApiNotFoundError) setState({ status: "not-found" });
        else if (err instanceof ApiValidationError) setState({ status: "error", error: { kind: "validation", details: err.details } });
        else setState({ status: "error", error: { kind: "request", message: err instanceof Error ? err.message : "Unexpected error." } });
      },
    );

    return () => controller.abort();
  }, [source, id, targetBudget]);

  return state;
}
