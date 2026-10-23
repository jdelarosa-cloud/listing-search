import type { ListingResult } from "../api/types";

const currency = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });

/** Scores are kept unrounded by the API; rounding happens only here, for display. */
export function formatScore(score: number): string {
  return score.toFixed(3);
}

function describeBreakdown(listing: ListingResult): string {
  const { budget, recency } = listing.scoreBreakdown;
  const budgetPart = budget === null ? "budget: n/a (no target budget)" : `budget: ${formatScore(budget)}`;
  return `${budgetPart}, recency: ${formatScore(recency)}`;
}

export function ResultsTable({ listings }: { listings: ListingResult[] }) {
  return (
    <table className="results">
      <caption className="visually-hidden">Search results</caption>
      <thead>
        <tr>
          <th scope="col">Address</th>
          <th scope="col">Price</th>
          <th scope="col">Bedrooms</th>
          <th scope="col">Relevance</th>
        </tr>
      </thead>
      <tbody>
        {listings.map((listing) => (
          <tr key={listing.key}>
            <td>
              <div className="results__address">{listing.address}</div>
              <div className="results__meta">
                {listing.city}, {listing.state} {listing.zip} · listed {listing.listedDate} · {listing.status} · {listing.source} #{listing.id}
              </div>
            </td>
            <td>{currency.format(listing.price)}</td>
            <td>{listing.bedrooms}</td>
            <td>
              <span title={describeBreakdown(listing)}>{formatScore(listing.relevanceScore)}</span>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
