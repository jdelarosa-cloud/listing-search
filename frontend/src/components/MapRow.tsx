import { useRef, type KeyboardEvent } from "react";
import { Link } from "react-router-dom";

import type { ListingResult } from "../api/types";
import { formatPercent, formatPrice, listingPath, priceCut } from "../format";
import { formatMiles } from "../geo";
import { FitBadge } from "./FitBadge";
import { ListingPhoto } from "./ListingPhoto";
import { MapRowDetails } from "./MapRowDetails";
import { DealBadge, PriceTag } from "./PriceTag";

interface MapRowProps {
  listing: ListingResult;
  /** 1-based fit rank; the same number the marker's tooltip shows. */
  rank: number;
  /** Miles from the user once they asked to be located; null until then. */
  distance: number | null;
  /** Selected and opened into the mini view: the two are one state in the Map. */
  selected: boolean;
  referenceDate: string;
  targetBudget: number | null;
  /** Query string of the search on screen, carried to the detail page so its back link can restore it. */
  linkSearch: string;
  /** The header toggles: opens a closed row, closes the open one. */
  onToggle: () => void;
}

/**
 * One home in the Map's side panel, an accordion item: the header button selects the home on the map and opens it
 * into the mini view below; pressing it again, or Escape inside the row, closes it. The links open the listing, so the
 * keyboard path to a home never needs the map.
 */
export function MapRow({ listing, rank, distance, selected, referenceDate, targetBudget, linkSearch, onToggle }: MapRowProps) {
  const header = useRef<HTMLButtonElement>(null);
  const detailsId = `map-details-${listing.key.replace(/[^A-Za-z0-9_-]/g, "_")}`;
  function closeOnEscape(event: KeyboardEvent) {
    if (event.key !== "Escape" || !selected) return;
    onToggle();
    header.current?.focus();
  }
  const place = `${listing.city}, ${listing.state}`;
  const cut = priceCut(listing);
  // Spelled out because the row's parts are separate boxes: read from its content, the name would run them together.
  const name = [
    listing.address,
    place,
    formatPrice(listing.price),
    ...(cut === null ? [] : [`price cut ${formatPrice(cut.off)} from ${formatPrice(cut.was)}`]),
    `${formatPercent(listing.relevanceScore)} fit`,
    ...(distance === null ? [] : [formatMiles(distance)]),
  ].join(", ");
  return (
    <div className={selected ? "map-row map-row--selected" : "map-row"} onKeyDown={closeOnEscape}>
      <button
        ref={header}
        type="button"
        className="map-row__select"
        aria-label={name}
        aria-current={selected ? "true" : undefined}
        aria-expanded={selected}
        aria-controls={selected ? detailsId : undefined}
        onClick={onToggle}
      >
        <span className="map-row__no" aria-hidden="true">
          {String(rank).padStart(2, "0")}
        </span>
        <span className="map-row__thumb" aria-hidden="true">
          <ListingPhoto photo={listing.photos[0]} listing={listing} />
        </span>
        <span className="map-row__head">
          <span className="map-row__address">{listing.address}</span>
          <span className="map-row__place">{place}</span>
          <DealBadge listing={listing} className="map-row__deal" as="span" />
        </span>
        <PriceTag listing={listing} className="map-row__price" as="span" />
        <span className="map-row__fit">
          <FitBadge score={listing.relevanceScore} breakdown={listing.scoreBreakdown} />
        </span>
        {distance !== null && <span className="map-row__distance">{formatMiles(distance)}</span>}
      </button>
      {selected ? (
        <MapRowDetails id={detailsId} listing={listing} distance={distance} referenceDate={referenceDate} targetBudget={targetBudget} linkSearch={linkSearch} />
      ) : (
        // aria-live="off": coming back when the row closes, it is not news for the results' polite live region.
        <Link className="map-row__open" to={{ pathname: listingPath(listing), search: linkSearch }} aria-live="off">
          Open home →<span className="visually-hidden"> {listing.address}</span>
        </Link>
      )}
    </div>
  );
}
