import type { LayoutMode } from "../searchState";

const PLACEHOLDER_CARDS = 6;
const PLACEHOLDER_ROWS = 6;

/** Placeholders in the shape of the chosen layout, shown until the first results arrive. */
export function ResultsSkeleton({ layout }: { layout: LayoutMode }) {
  if (layout === "grid") {
    return (
      <ul className="card-grid" aria-hidden="true">
        {Array.from({ length: PLACEHOLDER_CARDS }, (_, index) => (
          <li className="skeleton-card" key={index}>
            <div className="skeleton-card__photo shimmer" />
            <div className="skeleton-card__body">
              <span className="skeleton-row__bar skeleton-row__bar--address shimmer" />
              <span className="skeleton-row__bar skeleton-row__bar--place shimmer" />
              <span className="skeleton-row__bar skeleton-row__bar--price shimmer" />
              <span className="skeleton-row__bar skeleton-row__bar--facts shimmer" />
            </div>
          </li>
        ))}
      </ul>
    );
  }
  return (
    <ul className="index-list index-list--skeleton" aria-hidden="true">
      {Array.from({ length: PLACEHOLDER_ROWS }, (_, index) => (
        <li className="skeleton-line" key={index}>
          <div className="skeleton-line__photo shimmer" />
          <div className="skeleton-line__text">
            <span className="skeleton-row__bar skeleton-row__bar--address shimmer" />
            <span className="skeleton-row__bar skeleton-row__bar--facts shimmer" />
          </div>
        </li>
      ))}
    </ul>
  );
}

/** A hairline box the size of the map, shown until the first Map results arrive. */
export function MapSkeleton() {
  return <div className="map-skeleton shimmer" aria-hidden="true" />;
}
