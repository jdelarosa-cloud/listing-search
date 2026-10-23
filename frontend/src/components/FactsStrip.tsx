import type { ListingResult } from "../api/types";
import { formatDate, formatNumber, formatStatus } from "../format";

export function FactsStrip({ listing }: { listing: ListingResult }) {
  const facts: Array<[string, string]> = [
    ["Beds", formatNumber(listing.bedrooms)],
    ["Baths", formatNumber(listing.bathrooms)],
    ["Sq ft", formatNumber(listing.sqft)],
    ["Status", formatStatus(listing.status)],
    ["Listed", formatDate(listing.listedDate)],
    ["Listing", `${listing.source} · ${listing.id}`],
  ];
  return (
    <dl className="facts">
      {facts.map(([label, value]) => (
        <div className="facts__item" key={label}>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}
