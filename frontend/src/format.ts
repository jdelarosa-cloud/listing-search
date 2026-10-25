import type { ListingResult, ScoreBreakdown } from "./api/types";

const currency = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });
const decimal = new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 });
// listedDate / referenceDate are calendar dates; formatting them in the
// viewer's local zone would show the previous day west of UTC.
const calendarDate = new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeZone: "UTC" });

const DAY_MS = 86_400_000;

// Same plain-decimal rule the API validates numbers with: text it would reject is shown as typed.
const PLAIN_NUMBER = /^[+-]?(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)$/;

export function formatPrice(price: number): string {
  return currency.format(price);
}

export function formatNumber(value: number): string {
  return decimal.format(value);
}

/** A money value typed into the search: "$500,000" when it is a plain number, else the text as typed. */
export function formatMoneyText(text: string): string {
  const trimmed = text.trim();
  return PLAIN_NUMBER.test(trimmed) ? formatPrice(Number(trimmed)) : trimmed;
}

/** Whole dollars per square foot, or null when the size is unknown. */
export function pricePerSqft(price: number, sqft: number): number | null {
  return sqft > 0 ? Math.round(price / sqft) : null;
}

/** "$362/sq ft". */
export function formatPricePerSqft(price: number, sqft: number): string | null {
  const perSqft = pricePerSqft(price, sqft);
  return perSqft === null ? null : `${formatPrice(perSqft)}/sq ft`;
}

/** Scores are kept unrounded by the API; rounding happens only here, for display. */
export function formatScore(score: number): string {
  return score.toFixed(3);
}

/** "85%": a 0-1 score as a whole percent. */
export function formatPercent(score: number): string {
  return `${Math.round(score * 100)}%`;
}

/** "Match 0.845: budget 0.900, recency 0.717", the exact values behind a percent badge. */
export function describeMatch(score: number, breakdown: ScoreBreakdown): string {
  const budgetPart = breakdown.budget === null ? "budget n/a (no target budget)" : `budget ${formatScore(breakdown.budget)}`;
  return `Match ${formatScore(score)}: ${budgetPart}, recency ${formatScore(breakdown.recency)}`;
}

export function formatDate(isoDate: string): string {
  return calendarDate.format(new Date(`${isoDate}T00:00:00Z`));
}

/** Whole days from `from` to `to` (both YYYY-MM-DD), never negative, matching the API's recency rule. */
export function daysBetween(from: string, to: string): number {
  return Math.max(0, Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS));
}

export function plural(count: number, one: string, many: string): string {
  return `${formatNumber(count)} ${count === 1 ? one : many}`;
}

export function formatStatus(status: string): string {
  return status.charAt(0).toUpperCase() + status.slice(1);
}

const RIBBON_STATUSES = new Set(["pending", "sold"]);

export function hasStatusRibbon(status: string): boolean {
  return RIBBON_STATUSES.has(status.toLowerCase());
}

/** "Exterior of 456 Oak Ave, Springfield". */
export function photoAlt(caption: string, listing: Pick<ListingResult, "address" | "city">): string {
  return `${caption} of ${listing.address}, ${listing.city}`;
}

/** "456 Oak Ave" -> "OA": the first letters of the first two words that start with a letter. */
export function addressInitials(address: string): string {
  const words = address.split(/[\s,]+/).filter((word) => /^[A-Za-z]/.test(word));
  const letters = words
    .slice(0, 2)
    .map((word) => word.charAt(0).toUpperCase())
    .join("");
  return letters || address.trim().charAt(0).toUpperCase() || "?";
}

export function listingPath(listing: Pick<ListingResult, "source" | "id">): string {
  return `/listing/${encodeURIComponent(listing.source)}/${encodeURIComponent(listing.id)}`;
}

export function mapUrl(latitude: number, longitude: number): string {
  return `https://www.openstreetmap.org/?mlat=${latitude}&mlon=${longitude}#map=17/${latitude}/${longitude}`;
}

export function mapEmbedUrl(latitude: number, longitude: number): string {
  const bbox = [longitude - 0.0045, latitude - 0.0025, longitude + 0.0045, latitude + 0.0025].map((n) => n.toFixed(6)).join("%2C");
  const marker = `${latitude.toFixed(6)}%2C${longitude.toFixed(6)}`;
  return `https://www.openstreetmap.org/export/embed.html?bbox=${bbox}&layer=mapnik&marker=${marker}`;
}
