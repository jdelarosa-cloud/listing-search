import { useEffect, useRef, useState } from "react";
import type { MouseEvent } from "react";

import type { ListingResult } from "../api/types";
import { useCarousel, useSwipe } from "../hooks/useCarousel";
import { ListingPhoto, StatusRibbon } from "./ListingPhoto";

const MAX_DOTS = 7;

interface CardCarouselProps {
  listing: ListingResult;
  /** A click on the photo itself (not on a carousel control) should open the listing. */
  onOpen: (event: MouseEvent) => void;
}

function Chevron({ direction }: { direction: "left" | "right" }) {
  return (
    <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" focusable="false">
      <path
        d={direction === "left" ? "M15 5l-7 7 7 7" : "M9 5l7 7-7 7"}
        fill="none"
        stroke="currentColor"
        strokeWidth="2.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** The card's photo area: one photo at a time with prev/next buttons, dots and swipe. */
export function CardCarousel({ listing, onOpen }: CardCarouselProps) {
  const photos = listing.photos;
  const total = photos.length;
  const { index, next, prev } = useCarousel(total);
  const [touched, setTouched] = useState(false);
  const prefetched = useRef(new Set<string>());
  const swiped = useRef(false);
  const multiple = total > 1;

  const swipe = useSwipe(
    () => {
      swiped.current = true;
      setTouched(true);
      next();
    },
    () => {
      swiped.current = true;
      setTouched(true);
      prev();
    },
  );

  // Only the current photo is in the DOM, so the next one is fetched ahead of
  // time once the buyer shows interest, without costing 7 requests per card on load.
  useEffect(() => {
    if (!touched || !multiple) return;
    const url = photos[(index + 1) % total].url;
    if (prefetched.current.has(url)) return;
    prefetched.current.add(url);
    new Image().src = url;
  }, [touched, multiple, index, photos, total]);

  const step = (action: () => void) => {
    setTouched(true);
    action();
  };

  return (
    <div
      className="listing-card__media card-carousel"
      onPointerEnter={() => setTouched(true)}
      onFocus={() => setTouched(true)}
      {...(multiple
        ? {
            ...swipe,
            onPointerDown: (event) => {
              // A new gesture starts: a flag left by a swipe that produced no click must not eat this tap.
              swiped.current = false;
              swipe.onPointerDown(event);
            },
          }
        : {})}
      onClickCapture={(event) => {
        // A swipe is followed by a click on the same element, which would open the listing.
        if (swiped.current) {
          swiped.current = false;
          event.preventDefault();
          event.stopPropagation();
        }
      }}
      onClick={(event) => {
        if ((event.target as HTMLElement).closest("button")) return;
        onOpen(event);
      }}
    >
      <ListingPhoto photo={photos[index]} listing={listing} />
      <StatusRibbon status={listing.status} />
      {multiple && (
        <>
          <button
            type="button"
            className="card-carousel__btn card-carousel__btn--prev"
            aria-label={`Previous photo of ${listing.address}`}
            onClick={() => step(prev)}
          >
            <Chevron direction="left" />
          </button>
          <button
            type="button"
            className="card-carousel__btn card-carousel__btn--next"
            aria-label={`Next photo of ${listing.address}`}
            onClick={() => step(next)}
          >
            <Chevron direction="right" />
          </button>
          <span className="card-carousel__dots" aria-hidden="true">
            {Array.from({ length: Math.min(total, MAX_DOTS) }, (_, i) => (
              <span key={i} className={i === Math.min(index, MAX_DOTS - 1) ? "card-carousel__dot card-carousel__dot--current" : "card-carousel__dot"} />
            ))}
          </span>
        </>
      )}
    </div>
  );
}
