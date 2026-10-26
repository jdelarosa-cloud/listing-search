import { Link } from "react-router-dom";

import type { ListingResult } from "../api/types";
import { describeFacts, describeReason, describeSources, formatDate, formatStatus, listingPath } from "../format";
import { formatMiles } from "../geo";
import { CardCarousel } from "./CardCarousel";
import { FitBadge } from "./FitBadge";
import { DealBadge } from "./PriceTag";

interface MapRowDetailsProps {
  id: string;
  listing: ListingResult;
  /** Miles from the user once they asked to be located; null until then. */
  distance: number | null;
  referenceDate: string;
  /** The parsed target budget the scores used; null when the search had none. */
  targetBudget: number | null;
  linkSearch: string;
}

/**
 * The selected home opened in place in the Map's panel: enough to decide whether to open the listing page, which
 * holds the rest. Computes the reason line as the List card does so a home reads the same in both views.
 */
export function MapRowDetails({ id, listing, distance, referenceDate, targetBudget, linkSearch }: MapRowDetailsProps) {
  const to = { pathname: listingPath(listing), search: linkSearch };
  const reason = describeReason(listing.price, listing.listedDate, referenceDate, listing.scoreBreakdown.budget === null ? null : targetBudget);
  const sources = describeSources(listing);
  return (
    <section id={id} className="map-details" aria-label={`Details for ${listing.address}`}
      // The results region is polite; the row button's aria-expanded announces the opening, and reading the whole mini view too would be noise.
      aria-live="off"
    >
      <CardCarousel key={listing.key} listing={listing} to={to} />
      <p className="map-details__facts">{describeFacts(listing)}</p>
      <DealBadge listing={listing} className="map-details__deal" />
      {sources && <p className="map-details__sources">{sources}</p>}
      <div className="map-details__fit">
        <FitBadge score={listing.relevanceScore} breakdown={listing.scoreBreakdown} />
        <p className={`map-details__reason reason--${reason.tone}`}>{reason.text}</p>
      </div>
      <dl className="map-details__items">
        <div className="map-details__item">
          <dt>Status</dt>
          <dd>{formatStatus(listing.status)}</dd>
        </div>
        <div className="map-details__item">
          <dt>Listed</dt>
          <dd>{formatDate(listing.listedDate)}</dd>
        </div>
        {distance !== null && (
          <div className="map-details__item">
            <dt>From you</dt>
            <dd>{formatMiles(distance)}</dd>
          </div>
        )}
      </dl>
      {listing.description && <p className="map-details__description">{listing.description}</p>}
      <Link className="button button--pill map-details__open" to={to}>
        Open home →<span className="visually-hidden"> {listing.address}</span>
      </Link>
    </section>
  );
}
