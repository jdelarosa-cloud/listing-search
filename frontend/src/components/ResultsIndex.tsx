import type { ListingResult } from "../api/types";
import type { LayoutMode } from "../searchState";
import { ListingCard } from "./ListingCard";
import { ListingRow } from "./ListingRow";

interface ResultsIndexProps {
  listings: ListingResult[];
  layout: LayoutMode;
  /** Rank of the first listing on this page. */
  firstRank: number;
  referenceDate: string;
  targetBudget: number | null;
  linkSearch: string;
  /** A newer search is loading: the homes stay, dimmed, until it replaces them. */
  busy: boolean;
}

/** The results as a ranked grid of cards, or as compact rows. */
export function ResultsIndex({ listings, layout, firstRank, referenceDate, targetBudget, linkSearch, busy }: ResultsIndexProps) {
  const base = layout === "grid" ? "card-grid" : "index-list";
  return (
    <ul className={busy ? `${base} ${base}--busy` : base} aria-label="Listings">
      {listings.map((listing, index) => {
        const props = { listing, rank: firstRank + index, referenceDate, targetBudget, linkSearch };
        return layout === "grid" ? (
          <li key={listing.key} className="card-grid__item">
            <ListingCard {...props} />
          </li>
        ) : (
          <li key={listing.key} className="index-list__item">
            <ListingRow {...props} />
          </li>
        );
      })}
    </ul>
  );
}
