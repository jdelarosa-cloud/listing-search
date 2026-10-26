import { useEffect, useMemo, useRef, useState } from "react";

import type { ListingResult } from "../api/types";
import { distanceMiles, type Coordinates } from "../geo";
import { HomesMap, type RankedHome } from "./HomesMap";
import { MapRow } from "./MapRow";

/** Where "Use my location" stands. Only "located" carries a position. */
export type YourLocation = { status: "idle" | "locating" | "denied" | "unavailable" } | { status: "located"; position: Coordinates };

// GeolocationPositionError.PERMISSION_DENIED, compared as the number so a plain { code } error reads the same.
const PERMISSION_DENIED = 1;
// Distances only need a rough fix, and one up to a minute old saves asking the hardware again.
const POSITION_OPTIONS: PositionOptions = { enableHighAccuracy: false, timeout: 10000, maximumAge: 60000 };

const MESSAGES: Record<YourLocation["status"], string> = {
  idle: "",
  locating: "Finding you…",
  located: "Distances from your location",
  denied: "Location access was declined. Allow it in the browser to see distances.",
  unavailable: "Your browser could not find your location.",
};

// The latest "Use my location" click. Some browsers never call back (a dismissed permission prompt: the timeout only
// starts once access is granted), so the button stays enabled while locating and another click asks again; only the
// latest click's answer counts, and none after Forget. Module-level so a click made after a switch to the List and
// back still supersedes one made before it. A count, never a position.
let latestRequest = 0;

// Browsers only offer geolocation to secure pages. jsdom leaves isSecureContext undefined, so only false counts.
function canLocate(): boolean {
  return typeof navigator.geolocation?.getCurrentPosition === "function" && window.isSecureContext !== false;
}

interface MapViewProps {
  /** In fit order, as the response ranks them. */
  listings: ListingResult[];
  /** Rank of the first listing. */
  firstRank: number;
  linkSearch: string;
  referenceDate: string;
  /** The parsed target budget the scores used; null when the search had none. */
  targetBudget: number | null;
  /** A newer search is loading: the homes stay, the panel dimmed, until it replaces them. */
  busy: boolean;
  /**
   * Held by the search page rather than here, so it outlives this view (a new search with no homes, a switch to the
   * List) but not the search page. Never written to the URL, a request or storage.
   */
  location: YourLocation;
  onLocationChange: (location: YourLocation) => void;
}

/** The homes on a map beside a panel listing the same homes; on request, the user's position and the distance to each. */
export function MapView({ listings, firstRank, linkSearch, referenceDate, targetBudget, busy, location, onLocationChange }: MapViewProps) {
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const rows = useRef(new Map<string, HTMLLIElement>());
  const locateButton = useRef<HTMLButtonElement>(null);
  const supported = canLocate();
  const you = location.status === "located" ? location.position : null;

  // A new search can drop the selected home; the selection goes with it rather than coming back if the home does.
  if (selectedKey !== null && !listings.some((listing) => listing.key === selectedKey)) setSelectedKey(null);

  const homes = useMemo<RankedHome[]>(() => listings.map((listing, index) => ({ listing, rank: firstRank + index })), [listings, firstRank]);
  const distances = useMemo(() => (you === null ? null : new Map(listings.map((listing) => [listing.key, distanceMiles(you, listing)]))), [listings, you]);
  const ordered = useMemo(() => (distances === null ? homes : [...homes].sort((a, b) => distances.get(a.listing.key)! - distances.get(b.listing.key)!)), [homes, distances]);

  function locate() {
    const request = ++latestRequest;
    const answer = (next: YourLocation) => {
      if (request === latestRequest) onLocationChange(next);
    };
    onLocationChange({ status: "locating" });
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => answer({ status: "located", position: { latitude: coords.latitude, longitude: coords.longitude } }),
      (error) => answer({ status: error.code === PERMISSION_DENIED ? "denied" : "unavailable" }),
      POSITION_OPTIONS,
    );
  }

  function forget() {
    latestRequest++;
    onLocationChange({ status: "idle" });
    // "Forget" goes away with the position; keep the keyboard where the control is.
    locateButton.current?.focus();
  }

  function toggle(key: string) {
    setSelectedKey((current) => (current === key ? null : key));
  }

  // The row's opened height is what gets scrolled to, so this runs after the mini view has rendered. A row taller than
  // the panel scrolls the panel alone to its top (scrollIntoView would move the window too), so the header and photo
  // show first.
  function scrollRowIntoView(key: string) {
    const row = rows.current.get(key);
    if (!row) return;
    const panel = row.closest<HTMLElement>(".map-view__panel");
    const calm = typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const behavior = calm ? "auto" : "smooth";
    if (panel !== null && row.offsetHeight > panel.clientHeight) {
      const top = panel.scrollTop + row.getBoundingClientRect().top - panel.getBoundingClientRect().top;
      panel.scrollTo?.({ top, behavior });
      return;
    }
    row.scrollIntoView?.({ block: "nearest", behavior });
  }

  useEffect(() => {
    if (selectedKey !== null) scrollRowIntoView(selectedKey);
    // Runs on a change of selection only; the function reads refs and the window, not props.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedKey]);

  // A marker click on the home that is already open changes nothing, so the effect would not scroll its row back.
  function selectFromMap(key: string) {
    setSelectedKey(key);
    if (key === selectedKey) scrollRowIntoView(key);
  }

  return (
    <div className="map-view">
      <div className="map-view__map">
        <HomesMap homes={homes} selectedKey={selectedKey} onSelect={selectFromMap} you={you} distances={distances} linkSearch={linkSearch} />
      </div>
      <div className="map-view__panel">
        <div className="map-locate">
          <button ref={locateButton} type="button" className="button button--pill" disabled={!supported} onClick={locate}>
            Use my location
          </button>
          <p className="map-locate__status" role="status">
            {supported ? MESSAGES[location.status] : MESSAGES.unavailable}
          </p>
          {you && (
            <button type="button" className="text-button map-locate__forget" onClick={forget}>
              Forget
            </button>
          )}
        </div>
        <h3 className="map-view__order">{you ? "Nearest first" : "By fit"}</h3>
        <ul className={busy ? "map-view__list map-view__list--busy" : "map-view__list"} aria-label="Homes on the map">
          {ordered.map(({ listing, rank }) => (
            <li
              key={listing.key}
              ref={(node) => {
                if (node) rows.current.set(listing.key, node);
                return () => {
                  rows.current.delete(listing.key);
                };
              }}
            >
              <MapRow
                listing={listing}
                rank={rank}
                distance={distances?.get(listing.key) ?? null}
                selected={listing.key === selectedKey}
                referenceDate={referenceDate}
                targetBudget={targetBudget}
                linkSearch={linkSearch}
                onToggle={() => toggle(listing.key)}
              />
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
