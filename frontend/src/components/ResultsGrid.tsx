import type { CSSProperties } from "react";

import type { ListingResult } from "../api/types";
import { ListingCard } from "./ListingCard";

// Past this many cards the fade-up stops staggering further, so a 50-per-page
// result does not take seconds to finish appearing.
const MAX_STAGGER_STEPS = 9;

interface ResultsGridProps {
  listings: ListingResult[];
  linkSearch: string;
  /** A newer search is loading: the cards stay, dimmed, until it replaces them. */
  busy: boolean;
}

export function ResultsGrid({ listings, linkSearch, busy }: ResultsGridProps) {
  return (
    <ul className={busy ? "results-grid results-grid--busy" : "results-grid"} aria-label="Listings">
      {listings.map((listing, index) => (
        <li
          key={listing.key}
          className="results-grid__item"
          style={{ "--stagger": Math.min(index, MAX_STAGGER_STEPS) } as CSSProperties}
        >
          <ListingCard listing={listing} linkSearch={linkSearch} />
        </li>
      ))}
    </ul>
  );
}
