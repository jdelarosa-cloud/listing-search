import type { ListingResult } from "../api/types";
import { formatPrice, priceCut } from "../format";

type Priced = Pick<ListingResult, "price" | "priceChange">;
/** `span` where only phrasing content is allowed, such as inside the Map row's button. */
type Tag = "p" | "span";

/** After a price cut, a store-style deal badge: a red "$2,000 off" pill, then "Price cut". Nothing otherwise. */
export function DealBadge({ listing, className, as: Tag = "p" }: { listing: Priced; className: string; as?: Tag }) {
  const cut = priceCut(listing);
  if (cut === null) return null;
  return (
    <Tag className={`deal ${className}`}>
      {/* The space keeps the text "$2,000 off Price cut" for screen readers and copying; the flex gap spaces it on screen. */}
      <span className="deal__pill">{formatPrice(cut.off)} off</span>{" "}
      <span className="deal__label">Price cut</span>
    </Tag>
  );
}

/** The asking price, followed after a cut by the old price struck through: "$450,000 was ~~$452,000~~". */
export function PriceTag({ listing, className, as: Tag = "p" }: { listing: Priced; className: string; as?: Tag }) {
  const cut = priceCut(listing);
  return (
    <Tag className={className}>
      {formatPrice(listing.price)}
      {cut && (
        <>
          {" "}
          <span className="price-was">
            was <s>{formatPrice(cut.was)}</s>
          </span>
        </>
      )}
    </Tag>
  );
}
