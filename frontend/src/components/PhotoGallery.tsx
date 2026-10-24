import type { ListingResult } from "../api/types";
import { ListingPhoto, StatusRibbon } from "./ListingPhoto";

/** The first photo (the exterior) large, the rest beside it; stacked on narrow screens. */
export function PhotoGallery({ listing }: { listing: ListingResult }) {
  const [main, ...rest] = listing.photos;
  return (
    <div className={rest.length > 0 ? "gallery gallery--split" : "gallery"}>
      <div className="gallery__tile gallery__tile--main">
        <ListingPhoto photo={main} listing={listing} loading="eager" />
        <StatusRibbon status={listing.status} />
      </div>
      {/* A manifest may list the same file twice, so the URL alone is not a unique key. */}
      {rest.map((photo, index) => (
        <div className="gallery__tile gallery__tile--side" key={`${photo.url}#${index}`}>
          <ListingPhoto photo={photo} listing={listing} loading="eager" />
        </div>
      ))}
    </div>
  );
}
