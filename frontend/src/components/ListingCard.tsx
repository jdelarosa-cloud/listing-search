import { Link } from "react-router-dom";

import type { ListingResult } from "../api/types";
import { describeFacts, describeReason, describeSources, listingPath } from "../format";
import { CardCarousel } from "./CardCarousel";
import { FitBadge } from "./FitBadge";
import { DealBadge, PriceTag } from "./PriceTag";

interface ListingCardProps {
  listing: ListingResult;
  /** 1-based position in the whole result set, so page 2 of 12 starts at 13. */
  rank: number;
  referenceDate: string;
  /** The parsed target budget the scores used; null when the search had none. */
  targetBudget: number | null;
  /** Query string of the search on screen, carried to the detail page so its back link can restore it. */
  linkSearch: string;
}

/** One home as a card in the List grid: photo carousel on top, then address, price, fit, facts and reason. */
export function ListingCard({ listing, rank, referenceDate, targetBudget, linkSearch }: ListingCardProps) {
  const to = { pathname: listingPath(listing), search: linkSearch };
  const reason = describeReason(listing.price, listing.listedDate, referenceDate, listing.scoreBreakdown.budget === null ? null : targetBudget);
  const sources = describeSources(listing);
  return (
    <article className="listing-card">
      <div className="listing-card__photo">
        <CardCarousel listing={listing} to={to} />
        <span className="listing-card__rank" aria-hidden="true">
          {String(rank).padStart(2, "0")}
        </span>
      </div>
      <div className="listing-card__body">
        <h2 className="listing-card__address">
          <Link className="listing-card__link" to={to}>
            {listing.address}
          </Link>
        </h2>
        <p className="listing-card__place">
          {listing.city}, {listing.state} {listing.zip}
        </p>
        <DealBadge listing={listing} className="listing-card__deal" />
        <div className="listing-card__line">
          <PriceTag listing={listing} className="listing-card__price" />
          <FitBadge score={listing.relevanceScore} breakdown={listing.scoreBreakdown} />
        </div>
        <p className="listing-card__facts">{describeFacts(listing)}</p>
        {sources && <p className="listing-card__sources">{sources}</p>}
        <p className={`listing-card__reason reason--${reason.tone}`}>{reason.text}</p>
      </div>
    </article>
  );
}
