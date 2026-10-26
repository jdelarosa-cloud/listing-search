export interface Coordinates {
  latitude: number;
  longitude: number;
}

// Mean Earth radius; straight-line ("as the crow flies") miles are all the Map promises.
const EARTH_RADIUS_MILES = 3958.8;

const miles = new Intl.NumberFormat("en-US", { minimumFractionDigits: 1, maximumFractionDigits: 1 });

function radians(degrees: number): number {
  return (degrees * Math.PI) / 180;
}

/** Great-circle distance between two points in miles (the haversine formula). */
export function distanceMiles(a: Coordinates, b: Coordinates): number {
  const dLat = radians(b.latitude - a.latitude);
  const dLon = radians(b.longitude - a.longitude);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(radians(a.latitude)) * Math.cos(radians(b.latitude)) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_MILES * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** "3.2 mi"; anything under a tenth of a mile reads "0.1 mi", never "0.0 mi". */
export function formatMiles(distance: number): string {
  return `${miles.format(Math.max(distance, 0.1))} mi`;
}
