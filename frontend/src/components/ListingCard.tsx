import { Link } from "react-router-dom";

import type { ListingResult } from "../api/types";
import { formatNumber, formatPrice, formatPricePerSqft, formatStatus, listingPath, plural } from "../format";
import { ListingPhoto, StatusRibbon } from "./ListingPhoto";
import { MatchBadge } from "./MatchBadge";

interface ListingCardProps {
  listing: ListingResult;
  /** Query string of the search on screen, carried to the detail page so its back link can restore it. */
  linkSearch: string;
}

export function ListingCard({ listing, linkSearch }: ListingCardProps) {
  const perSqft = formatPricePerSqft(listing.price, listing.sqft);
  return (
    <Link className="listing-card" to={{ pathname: listingPath(listing), search: linkSearch }}>
      <div className="listing-card__media">
        <ListingPhoto photo={listing.photos[0]} listing={listing} />
        <StatusRibbon status={listing.status} />
      </div>
      <div className="listing-card__body">
        <div className="listing-card__row">
          <p className="listing-card__price">{formatPrice(listing.price)}</p>
          <MatchBadge score={listing.relevanceScore} breakdown={listing.scoreBreakdown} />
        </div>
        <p className="listing-card__facts">
          <span>{plural(listing.bedrooms, "bed", "beds")}</span>
          <span>{plural(listing.bathrooms, "bath", "baths")}</span>
          <span>{formatNumber(listing.sqft)} sq ft</span>
          {perSqft && <span>{perSqft}</span>}
        </p>
        <h2 className="listing-card__address">{listing.address}</h2>
        <div className="listing-card__row">
          <p className="listing-card__place">
            {listing.city}, {listing.state} {listing.zip}
          </p>
          <span className="status-chip">{formatStatus(listing.status)}</span>
        </div>
      </div>
    </Link>
  );
}
