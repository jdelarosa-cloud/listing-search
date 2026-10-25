const PLACEHOLDER_ROWS = 6;

/** Placeholder rows in the shape of ListingRow, shown until the first results arrive. */
export function ResultsSkeleton() {
  return (
    <ul className="index-list index-list--skeleton" aria-hidden="true">
      {Array.from({ length: PLACEHOLDER_ROWS }, (_, index) => (
        <li className="skeleton-row" key={index}>
          <span className="skeleton-row__no shimmer" />
          <div className="skeleton-row__photo shimmer" />
          <div className="skeleton-row__main">
            <span className="skeleton-row__bar skeleton-row__bar--address shimmer" />
            <span className="skeleton-row__bar skeleton-row__bar--place shimmer" />
            <span className="skeleton-row__bar skeleton-row__bar--facts shimmer" />
          </div>
          <div className="skeleton-row__side">
            <span className="skeleton-row__bar skeleton-row__bar--price shimmer" />
            <span className="skeleton-row__bar skeleton-row__bar--fit shimmer" />
          </div>
        </li>
      ))}
    </ul>
  );
}
