import { Link } from "react-router-dom";

import type { ListingResult } from "../api/types";
import { describeFacts, describeReason, describeSources, listingPath } from "../format";
import { FitBadge } from "./FitBadge";
import { ListingPhoto, StatusRibbon } from "./ListingPhoto";
import { DealBadge, PriceTag } from "./PriceTag";

interface ListingRowProps {
  listing: ListingResult;
  /** 1-based position in the whole result set, so page 2 of 12 starts at 13. */
  rank: number;
  /** The date recency was measured from; the reason line counts days back from it. */
  referenceDate: string;
  /** The parsed target budget the scores used; null when the search had none. */
  targetBudget: number | null;
  /** Query string of the search on screen, carried to the detail page so its back link can restore it. */
  linkSearch: string;
}

/** One home as a compact row in the List: a static first photo instead of the card's carousel. */
export function ListingRow({ listing, rank, referenceDate, targetBudget, linkSearch }: ListingRowProps) {
  const to = { pathname: listingPath(listing), search: linkSearch };
  const reason = describeReason(listing.price, listing.listedDate, referenceDate, listing.scoreBreakdown.budget === null ? null : targetBudget);
  const sources = describeSources(listing);
  return (
    <article className="listing-row">
      <span className="listing-row__no" aria-hidden="true">
        {String(rank).padStart(2, "0")}
      </span>
      {/* The address link is the row's accessible link; this one makes the thumbnail a real link too, without a second tab stop. */}
      <Link to={to} tabIndex={-1} aria-hidden="true" draggable={false} className="listing-row__thumb">
        <ListingPhoto photo={listing.photos[0]} listing={listing} />
        <StatusRibbon status={listing.status} />
      </Link>
      <div className="listing-row__head">
        <h2 className="listing-row__address">
          <Link className="listing-row__link" to={to}>
            {listing.address}
          </Link>
        </h2>
        <p className="listing-row__place">
          {listing.city}, {listing.state} {listing.zip}
        </p>
        {sources && <p className="listing-row__sources">{sources}</p>}
        <DealBadge listing={listing} className="listing-row__deal" />
      </div>
      <p className="listing-row__facts">{describeFacts(listing)}</p>
      <PriceTag listing={listing} className="listing-row__price" />
      <div className="listing-row__fit">
        <FitBadge score={listing.relevanceScore} breakdown={listing.scoreBreakdown} />
      </div>
      <p className={`listing-row__reason reason--${reason.tone}`}>{reason.text}</p>
    </article>
  );
}
