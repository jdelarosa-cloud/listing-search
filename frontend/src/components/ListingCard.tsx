import { useRef } from "react";
import { Link } from "react-router-dom";

import type { ListingResult } from "../api/types";
import { formatNumber, formatPrice, formatPricePerSqft, formatStatus, listingPath, plural } from "../format";
import { CardCarousel } from "./CardCarousel";
import { MatchBadge } from "./MatchBadge";

interface ListingCardProps {
  listing: ListingResult;
  /** Query string of the search on screen, carried to the detail page so its back link can restore it. */
  linkSearch: string;
}

export function ListingCard({ listing, linkSearch }: ListingCardProps) {
  const perSqft = formatPricePerSqft(listing.price, listing.sqft);
  const linkRef = useRef<HTMLAnchorElement>(null);
  return (
    <article className="listing-card">
      {/* The photo sits above the link's stretched ::after so its buttons work; it hands plain clicks to the link, modifier keys included. */}
      <CardCarousel
        listing={listing}
        onOpen={(event) =>
          linkRef.current?.dispatchEvent(
            new MouseEvent("click", {
              bubbles: true,
              cancelable: true,
              button: event.button,
              ctrlKey: event.ctrlKey,
              metaKey: event.metaKey,
              shiftKey: event.shiftKey,
              altKey: event.altKey,
            }),
          )
        }
      />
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
        <h2 className="listing-card__address">
          <Link ref={linkRef} className="listing-card__link" to={{ pathname: listingPath(listing), search: linkSearch }}>
            {listing.address}
          </Link>
        </h2>
        <div className="listing-card__row">
          <p className="listing-card__place">
            {listing.city}, {listing.state} {listing.zip}
          </p>
          <span className="status-chip">{formatStatus(listing.status)}</span>
        </div>
      </div>
    </article>
  );
}
