import type { ListingResult } from "../api/types";
import { formatDate, formatNumber, formatPrice, formatStatus, pricePerSqft } from "../format";

export function FactsStrip({ listing }: { listing: ListingResult }) {
  const perSqft = pricePerSqft(listing.price, listing.sqft);
  const facts: Array<[string, string] | null> = [
    ["Beds", formatNumber(listing.bedrooms)],
    ["Baths", formatNumber(listing.bathrooms)],
    ["Sq ft", formatNumber(listing.sqft)],
    perSqft === null ? null : ["Price / sq ft", formatPrice(perSqft)],
    ["Status", formatStatus(listing.status)],
    ["Listed", formatDate(listing.listedDate)],
    ["Listing", `${listing.source} · ${listing.id}`],
  ];
  return (
    <dl className="facts">
      {facts
        .filter((fact) => fact !== null)
        .map(([label, value]) => (
          <div className="facts__item" key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
    </dl>
  );
}
