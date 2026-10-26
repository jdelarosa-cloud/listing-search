import { useEffect, useState } from "react";

import { fetchPlaces, isAbortError } from "../api/listingsClient";
import type { PlaceSuggestion } from "../api/types";

export const PLACE_DEBOUNCE_MS = 150;
export const PLACE_LIMIT = 8;

/**
 * Suggestions for `query` while `enabled`. Asks after PLACE_DEBOUNCE_MS without a change, aborts the request in
 * flight when the query changes or the blank loses its right to be open, and ignores any answer that arrives for a
 * query that is no longer current. A failed request just means no suggestions: typing must never raise an alert.
 */
export function usePlaceSuggestions(query: string, enabled: boolean): PlaceSuggestion[] {
  const [suggestions, setSuggestions] = useState<PlaceSuggestion[]>([]);

  useEffect(() => {
    if (!enabled || query === "") {
      setSuggestions((previous) => (previous.length === 0 ? previous : []));
      return;
    }
    const controller = new AbortController();
    let current = true;
    const timer = setTimeout(() => {
      fetchPlaces(query, PLACE_LIMIT, controller.signal)
        .then((items) => {
          if (current) setSuggestions(items.slice(0, PLACE_LIMIT));
        })
        .catch((error: unknown) => {
          if (current && !isAbortError(error)) setSuggestions([]);
        });
    }, PLACE_DEBOUNCE_MS);
    return () => {
      current = false;
      clearTimeout(timer);
      controller.abort();
    };
  }, [query, enabled]);

  return suggestions;
}
