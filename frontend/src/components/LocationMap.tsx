import { useState } from "react";

import type { ListingResult } from "../api/types";
import { mapEmbedUrl, mapUrl } from "../format";

interface LocationMapProps {
  listing: Pick<ListingResult, "address" | "city" | "latitude" | "longitude">;
}

/** OpenStreetMap's own embed page, so there is no key, library or tile policy to carry. */
export function LocationMap({ listing }: LocationMapProps) {
  const src = mapEmbedUrl(listing.latitude, listing.longitude);
  const [loadedSrc, setLoadedSrc] = useState<string | null>(null);
  const loaded = loadedSrc === src;

  return (
    <figure className="location-map">
      <div className={loaded ? "location-map__frame location-map__frame--loaded" : "location-map__frame shimmer"}>
        <iframe
          src={src}
          title={`Map of ${listing.address}, ${listing.city}`}
          loading="lazy"
          referrerPolicy="no-referrer"
          sandbox="allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox"
          onLoad={() => setLoadedSrc(src)}
        />
      </div>
      <figcaption className="location-map__caption">
        <span className="location-map__coords">
          {listing.latitude}, {listing.longitude}
        </span>
        <a href={mapUrl(listing.latitude, listing.longitude)} target="_blank" rel="noopener noreferrer">
          Open larger map<span className="visually-hidden"> (opens in a new tab)</span>
        </a>
      </figcaption>
    </figure>
  );
}
