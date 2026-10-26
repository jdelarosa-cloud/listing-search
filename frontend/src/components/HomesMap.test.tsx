import { act, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { ListingResult } from "../api/types";
import { HomesMap, type HomesMapProps, type RankedHome } from "./HomesMap";

// A stand-in for Leaflet that records what HomesMap asks of it: jsdom has no layout, so the real one cannot draw.
const leaflet = vi.hoisted(() => {
  type LatLng = [number, number];

  class FakeMap {
    inView = true;
    remove = vi.fn();
    fitBounds = vi.fn();
    setView = vi.fn();
    panTo = vi.fn();
    closePopup = vi.fn();
    getBounds = vi.fn(() => ({ contains: () => this.inView }));
    constructor(readonly container: HTMLElement) {}
  }

  class FakeCircle {
    layer: unknown = null;
    tooltip: HTMLElement | null = null;
    popup: HTMLElement | null = null;
    handlers = new Map<string, () => void>();
    setStyle = vi.fn();
    setRadius = vi.fn();
    bringToFront = vi.fn();
    openPopup = vi.fn();
    bindPopup = vi.fn((content: HTMLElement) => {
      this.popup = content;
      return this;
    });
    constructor(
      readonly latlng: LatLng,
      readonly options: Record<string, unknown>,
    ) {}
    bindTooltip(content: HTMLElement) {
      this.tooltip = content;
      return this;
    }
    on(event: string, handler: () => void) {
      this.handlers.set(event, handler);
      return this;
    }
    addTo(layer: unknown) {
      this.layer = layer;
      return this;
    }
    getLatLng() {
      return this.latlng;
    }
  }

  class FakeDot {
    tooltip: unknown = null;
    map: unknown = null;
    remove = vi.fn();
    constructor(
      readonly latlng: LatLng,
      readonly options: { icon: unknown; keyboard?: boolean },
    ) {}
    bindTooltip(content: unknown) {
      this.tooltip = content;
      return this;
    }
    addTo(map: unknown) {
      this.map = map;
      return this;
    }
  }

  const created = { maps: [] as FakeMap[], circles: [] as FakeCircle[], dots: [] as FakeDot[] };
  const L = {
    map: vi.fn((container: HTMLElement) => {
      const map = new FakeMap(container);
      created.maps.push(map);
      return map;
    }),
    tileLayer: vi.fn(() => ({ addTo: vi.fn() })),
    layerGroup: vi.fn(() => {
      const group = { addTo: vi.fn(() => group), remove: vi.fn() };
      return group;
    }),
    circleMarker: vi.fn((latlng: LatLng, options: Record<string, unknown>) => {
      const circle = new FakeCircle(latlng, options);
      created.circles.push(circle);
      return circle;
    }),
    marker: vi.fn((latlng: LatLng, options: { icon: unknown }) => {
      const dot = new FakeDot(latlng, options);
      created.dots.push(dot);
      return dot;
    }),
    divIcon: vi.fn((options: object) => ({ divIcon: options })),
    latLngBounds: vi.fn((points: LatLng[]) => ({ points })),
  };
  return { L, created };
});

vi.mock("leaflet", () => ({ default: leaflet.L }));

const { L, created } = leaflet;
const INK = "#14161A";
const SIGNAL = "#FF5A36";

function listing(id: string, address: string, latitude: number, longitude: number, price: number, relevanceScore: number): ListingResult {
  return {
    key: `MLS_A:${id}`,
    id,
    source: "MLS_A",
    address,
    city: "Springfield",
    state: "VA",
    zip: "22150",
    price,
    bedrooms: 3,
    bathrooms: 2,
    sqft: 1450,
    latitude,
    longitude,
    listedDate: "2026-09-02",
    status: "active",
    description: "",
    photos: [],
    relevanceScore,
    scoreBreakdown: { budget: 0.9, recency: 0.7 },
    alsoListed: [],
    priceChange: null,
  };
}

const HOMES: RankedHome[] = [
  { listing: listing("A2", "456 Oak Ave", 38.7791, -77.1901, 525000, 0.845), rank: 1 },
  { listing: listing("A3", "9 Elm Ct", 38.7795, -77.1855, 527500, 0.833), rank: 2 },
  { listing: listing("A4", "123 Main Street, Unit 4B", 38.74, -77.199, 452000, 0.77055), rank: 3 },
];
const YOU = { latitude: 38.7516, longitude: -77.2085 };

function LocationProbe() {
  const location = useLocation();
  return <output data-testid="location">{`${location.pathname}${location.search}`}</output>;
}

/** Renders HomesMap in a router; `update` re-renders it with some props changed, the others kept. */
function renderMap(overrides: Partial<HomesMapProps> = {}) {
  let props: HomesMapProps = { homes: HOMES, selectedKey: null, onSelect: vi.fn(), you: null, distances: null, linkSearch: "city=Springfield", ...overrides };
  const tree = () => (
    <MemoryRouter>
      <HomesMap {...props} />
      <LocationProbe />
    </MemoryRouter>
  );
  const view = render(tree());
  return {
    ...view,
    props,
    update(changes: Partial<HomesMapProps>) {
      props = { ...props, ...changes };
      view.rerender(tree());
    },
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  created.maps.length = 0;
  created.circles.length = 0;
  created.dots.length = 0;
});

describe("HomesMap", () => {
  it("creates one map per mount on its focusable container, with OpenStreetMap tiles, their attribution and an origin-only referrer, and removes it on unmount", () => {
    const { update, unmount } = renderMap();

    expect(L.map).toHaveBeenCalledTimes(1);
    expect(created.maps[0].container).toBe(screen.getByRole("region", { name: "Map of the homes" }));
    expect(L.tileLayer).toHaveBeenCalledTimes(1);
    const [url, options] = L.tileLayer.mock.calls[0] as unknown as [string, { maxZoom: number; attribution: string; referrerPolicy: string }];
    expect(url).toBe("https://tile.openstreetmap.org/{z}/{x}/{y}.png");
    expect(options.maxZoom).toBe(19);
    expect(options.attribution).toMatch(/^© <a href="https:\/\/www\.openstreetmap\.org\/copyright">OpenStreetMap<\/a> contributors$/);
    // The origin, not no-referrer: OSM's tile policy asks web apps to send a Referer.
    expect(options.referrerPolicy).toBe("strict-origin-when-cross-origin");
    expect(L.tileLayer.mock.results[0].value.addTo).toHaveBeenCalledWith(created.maps[0]);

    update({ selectedKey: "MLS_A:A3", you: YOU });
    expect(L.map).toHaveBeenCalledTimes(1);
    expect(created.maps[0].remove).not.toHaveBeenCalled();

    unmount();
    expect(created.maps[0].remove).toHaveBeenCalledTimes(1);
  });

  it("draws one circle marker per home in signal with an ink hairline, never a default marker; the selected one ink, larger and in front", () => {
    const { update } = renderMap();

    expect(created.circles.map((circle) => circle.latlng)).toEqual([
      [38.7791, -77.1901],
      [38.7795, -77.1855],
      [38.74, -77.199],
    ]);
    for (const circle of created.circles) expect(circle.options).toMatchObject({ color: INK, weight: 1, fillColor: SIGNAL, fillOpacity: 1, radius: 7 });
    expect(L.marker).not.toHaveBeenCalled();

    update({ selectedKey: "MLS_A:A3" });

    const [first, second, third] = created.circles;
    expect(second.setStyle).toHaveBeenLastCalledWith({ color: INK, weight: 1, fillColor: INK, fillOpacity: 1 });
    expect(second.setRadius).toHaveBeenLastCalledWith(10);
    expect(second.bringToFront).toHaveBeenCalled();
    for (const other of [first, third]) {
      expect(other.setStyle).toHaveBeenLastCalledWith({ color: INK, weight: 1, fillColor: SIGNAL, fillOpacity: 1 });
      expect(other.setRadius).toHaveBeenLastCalledWith(7);
      expect(other.bringToFront).not.toHaveBeenCalled();
    }
  });

  it("gives each marker a tooltip with its rank and address, and selects its home when clicked", () => {
    const { props } = renderMap();

    expect(created.circles.map((circle) => circle.tooltip?.textContent)).toEqual(["01 · 456 Oak Ave", "02 · 9 Elm Ct", "03 · 123 Main Street, Unit 4B"]);
    act(() => created.circles[2].handlers.get("click")!());
    expect(props.onSelect).toHaveBeenCalledWith("MLS_A:A4");
  });

  it("shows markup in a listing's address and city as text in its tooltip and popup, never as elements", () => {
    const hostile = { ...listing("A9", "<img src=x onerror=alert(1)>", 38.75, -77.2, 500000, 0.8), city: "<b>Springfield</b>" };
    renderMap({ homes: [{ listing: hostile, rank: 1 }] });
    const { tooltip, popup } = created.circles[0];

    expect(tooltip!.textContent).toBe("01 · <img src=x onerror=alert(1)>");
    expect(popup!.querySelector(".home-popup__address")?.textContent).toBe("<img src=x onerror=alert(1)>");
    expect(popup!.querySelector(".home-popup__place")?.textContent).toBe("<b>Springfield</b>, VA 22150");
    for (const content of [tooltip!, popup!]) expect(content.querySelector("img, b")).toBeNull();
  });

  it("removes the old markers when the homes change, and the new ones select their own homes", () => {
    const { props, update } = renderMap();
    const [oldLayer] = L.layerGroup.mock.results.map((result) => result.value);
    const oldCircles = [...created.circles];
    expect(oldLayer.addTo).toHaveBeenCalledWith(created.maps[0]);
    expect(oldCircles.every((circle) => circle.layer === oldLayer)).toBe(true);

    update({ homes: [HOMES[2], { listing: listing("A5", "77 Birch Rd", 38.76, -77.2, 498000, 0.81), rank: 2 }] });

    expect(oldLayer.remove).toHaveBeenCalledTimes(1);
    const newLayer = L.layerGroup.mock.results[1].value;
    expect(newLayer.addTo).toHaveBeenCalledWith(created.maps[0]);
    expect(newLayer.remove).not.toHaveBeenCalled();
    const newCircles = created.circles.slice(oldCircles.length);
    expect(newCircles.map((circle) => circle.layer)).toEqual([newLayer, newLayer]);
    expect(newCircles.map((circle) => circle.tooltip?.textContent)).toEqual(["03 · 123 Main Street, Unit 4B", "02 · 77 Birch Rd"]);
    act(() => newCircles[1].handlers.get("click")!());
    expect(props.onSelect).toHaveBeenLastCalledWith("MLS_A:A5");
  });

  it("fits the homes on first render and again only when the homes or the user change, never on a selection", () => {
    const { update } = renderMap();
    const map = created.maps[0];

    expect(map.fitBounds).toHaveBeenCalledTimes(1);
    expect(map.fitBounds).toHaveBeenLastCalledWith({ points: HOMES.map(({ listing }) => [listing.latitude, listing.longitude]) }, { padding: [32, 32], maxZoom: 15 });

    update({ selectedKey: "MLS_A:A2" });
    update({ homes: [...HOMES] });
    expect(map.fitBounds).toHaveBeenCalledTimes(1);

    update({ homes: HOMES.slice(0, 2) });
    expect(map.fitBounds).toHaveBeenCalledTimes(2);
    expect(map.fitBounds).toHaveBeenLastCalledWith({ points: [[38.7791, -77.1901], [38.7795, -77.1855]] }, expect.anything());

    update({ you: YOU });
    expect(map.fitBounds).toHaveBeenCalledTimes(3);
    expect(map.fitBounds).toHaveBeenLastCalledWith({ points: [[38.7791, -77.1901], [38.7795, -77.1855], [38.7516, -77.2085]] }, expect.anything());

    update({ homes: [], you: null });
    expect(map.setView).toHaveBeenCalledTimes(1);
    expect(map.fitBounds).toHaveBeenCalledTimes(3);
  });

  it("adds the user as a cobalt div-icon dot with the tooltip You are here, kept out of the tab order, and removes it without them", () => {
    const { update } = renderMap();
    expect(L.marker).not.toHaveBeenCalled();

    update({ you: YOU });

    expect(created.dots).toHaveLength(1);
    const dot = created.dots[0];
    expect(dot.latlng).toEqual([38.7516, -77.2085]);
    expect(L.divIcon).toHaveBeenCalledWith(expect.objectContaining({ className: "homes-map__you" }));
    expect(dot.options).toMatchObject({ icon: { divIcon: expect.objectContaining({ className: "homes-map__you" }) }, keyboard: false });
    expect(dot.tooltip).toBe("You are here");
    expect(dot.map).toBe(created.maps[0]);

    update({ you: null });
    expect(dot.remove).toHaveBeenCalledTimes(1);
    expect(created.dots).toHaveLength(1);
  });

  it("marks a price cut on the marker's tooltip and popup like a store deal, and leaves a rise off both", () => {
    const cut = { ...HOMES[0], listing: { ...HOMES[0].listing, priceChange: -2500 } };
    const rise = { ...HOMES[1], listing: { ...HOMES[1].listing, priceChange: 5000 } };
    renderMap({ homes: [cut, rise] });
    const [cutMarker, riseMarker] = created.circles;

    expect(cutMarker.tooltip!.textContent).toBe("01 · 456 Oak Ave $2,500 off");
    expect(cutMarker.tooltip!.querySelector(".deal__pill")?.textContent).toBe("$2,500 off");
    expect(cutMarker.popup!.querySelector(".deal")?.textContent).toBe("$2,500 off Price cut");
    expect(cutMarker.popup!.querySelector(".home-popup__facts")?.textContent).toBe("$525,000 was $527,500 · 85% fit");
    expect(cutMarker.popup!.querySelector(".home-popup__facts s")?.textContent).toBe("$527,500");

    expect(riseMarker.tooltip!.textContent).toBe("02 · 9 Elm Ct");
    expect(riseMarker.popup!.querySelector(".deal")).toBeNull();
    expect(riseMarker.popup!.querySelector(".home-popup__facts")?.textContent).toBe("$527,500 · 83% fit");
  });

  it("puts address, place, price and fit in each popup, the distance once it is known, and an Open home link that navigates in the app", () => {
    const { update } = renderMap();
    const popup = () => created.circles[0].popup!;

    expect(popup().querySelector(".home-popup__address")?.textContent).toBe("456 Oak Ave");
    expect(popup().querySelector(".home-popup__place")?.textContent).toBe("Springfield, VA 22150");
    expect(popup().querySelector(".home-popup__facts")?.textContent).toBe("$525,000 · 85% fit");
    const link = popup().querySelector("a")!;
    expect(link.textContent).toBe("Open home →");
    expect(link.getAttribute("href")).toBe("/listing/MLS_A/A2?city=Springfield");

    update({ you: YOU, distances: new Map([["MLS_A:A2", 2.1431], ["MLS_A:A3", 2.2916], ["MLS_A:A4", 0.951]]) });
    expect(popup().querySelector(".home-popup__facts")?.textContent).toBe("$525,000 · 85% fit · 2.1 mi");
    expect(created.circles[2].popup!.querySelector(".home-popup__facts")?.textContent).toBe("$452,000 · 77% fit · 1.0 mi");

    update({ you: null, distances: null });
    expect(popup().querySelector(".home-popup__facts")?.textContent).toBe("$525,000 · 85% fit");

    act(() => {
      fireEvent.click(popup().querySelector("a")!);
    });
    expect(screen.getByTestId("location")).toHaveTextContent("/listing/MLS_A/A2?city=Springfield");
  });

  it("leaves a modified click on the popup's link to the browser", () => {
    renderMap();
    const link = created.circles[0].popup!.querySelector("a")!;

    const opened = fireEvent.click(link, { ctrlKey: true });

    expect(opened).toBe(true);
    expect(screen.getByTestId("location")).toHaveTextContent(/^\/$/);
  });

  it("on a selection from outside, pans only when the home is out of view, and opens its popup", () => {
    const { update } = renderMap();
    const map = created.maps[0];

    update({ selectedKey: "MLS_A:A2" });
    expect(map.panTo).not.toHaveBeenCalled();
    expect(created.circles[0].openPopup).toHaveBeenCalledTimes(1);

    map.inView = false;
    update({ selectedKey: "MLS_A:A4" });
    expect(map.panTo).toHaveBeenCalledWith([38.74, -77.199]);
    expect(created.circles[2].openPopup).toHaveBeenCalledTimes(1);
    expect(map.fitBounds).toHaveBeenCalledTimes(1);
  });

  it("closes the open popup when the selection clears, and not before", () => {
    const { update } = renderMap({ selectedKey: "MLS_A:A4" });
    const map = created.maps[0];
    update({});
    expect(map.closePopup).not.toHaveBeenCalled();

    update({ selectedKey: null });
    expect(map.closePopup).toHaveBeenCalledTimes(1);
    expect(created.circles[2].openPopup).toHaveBeenCalledTimes(1);
  });

  it("draws a plain box saying the map could not be drawn when Leaflet throws on mount", () => {
    L.map.mockImplementationOnce(() => {
      throw new Error("Map container has no size");
    });

    renderMap();

    expect(screen.getByText("Map could not be drawn")).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Map of the homes" })).not.toBeInTheDocument();
    expect(L.circleMarker).not.toHaveBeenCalled();
  });
});
