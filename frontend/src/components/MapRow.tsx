import { Link } from "react-router-dom";

import type { ListingResult } from "../api/types";
import { formatPercent, formatPrice, listingPath } from "../format";
import { formatMiles } from "../geo";
import { FitBadge } from "./FitBadge";
import { ListingPhoto } from "./ListingPhoto";

interface MapRowProps {
  listing: ListingResult;
  /** 1-based fit rank; the same number the marker's tooltip shows. */
  rank: number;
  /** Miles from the user once they asked to be located; null until then. */
  distance: number | null;
  selected: boolean;
  /** Query string of the search on screen, carried to the detail page so its back link can restore it. */
  linkSearch: string;
  onSelect: () => void;
}

/**
 * One home in the Map's side panel. The row is a button that selects the home on the map; the link beside it opens
 * the listing, so the keyboard path to a home never needs the map.
 */
export function MapRow({ listing, rank, distance, selected, linkSearch, onSelect }: MapRowProps) {
  const place = `${listing.city}, ${listing.state}`;
  // Spelled out because the row's parts are separate boxes: read from its content, the name would run them together.
  const name = [listing.address, place, formatPrice(listing.price), `${formatPercent(listing.relevanceScore)} fit`, ...(distance === null ? [] : [formatMiles(distance)])].join(", ");
  return (
    <div className={selected ? "map-row map-row--selected" : "map-row"}>
      <button type="button" className="map-row__select" aria-label={name} aria-current={selected ? "true" : undefined} onClick={onSelect}>
        <span className="map-row__no" aria-hidden="true">
          {String(rank).padStart(2, "0")}
        </span>
        <span className="map-row__thumb" aria-hidden="true">
          <ListingPhoto photo={listing.photos[0]} listing={listing} />
        </span>
        <span className="map-row__head">
          <span className="map-row__address">{listing.address}</span>
          <span className="map-row__place">{place}</span>
        </span>
        <span className="map-row__price">{formatPrice(listing.price)}</span>
        <span className="map-row__fit">
          <FitBadge score={listing.relevanceScore} breakdown={listing.scoreBreakdown} />
        </span>
        {distance !== null && <span className="map-row__distance">{formatMiles(distance)}</span>}
      </button>
      <Link className="map-row__open" to={{ pathname: listingPath(listing), search: linkSearch }}>
        Open home →<span className="visually-hidden"> {listing.address}</span>
      </Link>
    </div>
  );
}
