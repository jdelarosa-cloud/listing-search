import type { ListingResult, Photo } from "../api/types";
import { ListingPhoto, StatusRibbon } from "./ListingPhoto";

/** The first photo (the exterior) large, the rest beside it; stacked on narrow screens. */
export function PhotoGallery({ listing }: { listing: ListingResult }) {
  const [main, ...rest] = listing.photos;
  const total = listing.photos.length;
  return (
    <div className={rest.length > 0 ? "gallery gallery--split" : "gallery"}>
      <figure className="gallery__tile gallery__tile--main">
        <ListingPhoto photo={main} listing={listing} loading="eager" />
        <StatusRibbon status={listing.status} />
        {main && <PhotoLabels photo={main} position={1} total={total} />}
      </figure>
      {/* A manifest may list the same file twice, so the URL alone is not a unique key. */}
      {rest.map((photo, index) => (
        <figure className="gallery__tile gallery__tile--side" key={`${photo.url}#${index}`}>
          <ListingPhoto photo={photo} listing={listing} loading="eager" />
          <PhotoLabels photo={photo} position={index + 2} total={total} />
        </figure>
      ))}
    </div>
  );
}

function PhotoLabels({ photo, position, total }: { photo: Photo; position: number; total: number }) {
  return (
    <>
      <figcaption className="gallery__caption">{photo.caption}</figcaption>
      <span className="gallery__counter">
        {position} of {total}
      </span>
    </>
  );
}
