import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties, KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent } from "react";
import { useNavigate } from "react-router-dom";

import type { ListingResult } from "../api/types";
import { budgetDelta, nudgeOverlaps, placeByBudget, priceScale, xForPrice, yForDays } from "../fitGeometry";
import { daysBetween, describeListed, formatPercent, formatPrice, listingPath } from "../format";
import { FitBackdrop, type PlotMargin, type PriceTick } from "./FitBackdrop";
import { FocusCard } from "./FocusCard";

const MARGIN: PlotMargin = { top: 24, right: 12, bottom: 30, left: 12 };
const HOME_RADIUS = 12;
const GLIDE_MS = 400;
const FALLBACK_SIZE = { width: 640, height: 427 };

interface FitFieldProps {
  /** In rank order. Empty while the first results load: the axes and zones still draw. */
  listings: ListingResult[];
  /** How many homes matched, which can exceed the 100 plotted. */
  total: number;
  referenceDate: string;
  /** The parsed target budget the scores used; null when the search had none. */
  budget: number | null;
  linkSearch: string;
  /** A newer search is loading: the homes stay, dimmed, until it replaces them. */
  busy: boolean;
}

function useElementSize<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [size, setSize] = useState(FALLBACK_SIZE);
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const read = () => {
      const { width, height } = element.getBoundingClientRect();
      if (width > 0 && height > 0) {
        setSize((previous) => (Math.round(previous.width) === Math.round(width) && Math.round(previous.height) === Math.round(height) ? previous : { width, height }));
      }
    };
    read();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(read);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return [ref, size] as const;
}

function homeName(listing: ListingResult, budget: number | null, days: number): string {
  const parts = [listing.address, formatPrice(listing.price), `${formatPercent(listing.relevanceScore)} fit`];
  if (budget !== null) {
    const difference = listing.price - budget;
    parts.push(difference === 0 ? "on budget" : `${formatPrice(Math.abs(difference))} ${difference > 0 ? "over" : "under"} budget`);
  }
  parts.push(describeListed(days));
  return parts.join(", ");
}

function summary(listings: ListingResult[], total: number, budget: number | null): string {
  const best = listings[0];
  const count = listings.length;
  const plotted = total > count ? `${count} of ${total} homes` : `${count} ${count === 1 ? "home" : "homes"}`;
  const against = budget === null ? "by price" : `by price against your ${formatPrice(budget)} budget`;
  return `${plotted} plotted ${against} and by days listed. Best fit: ${best.address}, ${formatPercent(best.relevanceScore)}.`;
}

export function FitField({ listings, total, referenceDate, budget, linkSearch, busy }: FitFieldProps) {
  const navigate = useNavigate();
  const [plotRef, size] = useElementSize<HTMLDivElement>();
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const buttons = useRef<Array<HTMLButtonElement | null>>([]);
  // A touch tap focuses (and so selects) before its click, so what the tap found is noted when it lands.
  const tapFoundSelected = useRef(false);
  const touching = useRef(false);

  const [pulse, setPulse] = useState(0);
  const previousBudget = useRef(budget);
  useEffect(() => {
    if (previousBudget.current === null && budget !== null) setPulse((count) => count + 1);
    previousBudget.current = budget;
  }, [budget]);

  const plotWidth = Math.max(size.width - MARGIN.left - MARGIN.right, 1);
  const plotHeight = Math.max(size.height - MARGIN.top - MARGIN.bottom, 1);

  const { homes, ticks } = useMemo(() => {
    const scale = budget === null && listings.length > 0 ? priceScale(listings.map((listing) => listing.price)) : null;
    const placed = listings.map((listing) => {
      const days = daysBetween(listing.listedDate, referenceDate);
      const delta = budget === null ? null : budgetDelta(listing.price, budget);
      const placement = delta !== null ? placeByBudget(delta, days) : { x: xForPrice(listing.price, scale!), y: yForDays(days), offEdge: null };
      return { listing, days, delta, ...placement };
    });
    const nudges = nudgeOverlaps(
      placed.map((home) => ({ key: home.listing.key, x: home.x, y: home.y })),
      plotWidth,
      plotHeight,
    );
    const priceTicks: PriceTick[] = [];
    if (scale) {
      const prices = placed.map((home) => home.listing.price);
      const cheapest = Math.min(...prices);
      const dearest = Math.max(...prices);
      priceTicks.push({ x: xForPrice(cheapest, scale), label: formatPrice(cheapest) });
      if (dearest !== cheapest) priceTicks.push({ x: xForPrice(dearest, scale), label: formatPrice(dearest) });
    }
    return { homes: placed.map((home) => ({ ...home, nudge: nudges.get(home.listing.key)! })), ticks: priceTicks };
  }, [listings, referenceDate, budget, plotWidth, plotHeight]);

  // React moves a reordered home's button in the DOM, which cancels a CSS transition on it, so
  // the glide (and the fade-in of new homes) is run as a Web Animation from where each home was.
  const lastPlaced = useRef(new Map<string, { x: number; y: number; dx: number; dy: number }>());
  useLayoutEffect(() => {
    const previous = lastPlaced.current;
    const next = new Map<string, { x: number; y: number; dx: number; dy: number }>();
    const calm = typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    homes.forEach((home, index) => {
      const element = buttons.current[index];
      const key = home.listing.key;
      const now = { x: home.x, y: home.y, dx: home.nudge.dx, dy: home.nudge.dy };
      next.set(key, now);
      if (calm || !element || typeof element.animate !== "function") return;
      const before = previous.get(key);
      if (!before) {
        element.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 300, easing: "ease" });
        return;
      }
      const at = (point: typeof now) => ({ x: point.x * plotWidth - HOME_RADIUS + point.dx, y: point.y * plotHeight - HOME_RADIUS + point.dy });
      const from = at(before);
      const to = at(now);
      if (Math.hypot(from.x - to.x, from.y - to.y) < 0.5) return;
      element.animate([{ transform: `translate(${from.x}px, ${from.y}px)` }, { transform: `translate(${to.x}px, ${to.y}px)` }], { duration: GLIDE_MS, easing: "ease" });
    });
    lastPlaced.current = next;
  }, [homes, plotWidth, plotHeight]);

  const selectedIndex = Math.max(
    0,
    listings.findIndex((listing) => listing.key === selectedKey),
  );
  const selected = listings[selectedIndex];

  function select(index: number) {
    setSelectedKey(listings[index].key);
  }

  function handleKeyDown(event: ReactKeyboardEvent, index: number) {
    const last = listings.length - 1;
    const target =
      event.key === "ArrowRight" || event.key === "ArrowDown"
        ? Math.min(index + 1, last)
        : event.key === "ArrowLeft" || event.key === "ArrowUp"
          ? Math.max(index - 1, 0)
          : event.key === "Home"
            ? 0
            : event.key === "End"
              ? last
              : null;
    if (target === null) return;
    event.preventDefault();
    select(target);
    buttons.current[target]?.focus();
  }

  function handlePointerDown(event: ReactPointerEvent, index: number) {
    touching.current = event.pointerType === "touch";
    tapFoundSelected.current = index === selectedIndex;
  }

  function handleClick(index: number) {
    if (touching.current && !tapFoundSelected.current) {
      touching.current = false;
      select(index);
      return;
    }
    touching.current = false;
    navigate({ pathname: listingPath(listings[index]), search: linkSearch });
  }

  function step(direction: 1 | -1) {
    select(Math.min(Math.max(selectedIndex + direction, 0), listings.length - 1));
  }

  return (
    <div className="fit-field">
      {selected && <p className="visually-hidden">{summary(listings, total, budget)}</p>}
      <div className="fit-field__layout">
        <div className={busy ? "fit-plot fit-plot--busy" : "fit-plot"} ref={plotRef}>
          <svg className="fit-plot__svg" viewBox={`0 0 ${size.width} ${size.height}`} aria-hidden="true" focusable="false">
            <FitBackdrop width={size.width} height={size.height} margin={MARGIN} budget={budget} priceTicks={ticks} pulse={pulse} />
          </svg>
          {budget === null && listings.length > 0 && <p className="fit-plot__prompt">Add a budget to see your fit zones.</p>}
          <div
            className="fit-plot__homes"
            role="group"
            aria-label="Homes by fit"
            style={{ inset: `${MARGIN.top}px ${MARGIN.right}px ${MARGIN.bottom}px ${MARGIN.left}px` }}
          >
            {homes.map((home, index) => {
              const { listing } = home;
              const tone = home.delta === null ? "none" : home.delta < 0 ? "under" : home.delta > 0 ? "over" : "exact";
              const classes = ["fit-home", `fit-home--${tone}`];
              if (index === selectedIndex) classes.push("fit-home--selected");
              if (index < 3) classes.push("fit-home--top");
              if (home.x > 0.82) classes.push("fit-home--label-left");
              if (home.offEdge) classes.push(`fit-home--edge-${home.offEdge}`);
              const style = {
                "--x": home.x,
                "--y": home.y,
                "--nx": `${home.nudge.dx.toFixed(1)}px`,
                "--ny": `${home.nudge.dy.toFixed(1)}px`,
              } as CSSProperties;
              return (
                <button
                  key={listing.key}
                  type="button"
                  ref={(element) => {
                    buttons.current[index] = element;
                  }}
                  className={classes.join(" ")}
                  style={style}
                  aria-label={homeName(listing, budget, home.days)}
                  onMouseEnter={() => select(index)}
                  onFocus={() => select(index)}
                  onKeyDown={(event) => handleKeyDown(event, index)}
                  onPointerDown={(event) => handlePointerDown(event, index)}
                  onClick={() => handleClick(index)}
                >
                  <span className="fit-home__label" aria-hidden="true">
                    {formatPercent(listing.relevanceScore)}
                  </span>
                  {home.offEdge && (
                    <span className="fit-home__arrow" aria-hidden="true">
                      {home.offEdge === "left" ? "←" : "→"}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
        {selected ? (
          <FocusCard
            listing={selected}
            position={selectedIndex + 1}
            count={listings.length}
            referenceDate={referenceDate}
            targetBudget={budget}
            linkSearch={linkSearch}
            onStep={step}
          />
        ) : (
          <div className="focus-card focus-card--empty" aria-hidden="true" />
        )}
      </div>
    </div>
  );
}
