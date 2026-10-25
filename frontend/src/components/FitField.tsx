import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties, FormEvent, KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent } from "react";
import { useNavigate } from "react-router-dom";

import type { ListingResult } from "../api/types";
import { budgetDelta, nudgeOverlaps, placeByBudget } from "../fitGeometry";
import { daysBetween, describeListed, describePreviousHomes, formatPercent, formatPrice, listingPath } from "../format";
import { useElementSize } from "../hooks/useElementSize";
import { FitBackdrop, type PlotMargin } from "./FitBackdrop";
import { FocusCard } from "./FocusCard";

// Homes spill 12 px past the plot's edges, so the labels live outside that band: the age labels in the left
// margin (full words when the plot is wide enough, short forms on a phone), the zone and axis labels above and below.
const WIDE_PLOT = 520;
// The ghost has no labels, so it keeps the narrow left margin.
function marginFor(width: number, labelled: boolean): PlotMargin {
  return { top: 30, right: 12, bottom: 36, left: !labelled ? 12 : width >= WIDE_PLOT ? 96 : 52 };
}
const NO_HOMES: ListingResult[] = [];
const GLIDE_MS = 400;
const FALLBACK_SIZE = { width: 640, height: 427 };

interface FitFieldProps {
  /** In rank order. Empty while the first results load: the axes and zones still draw. */
  listings: ListingResult[];
  /** How many homes matched, which can exceed the 100 plotted. */
  total: number;
  /**
   * Set when the homes are the List page kept from the previous search (the Field's own request failed): the
   * rank of its first home. The summary then says how many homes are plotted and which, never "all of them".
   */
  firstRank?: number | null;
  /** False when the kept List page was in another order than fit, so its positions are not fit ranks. */
  previousRanked?: boolean;
  referenceDate: string;
  /** The parsed target budget the scores used; null when the search had none. */
  budget: number | null;
  /** The Field appears because a budget just landed (it replaced a List held while the budgeted search ran): start with the crosshair pulse. */
  pulseOnMount?: boolean;
  linkSearch: string;
  /** A newer search is loading: the homes stay, dimmed, until it replaces them. */
  busy: boolean;
  /** Called with the budget typed into the prompt that shows when there is none. */
  onSetBudget: (targetBudget: string) => void;
}

/** Where a home was put: fractions of the plot, plus its overlap nudge in px. */
interface Placed {
  x: number;
  y: number;
  dx: number;
  dy: number;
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

function summary(listings: ListingResult[], total: number, budget: number, firstRank: number | null, ranked: boolean): string {
  const best = listings[0];
  const count = listings.length;
  const against = `by price against your ${formatPrice(budget)} budget`;
  const bestFit = `${best.address}, ${formatPercent(best.relevanceScore)}`;
  if (firstRank !== null) {
    return `${describePreviousHomes(count, firstRank, total, ranked)}, plotted ${against} and by days listed. ${count < total ? "Best fit shown" : "Best fit"}: ${bestFit}.`;
  }
  const plotted = total > count ? `${count} of ${total} homes` : `${count} ${count === 1 ? "home" : "homes"}`;
  return `${plotted} plotted ${against} and by days listed. Best fit: ${bestFit}.`;
}

export function FitField({ listings: given, total, firstRank = null, previousRanked = true, referenceDate, budget, pulseOnMount = false, linkSearch, busy, onSetBudget }: FitFieldProps) {
  const navigate = useNavigate();
  // Without a budget there is nothing to plot against: the field is a ghost behind the budget prompt.
  const listings = budget === null ? NO_HOMES : given;
  const [plotRef, size] = useElementSize<HTMLDivElement>(FALLBACK_SIZE);
  const margin = marginFor(size.width, budget !== null);
  const [budgetText, setBudgetText] = useState("");
  // A budget that lands empties the prompt, so it is blank (like the sentence's budget) if the Field is ever without
  // one again. A rejected submit leaves the budget null, so the text stays for the user to correct.
  if (budget !== null && budgetText !== "") setBudgetText("");
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const buttons = useRef<Array<HTMLButtonElement | null>>([]);
  // A touch tap focuses (and so selects) before its click, so what the tap found is noted when it lands.
  const tapFoundSelected = useRef(false);
  const touching = useRef(false);

  const [pulse, setPulse] = useState(pulseOnMount && budget !== null ? 1 : 0);
  const previousBudget = useRef(budget);
  useEffect(() => {
    if (previousBudget.current === null && budget !== null) setPulse((count) => count + 1);
    previousBudget.current = budget;
  }, [budget]);

  const plotWidth = Math.max(size.width - margin.left - margin.right, 1);
  const plotHeight = Math.max(size.height - margin.top - margin.bottom, 1);

  const homes = useMemo(() => {
    if (budget === null) return [];
    const placed = listings.map((listing) => {
      const days = daysBetween(listing.listedDate, referenceDate);
      const delta = budgetDelta(listing.price, budget);
      return { listing, days, delta, ...placeByBudget(delta, days) };
    });
    const nudges = nudgeOverlaps(
      placed.map((home) => ({ key: home.listing.key, x: home.x, y: home.y })),
      plotWidth,
      plotHeight,
    );
    // A nudge never carries a home's centre out of the plot, so no home spills more than its own radius past an edge.
    return placed.map((home) => {
      const nudge = nudges.get(home.listing.key)!;
      return {
        ...home,
        nudge: {
          dx: Math.min(Math.max(home.x * plotWidth + nudge.dx, 0), plotWidth) - home.x * plotWidth,
          dy: Math.min(Math.max(home.y * plotHeight + nudge.dy, 0), plotHeight) - home.y * plotHeight,
        },
      };
    });
  }, [listings, referenceDate, budget, plotWidth, plotHeight]);

  // React moves a reordered home's button in the DOM, which cancels a CSS transition on it, so the glide
  // (and the fade-in of new homes) is run as a Web Animation. A home is placed by left / top with no
  // transform at rest, so its glide is a transform from its old offset to none.
  const lastPlaced = useRef(new Map<string, Placed>());
  const glides = useRef(new Map<string, Animation>());
  useLayoutEffect(() => {
    const previous = lastPlaced.current;
    const next = new Map<string, Placed>(homes.map((home) => [home.listing.key, { x: home.x, y: home.y, dx: home.nudge.dx, dy: home.nudge.dy }]));
    // A glide still running when the homes move again is replaced, and the new one starts where the home is
    // on screen: how far along the running glide had carried it is read (all homes at once, before any glide
    // is cancelled, so the page lays out twice, not twice per home) and added to its old place.
    const inFlight = new Map<string, { x: number; y: number }>();
    const elements = new Map(homes.map((home, index) => [home.listing.key, buttons.current[index]]));
    const interrupted = [...glides.current].map(([key, glide]) => ({ key, glide, element: elements.get(key), shown: elements.get(key)?.getBoundingClientRect() }));
    for (const { glide } of interrupted) glide.cancel();
    for (const { key, element, shown } of interrupted) {
      const settled = element?.getBoundingClientRect();
      if (shown && settled) inFlight.set(key, { x: shown.left - settled.left, y: shown.top - settled.top });
    }
    glides.current.clear();
    lastPlaced.current = next;

    const calm = typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (calm) return;
    // A home's centre in the plot, in px, at the plot's current size (so a resize alone glides nothing).
    const at = (point: Placed) => ({ x: point.x * plotWidth + point.dx, y: point.y * plotHeight + point.dy });
    for (const [key, now] of next) {
      const element = elements.get(key);
      if (!element || typeof element.animate !== "function") continue;
      const before = previous.get(key);
      if (!before) {
        element.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 300, easing: "ease" });
        continue;
      }
      const from = at(before);
      const to = at(now);
      const carried = inFlight.get(key) ?? { x: 0, y: 0 };
      const offset = { x: from.x + carried.x - to.x, y: from.y + carried.y - to.y };
      if (Math.hypot(offset.x, offset.y) < 0.5) continue;
      const glide = element.animate([{ transform: `translate(${offset.x}px, ${offset.y}px)` }, { transform: "translate(0px, 0px)" }], {
        duration: GLIDE_MS,
        easing: "ease",
      });
      if (!glide) continue;
      glides.current.set(key, glide);
      glide.onfinish = () => {
        if (glides.current.get(key) === glide) glides.current.delete(key);
      };
    }
  }, [homes, plotWidth, plotHeight]);

  const selectedIndex = Math.max(
    0,
    listings.findIndex((listing) => listing.key === selectedKey),
  );
  const selected = listings[selectedIndex];

  function handleBudgetSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (budgetText.trim() !== "") onSetBudget(budgetText);
  }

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
      {selected && budget !== null && <p className="visually-hidden">{summary(listings, total, budget, firstRank, previousRanked)}</p>}
      <div className="fit-field__layout">
        <div className={["fit-plot", busy && "fit-plot--busy", budget === null && "fit-plot--ghost"].filter(Boolean).join(" ")} ref={plotRef}>
          <svg className="fit-plot__svg" viewBox={`0 0 ${size.width} ${size.height}`} aria-hidden="true" focusable="false">
            <FitBackdrop width={size.width} height={size.height} margin={margin} budget={budget} ghost={budget === null} outside pulse={pulse} />
          </svg>
          {budget === null && (
            <form
              className={busy ? "fit-budget fit-budget--waiting" : "fit-budget"}
              style={{ left: margin.left + plotWidth / 2, top: margin.top + plotHeight / 2 }}
              onSubmit={handleBudgetSubmit}
              noValidate
            >
              <p className="fit-budget__title">Plot homes around your budget</p>
              <div className="fit-budget__row">
                <input
                  className="fit-budget__input"
                  type="text"
                  inputMode="decimal"
                  autoComplete="off"
                  aria-label="Budget to plot around"
                  placeholder="500000"
                  value={budgetText}
                  onChange={(event) => setBudgetText(event.target.value)}
                />
                <button type="submit" className="button button--primary fit-budget__submit">
                  Show fit
                </button>
              </div>
            </form>
          )}
          <div
            className="fit-plot__homes"
            role="group"
            aria-label="Homes by fit"
            style={{ inset: `${margin.top}px ${margin.right}px ${margin.bottom}px ${margin.left}px` }}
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
        ) : budget === null ? (
          <div className="focus-card focus-card--hint">
            <p>Set a budget to compare homes.</p>
          </div>
        ) : (
          <div className="focus-card focus-card--empty" aria-hidden="true" />
        )}
      </div>
    </div>
  );
}
