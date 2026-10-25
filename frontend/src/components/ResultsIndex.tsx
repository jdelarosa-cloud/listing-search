import type { ListingResult } from "../api/types";
import { ListingRow } from "./ListingRow";

interface ResultsIndexProps {
  listings: ListingResult[];
  /** Rank of the first listing on this page. */
  firstRank: number;
  referenceDate: string;
  targetBudget: number | null;
  linkSearch: string;
  /** A newer search is loading: the rows stay, dimmed, until it replaces them. */
  busy: boolean;
}

/** The results as an editorial index: one home per row, ranked. */
export function ResultsIndex({ listings, firstRank, referenceDate, targetBudget, linkSearch, busy }: ResultsIndexProps) {
  return (
    <ul className={busy ? "index-list index-list--busy" : "index-list"} aria-label="Listings">
      {listings.map((listing, index) => (
        <li key={listing.key} className="index-list__item">
          <ListingRow listing={listing} rank={firstRank + index} referenceDate={referenceDate} targetBudget={targetBudget} linkSearch={linkSearch} />
        </li>
      ))}
    </ul>
  );
}
