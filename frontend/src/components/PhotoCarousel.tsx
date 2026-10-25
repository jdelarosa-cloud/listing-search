import { useEffect, useRef, useState } from "react";
import type { KeyboardEvent } from "react";

import type { ListingResult } from "../api/types";
import { useCarousel, useSwipe } from "../hooks/useCarousel";
import { ListingPhoto, StatusRibbon } from "./ListingPhoto";

function Chevron({ direction }: { direction: "left" | "right" }) {
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false">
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

/** Detail-page photo carousel: sliding stage, arrows, thumbnails, keyboard and swipe. */
export function PhotoCarousel({ listing }: { listing: ListingResult }) {
  const photos = listing.photos;
  const total = photos.length;
  const { index, next, prev, goTo } = useCarousel(total);
  const [announce, setAnnounce] = useState(false);
  const thumbs = useRef<Array<HTMLButtonElement | null>>([]);
  const firstRender = useRef(true);

  const move = (action: () => void) => {
    action();
    setAnnounce(true);
  };
  const swipe = useSwipe(
    () => move(next),
    () => move(prev),
  );

  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    thumbs.current[index]?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
  }, [index]);

  if (total === 0) {
    return (
      <div className="carousel__stage carousel__stage--empty">
        <ListingPhoto photo={undefined} listing={listing} />
      </div>
    );
  }

  const current = photos[index];
  const multiple = total > 1;

  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (!multiple || event.altKey || event.ctrlKey || event.metaKey) return;
    const actions: Record<string, () => void> = {
      ArrowLeft: prev,
      ArrowRight: next,
      Home: () => goTo(0),
      End: () => goTo(total - 1),
    };
    const action = actions[event.key];
    if (!action) return;
    event.preventDefault();
    move(action);
  };

  return (
    <section
      className="carousel"
      role="region"
      aria-roledescription="carousel"
      aria-label={`Photos of ${listing.address}, ${listing.city}`}
      tabIndex={0}
      onKeyDown={onKeyDown}
    >
      <div className="carousel__stage" {...(multiple ? swipe : {})}>
        <div className="carousel__track" style={{ transform: `translateX(${-index * 100}%)` }}>
          {/* A manifest may list the same file twice, so the URL alone is not a unique key. */}
          {photos.map((photo, i) => {
            const near = i === index || i === (index + 1) % total || i === (index - 1 + total) % total;
            const active = i === index;
            return (
              <figure
                className="carousel__slide"
                key={`${photo.url}#${i}`}
                aria-roledescription="slide"
                aria-label={`${i + 1} of ${total}: ${photo.caption}`}
                aria-hidden={active ? undefined : true}
                inert={!active}
              >
                <ListingPhoto photo={photo} listing={listing} loading={near ? "eager" : "lazy"} />
              </figure>
            );
          })}
        </div>
        <StatusRibbon status={listing.status} />
        <span className="carousel__caption">{current.caption}</span>
        {multiple && (
          <span className="carousel__counter">
            {index + 1} of {total}
          </span>
        )}
        {multiple && (
          <>
            <button type="button" className="carousel__arrow carousel__arrow--prev" aria-label="Previous photo" onClick={() => move(prev)}>
              <Chevron direction="left" />
            </button>
            <button type="button" className="carousel__arrow carousel__arrow--next" aria-label="Next photo" onClick={() => move(next)}>
              <Chevron direction="right" />
            </button>
          </>
        )}
      </div>

      {multiple && (
        <div className="carousel__thumbs">
          {photos.map((photo, i) => (
            <button
              type="button"
              key={`${photo.url}#${i}`}
              ref={(el) => {
                thumbs.current[i] = el;
              }}
              className="carousel__thumb"
              aria-label={`Show photo ${i + 1}: ${photo.caption}`}
              aria-current={i === index ? "true" : undefined}
              onClick={() => move(() => goTo(i))}
            >
              <img src={photo.url} alt="" loading="lazy" decoding="async" draggable={false} />
            </button>
          ))}
        </div>
      )}

      <p className="visually-hidden" aria-live="polite">
        {announce ? `Photo ${index + 1} of ${total}: ${current.caption}` : ""}
      </p>
    </section>
  );
}

