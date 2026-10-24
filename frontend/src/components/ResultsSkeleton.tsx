const PLACEHOLDER_CARDS = 6;

/** Placeholder cards in the shape of ListingCard, shown until the first results arrive. */
export function ResultsSkeleton() {
  return (
    <ul className="results-grid results-grid--skeleton" aria-hidden="true">
      {Array.from({ length: PLACEHOLDER_CARDS }, (_, index) => (
        <li className="skeleton-card" key={index} aria-hidden="true">
          <div className="skeleton-card__photo shimmer" />
          <div className="skeleton-card__body">
            <span className="skeleton-card__bar skeleton-card__bar--price shimmer" />
            <span className="skeleton-card__bar skeleton-card__bar--facts shimmer" />
            <span className="skeleton-card__bar skeleton-card__bar--address shimmer" />
          </div>
        </li>
      ))}
    </ul>
  );
}
