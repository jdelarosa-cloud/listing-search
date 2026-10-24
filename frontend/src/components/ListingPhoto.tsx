import { useState } from "react";

import type { ListingResult, Photo } from "../api/types";
import { addressInitials, formatStatus, hasStatusRibbon, photoAlt } from "../format";

interface ListingPhotoProps {
  photo: Photo | undefined;
  listing: Pick<ListingResult, "address" | "city">;
  loading?: "lazy" | "eager";
}

/** A listing photo, or a neutral block with the address initials when there is none or it fails to load. */
export function ListingPhoto({ photo, listing, loading = "lazy" }: ListingPhotoProps) {
  // Remember which URL failed rather than a boolean, so a reused component
  // that is handed a different photo tries to load it again.
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const [loadedUrl, setLoadedUrl] = useState<string | null>(null);

  if (!photo || failedUrl === photo.url) {
    const label = photo
      ? `${photoAlt(photo.caption, listing)} (photo unavailable)`
      : `No photo available for ${listing.address}, ${listing.city}`;
    return (
      <div className="photo photo--fallback" role="img" aria-label={label}>
        <span aria-hidden="true">{addressInitials(listing.address)}</span>
      </div>
    );
  }

  const loaded = loadedUrl === photo.url;
  return (
    <div className={loaded ? "photo-frame photo-frame--loaded" : "photo-frame shimmer"}>
      <img
        className="photo"
        src={photo.url}
        alt={photoAlt(photo.caption, listing)}
        loading={loading}
        decoding="async"
        onLoad={() => setLoadedUrl(photo.url)}
        onError={() => setFailedUrl(photo.url)}
      />
    </div>
  );
}

/** Pending and sold listings get a small muted label on their photo. */
export function StatusRibbon({ status }: { status: string }) {
  if (!hasStatusRibbon(status)) return null;
  return <span className="status-ribbon">{formatStatus(status)}</span>;
}
