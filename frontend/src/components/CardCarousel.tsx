import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import type { LinkProps } from "react-router-dom";

import type { ListingResult } from "../api/types";
import { useCarousel, useSwipe } from "../hooks/useCarousel";
import { Chevron } from "./Chevron";
import { ListingPhoto, StatusRibbon } from "./ListingPhoto";

const MAX_DOTS = 7;

interface CardCarouselProps {
  listing: ListingResult;
  /** Where the photo links to; same target as the address link. */
  to: LinkProps["to"];
}

/** The card's photo area: one photo at a time with prev/next buttons, dots and swipe. */
export function CardCarousel({ listing, to }: CardCarouselProps) {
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
    >
      <ListingPhoto photo={photos[index]} listing={listing} />
      <StatusRibbon status={listing.status} />
      {/* Empty overlay so the photo is a real link (hover URL, middle-click, context menu) without a second tab stop or announcement. */}
      <Link to={to} tabIndex={-1} aria-hidden="true" draggable={false} className="card-carousel__link" />
      {multiple && (
        <>
          <button
            type="button"
            className="card-carousel__btn card-carousel__btn--prev"
            aria-label={`Previous photo of ${listing.address}`}
            onClick={() => step(prev)}
          >
            <Chevron direction="left" size={16} />
          </button>
          <button
            type="button"
            className="card-carousel__btn card-carousel__btn--next"
            aria-label={`Next photo of ${listing.address}`}
            onClick={() => step(next)}
          >
            <Chevron direction="right" size={16} />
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
