import type { PointerEvent as ReactPointerEvent } from "react";
import { Link } from "react-router-dom";

import type { ListingResult } from "../api/types";
import { describeFacts, describeReason, formatPrice, listingPath } from "../format";
import { useSwipe } from "../hooks/useCarousel";
import { CardCarousel } from "./CardCarousel";
import { FitBadge } from "./FitBadge";

interface FocusCardProps {
  listing: ListingResult;
  /** 1-based position among the homes plotted. */
  position: number;
  count: number;
  referenceDate: string;
  targetBudget: number | null;
  linkSearch: string;
  /** Swiping the card (outside its photo) moves to the next or previous home by rank. */
  onStep: (direction: 1 | -1) => void;
}

/** The selected home, beside (or under) the field. */
export function FocusCard({ listing, position, count, referenceDate, targetBudget, linkSearch, onStep }: FocusCardProps) {
  const to = { pathname: listingPath(listing), search: linkSearch };
  const reason = describeReason(listing.price, listing.listedDate, referenceDate, listing.scoreBreakdown.budget === null ? null : targetBudget);
  const swipe = useSwipe(
    () => onStep(1),
    () => onStep(-1),
  );
  const outsidePhoto = (event: ReactPointerEvent) => !(event.target as Element).closest(".card-carousel");

  return (
    <section
      className="focus-card"
      aria-label="Selected home"
      // The field's own controls announce each selection; the card repeating it would be noise.
      aria-live="off"
      onPointerDown={(event) => outsidePhoto(event) && swipe.onPointerDown(event)}
      onPointerUp={swipe.onPointerUp}
      onPointerCancel={swipe.onPointerCancel}
    >
      <CardCarousel key={listing.key} listing={listing} to={to} />
      <div className="focus-card__body">
        <p className="focus-card__count">
          {String(position).padStart(2, "0")} of {String(count).padStart(2, "0")}
          <span className="focus-card__hint"> · swipe for the next home</span>
        </p>
        <h3 className="focus-card__address">{listing.address}</h3>
        <p className="focus-card__place">
          {listing.city}, {listing.state} {listing.zip}
        </p>
        <p className="focus-card__price">{formatPrice(listing.price)}</p>
        <p className="focus-card__facts">{describeFacts(listing)}</p>
        <FitBadge score={listing.relevanceScore} breakdown={listing.scoreBreakdown} />
        <p className={`focus-card__reason listing-row__reason--${reason.tone}`}>{reason.text}</p>
        <Link className="button button--pill focus-card__open" to={to}>
          Open home →
        </Link>
      </div>
    </section>
  );
}
