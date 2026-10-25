import { Link } from "react-router-dom";

import type { ListingResult } from "../api/types";
import { describeFacts, describeReason, formatPrice, listingPath } from "../format";
import { CardCarousel } from "./CardCarousel";
import { FitBadge } from "./FitBadge";

interface ListingRowProps {
  listing: ListingResult;
  /** 1-based position in the whole result set, so page 2 of 10 starts at 11. */
  rank: number;
  /** The date recency was measured from; the reason line counts days back from it. */
  referenceDate: string;
  /** The parsed target budget the scores used; null when the search had none. */
  targetBudget: number | null;
  /** Query string of the search on screen, carried to the detail page so its back link can restore it. */
  linkSearch: string;
}

export function ListingRow({ listing, rank, referenceDate, targetBudget, linkSearch }: ListingRowProps) {
  const to = { pathname: listingPath(listing), search: linkSearch };
  const reason = describeReason(listing.price, listing.listedDate, referenceDate, listing.scoreBreakdown.budget === null ? null : targetBudget);
  return (
    <article className="listing-row">
      <span className="listing-row__no" aria-hidden="true">
        {String(rank).padStart(2, "0")}
      </span>
      <CardCarousel listing={listing} to={to} />
      <div className="listing-row__main">
        <h2 className="listing-row__address">
          <Link className="listing-row__link" to={to}>
            {listing.address}
          </Link>
        </h2>
        <p className="listing-row__place">
          {listing.city}, {listing.state} {listing.zip}
        </p>
        <p className="listing-row__facts">{describeFacts(listing)}</p>
      </div>
      <div className="listing-row__side">
        <p className="listing-row__price">{formatPrice(listing.price)}</p>
        <FitBadge score={listing.relevanceScore} breakdown={listing.scoreBreakdown} />
        <p className={`listing-row__reason listing-row__reason--${reason.tone}`}>{reason.text}</p>
      </div>
    </article>
  );
}
