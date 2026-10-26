import type { ListingResult } from "../api/types";
import { formatPrice, priceCut } from "../format";

type Priced = Pick<ListingResult, "price" | "priceChange">;

/** After a price cut, a store-style deal badge: a red "$2,000 off" pill, then "Price cut". Nothing otherwise. */
export function DealBadge({ listing, className }: { listing: Priced; className: string }) {
  const cut = priceCut(listing);
  if (cut === null) return null;
  return (
    <p className={`deal ${className}`}>
      {/* The space keeps the text "$2,000 off Price cut" for screen readers and copying; the flex gap spaces it on screen. */}
      <span className="deal__pill">{formatPrice(cut.off)} off</span>{" "}
      <span className="deal__label">Price cut</span>
    </p>
  );
}

/** The asking price, followed after a cut by the old price struck through: "$450,000 was ~~$452,000~~". */
export function PriceTag({ listing, className }: { listing: Priced; className: string }) {
  const cut = priceCut(listing);
  return (
    <p className={className}>
      {formatPrice(listing.price)}
      {cut && (
        <>
          {" "}
          <span className="price-was">
            was <s>{formatPrice(cut.was)}</s>
          </span>
        </>
      )}
    </p>
  );
}
