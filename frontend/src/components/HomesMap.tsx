import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";

import type { ListingResult } from "../api/types";
import { formatPercent, formatPrice, listingPath, priceCut } from "../format";
import { formatMiles, type Coordinates } from "../geo";

export interface RankedHome {
  listing: ListingResult;
  /** 1-based fit rank, as the panel numbers the same home. */
  rank: number;
}

export interface HomesMapProps {
  /** In fit order. */
  homes: RankedHome[];
  selectedKey: string | null;
  onSelect: (key: string) => void;
  /** The user's position, only once they asked to be located. */
  you: Coordinates | null;
  /** Miles from `you` to each home, by listing key; null until located. */
  distances?: ReadonlyMap<string, number> | null;
  /** Query string of the search on screen, carried to the listing so its back link can restore it. */
  linkSearch: string;
}

const TILE_URL = "https://tile.openstreetmap.org/{z}/{x}/{y}.png";
const ATTRIBUTION = '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';
const INK = "#14161A";
const SIGNAL = "#FF5A36";
const RADIUS = 7;
const SELECTED_RADIUS = 10;
const FIT_PADDING: L.PointTuple = [32, 32];
// One home, or the user right beside one, would otherwise fit at street level.
const FIT_MAX_ZOOM = 15;
// Nothing to fit (a kept page with no homes on it): the continental US rather than no view at all.
const EMPTY_CENTER: L.LatLngTuple = [39.8, -98.6];
const EMPTY_ZOOM = 4;

function markerStyle(selected: boolean): L.PathOptions {
  return { color: INK, weight: 1, fillColor: selected ? INK : SIGNAL, fillOpacity: 1 };
}

// Addresses come from the listing feeds, and Leaflet reads a string tooltip or popup as HTML, so these are built
// as elements with textContent.
function element<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

/** The red "$2,000 off" pill of a price cut (PriceTag.tsx's DealBadge, built outside React for Leaflet). */
function dealPill(off: number): HTMLElement {
  return element("span", "deal__pill", `${formatPrice(off)} off`);
}

function tooltipContent({ listing, rank }: RankedHome): HTMLElement {
  const tooltip = element("span", "home-tooltip", `${String(rank).padStart(2, "0")} · ${listing.address}`);
  const cut = priceCut(listing);
  if (cut !== null) tooltip.append(" ", dealPill(cut.off));
  return tooltip;
}

function popupContent({ listing }: RankedHome, distance: number | undefined, href: string, open: (href: string) => void): HTMLElement {
  const cut = priceCut(listing);
  // "$450,000 was ~~$452,000~~ · 68% fit · 2.1 mi", the old price only after a cut.
  const facts = element("p", "home-popup__facts", formatPrice(listing.price));
  if (cut !== null) {
    const was = element("span", "price-was", "was ");
    was.append(element("s", "", formatPrice(cut.was)));
    facts.append(" ", was);
  }
  const rest = [`${formatPercent(listing.relevanceScore)} fit`];
  if (distance !== undefined) rest.push(formatMiles(distance));
  facts.append(` · ${rest.join(" · ")}`);
  const link = element("a", "home-popup__open", "Open home →");
  link.setAttribute("href", href);
  // The popup lives outside React, so its link is a plain anchor: a plain click navigates in the app, a modified
  // click (new tab, new window) is left to the browser.
  link.addEventListener("click", (event) => {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    open(href);
  });
  const box = element("div", "home-popup");
  box.append(
    element("p", "home-popup__address", listing.address),
    element("p", "home-popup__place", `${listing.city}, ${listing.state} ${listing.zip}`),
  );
  if (cut !== null) {
    const deal = element("p", "deal home-popup__deal");
    deal.append(dealPill(cut.off), " ", element("span", "deal__label", "Price cut"));
    box.append(deal);
  }
  box.append(facts, link);
  return box;
}

/**
 * The homes on an OpenStreetMap map (Leaflet), and the user's own dot once they asked for it. The only module that
 * imports Leaflet. Homes are circle markers and the user is a div icon: Leaflet's default marker icon points at
 * PNGs that Vite does not bundle.
 */
export function HomesMap({ homes, selectedKey, onSelect, you, distances = null, linkSearch }: HomesMapProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const markersRef = useRef(new Map<string, L.CircleMarker>());
  const [failed, setFailed] = useState(false);
  const navigate = useNavigate();
  // Leaflet keeps the handlers it is given; these let them reach the latest props without rebuilding the markers.
  const onSelectRef = useRef(onSelect);
  const navigateRef = useRef(navigate);
  useEffect(() => {
    onSelectRef.current = onSelect;
    navigateRef.current = navigate;
  });

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    let map: L.Map;
    try {
      map = L.map(container);
      // Only the origin goes with each tile request, whatever the browser's default. Not no-referrer: OSM's tile
      // policy asks web apps to send a Referer.
      L.tileLayer(TILE_URL, { maxZoom: 19, attribution: ATTRIBUTION, referrerPolicy: "strict-origin-when-cross-origin" }).addTo(map);
    } catch {
      setFailed(true);
      return;
    }
    mapRef.current = map;
    return () => {
      map.remove();
      mapRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const layer = L.layerGroup().addTo(map);
    const markers = new Map<string, L.CircleMarker>();
    for (const home of homes) {
      const key = home.listing.key;
      const marker = L.circleMarker([home.listing.latitude, home.listing.longitude], { ...markerStyle(false), radius: RADIUS })
        .bindTooltip(tooltipContent(home), { direction: "top" })
        .on("click", () => onSelectRef.current(key))
        .addTo(layer);
      markers.set(key, marker);
    }
    markersRef.current = markers;
    return () => {
      layer.remove();
      markersRef.current = new Map();
    };
  }, [homes]);

  // Rebinding keeps a marker's popup and only replaces its content, so an open popup gains or drops its distance in place.
  useEffect(() => {
    for (const home of homes) {
      const href = linkSearch === "" ? listingPath(home.listing) : `${listingPath(home.listing)}?${linkSearch}`;
      markersRef.current.get(home.listing.key)?.bindPopup(popupContent(home, distances?.get(home.listing.key), href, (to) => navigateRef.current(to)));
    }
  }, [homes, distances, linkSearch]);

  useEffect(() => {
    for (const [key, marker] of markersRef.current) {
      const selected = key === selectedKey;
      marker.setStyle(markerStyle(selected));
      marker.setRadius(selected ? SELECTED_RADIUS : RADIUS);
      if (selected) marker.bringToFront();
    }
  }, [homes, selectedKey]);

  // Refit only when what is plotted changes (the set of homes, or the user's dot), never on a selection, so picking
  // a home keeps the user's own pan and zoom. Declared before the selection's pan, which needs a view to exist.
  const homesKey = homes
    .map((home) => home.listing.key)
    .sort()
    .join(" ");
  const youKey = you === null ? "" : `${you.latitude},${you.longitude}`;
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const points: L.LatLngTuple[] = homes.map(({ listing }) => [listing.latitude, listing.longitude]);
    if (you) points.push([you.latitude, you.longitude]);
    if (points.length === 0) map.setView(EMPTY_CENTER, EMPTY_ZOOM);
    else map.fitBounds(L.latLngBounds(points), { padding: FIT_PADDING, maxZoom: FIT_MAX_ZOOM });
  }, [homesKey, youKey]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !you) return;
    const dot = L.marker([you.latitude, you.longitude], {
      icon: L.divIcon({ className: "homes-map__you", html: '<span class="homes-map__you-dot"></span>', iconSize: [22, 22] }),
      keyboard: false,
    })
      .bindTooltip("You are here", { direction: "top" })
      .addTo(map);
    return () => {
      dot.remove();
    };
  }, [youKey]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (selectedKey === null) {
      map.closePopup();
      return;
    }
    const marker = markersRef.current.get(selectedKey);
    if (!marker) return;
    if (!map.getBounds().contains(marker.getLatLng())) map.panTo(marker.getLatLng());
    marker.openPopup();
  }, [selectedKey]);

  if (failed) {
    return (
      <div className="homes-map homes-map--failed">
        <p>Map could not be drawn</p>
      </div>
    );
  }
  return <div ref={containerRef} className="homes-map" role="region" aria-label="Map of the homes" />;
}
