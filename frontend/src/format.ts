import type { ListingResult, ScoreBreakdown } from "./api/types";

const currency = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });
const decimal = new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 });
// listedDate / referenceDate are calendar dates; formatting them in the
// viewer's local zone would show the previous day west of UTC.
const calendarDate = new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeZone: "UTC" });

const DAY_MS = 86_400_000;

// Same plain-decimal rule the API validates numbers with: text it would reject is shown as typed.
const PLAIN_NUMBER = /^[+-]?(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)$/;

// Each whitespace run is tied to the token that must follow it, so a failed match cannot split a run of spaces
// several ways and backtrack (a sign plus thousands of spaces stays linear). Groups: sign, sign after "$", number, suffix.
const MONEY_SHORTHAND = /^([+-]?)(?:\s*\$)?(?:\s*([+-]))?\s*((?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d*)?|\.\d+)(?:\s*([km]))?$/i;

/**
 * What a person types into a money blank ("60k", "$60,000", "1.2m") as the plain decimal the API accepts. The
 * decimal point is moved in the digit string, never multiplied as a float, so "1.2m" is exactly "1200000".
 * Text that is not recognisably money is returned trimmed and otherwise unchanged, so the API rejects it with
 * its own message and nothing here invents a value.
 */
export function normalizeMoney(text: string): string {
  const trimmed = text.trim();
  const match = MONEY_SHORTHAND.exec(trimmed);
  if (!match || (match[1] && match[2])) return trimmed;
  const [, signBefore, signAfter, number, suffix] = match;
  const [whole, fraction = ""] = number.replace(/,/g, "").split(".");
  const shift = !suffix ? 0 : suffix.toLowerCase() === "k" ? 3 : 6;
  const digits = (whole + fraction).padEnd(whole.length + shift, "0");
  const point = whole.length + shift;
  const integer = digits.slice(0, point).replace(/^0+(?=\d)/, "") || "0";
  const decimals = digits.slice(point).replace(/0+$/, "");
  return `${signBefore || signAfter || ""}${integer}${decimals ? `.${decimals}` : ""}`;
}

/**
 * The budget a text stands for when the API would accept it and score against it: a finite plain decimal
 * above zero, surrounding spaces ignored and shorthand like "60k" read first. Null otherwise, including for "1e5" or "0x10", which Number() would read
 * but the API rejects. The same text converts to the same double here as in the API's float().
 */
export function parsePositiveBudget(text: string): number | null {
  const trimmed = normalizeMoney(text);
  if (!PLAIN_NUMBER.test(trimmed)) return null;
  const value = Number(trimmed);
  return Number.isFinite(value) && value > 0 ? value : null;
}

export function formatPrice(price: number): string {
  return currency.format(price);
}

export function formatNumber(value: number): string {
  return decimal.format(value);
}

/** A money value typed into the search: "$500,000" when it is a plain number, else the text as typed. */
export function formatMoneyText(text: string): string {
  const normalized = normalizeMoney(text);
  return PLAIN_NUMBER.test(normalized) ? formatPrice(Number(normalized)) : normalized;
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

/** "Fit 0.845: budget 0.900, recency 0.717", the exact values behind a percent badge. */
export function describeFit(score: number, breakdown: ScoreBreakdown): string {
  const budgetPart = breakdown.budget === null ? "budget n/a (no target budget)" : `budget ${formatScore(breakdown.budget)}`;
  return `Fit ${formatScore(score)}: ${budgetPart}, recency ${formatScore(breakdown.recency)}`;
}

/** "$25k", "$800", "$1.2M": a price gap short enough for a one-line reason. */
export function formatCompactMoney(amount: number): string {
  const value = Math.abs(amount);
  // Round to the shown precision first, so 999,500 reads "$1M" and not "$1000k".
  if (Math.round(value / 1_000) >= 1_000) return `$${(Math.round(value / 100_000) / 10).toFixed(1).replace(/\.0$/, "")}M`;
  if (value >= 999.5) return `$${Math.round(value / 1_000)}k`;
  return `$${Math.round(value)}`;
}

/** "listed today", "listed 1 day ago", "listed 51 days ago". */
export function describeListed(days: number): string {
  if (days === 0) return "listed today";
  return `listed ${days} ${days === 1 ? "day" : "days"} ago`;
}

export type ReasonTone = "over" | "under" | "exact" | "none";

/**
 * Why a home scored as it did, in a line: how far its price is from the target
 * budget and how long ago it was listed. `target` is null when no budget was
 * scored, and the line is then just the age.
 */
export function describeReason(price: number, listedDate: string, referenceDate: string, target: number | null): { text: string; tone: ReasonTone } {
  const listed = describeListed(daysBetween(listedDate, referenceDate));
  if (target === null) return { text: listed, tone: "none" };
  const difference = price - target;
  if (difference === 0) return { text: `on budget · ${listed}`, tone: "exact" };
  const gap = `${formatCompactMoney(difference)} ${difference > 0 ? "over" : "under"}`;
  return { text: `${gap} · ${listed}`, tone: difference > 0 ? "over" : "under" };
}

/**
 * "On MLS_A and MLS_B" for a home on more than one feed; null for a home on one feed, so those read exactly as
 * before. The listing's own source comes first. A price cut is shown apart from this line (`priceCut`, PriceTag.tsx).
 */
export function describeSources(listing: Pick<ListingResult, "source" | "alsoListed">): string | null {
  if (listing.alsoListed.length === 0) return null;
  const sources = [listing.source, ...listing.alsoListed.map((other) => other.source)];
  const names = sources.length === 2 ? sources.join(" and ") : `${sources.slice(0, -1).join(", ")} and ${sources[sources.length - 1]}`;
  return `On ${names}`;
}

/** A fall from the home's previous price: the amount off and the old price. Null when the price did not fall. */
export function priceCut(listing: Pick<ListingResult, "price" | "priceChange">): { off: number; was: number } | null {
  const { priceChange } = listing;
  if (priceChange === null || priceChange >= 0) return null;
  return { off: -priceChange, was: listing.price - priceChange };
}

/** "Up $5,000 from $465,000" after a price rise; null otherwise. Only the detail page shows it; cards stay quiet. */
export function describePriceRise(listing: Pick<ListingResult, "price" | "priceChange">): string | null {
  const { priceChange } = listing;
  if (priceChange === null || priceChange <= 0) return null;
  return `Up ${formatPrice(priceChange)} from ${formatPrice(listing.price - priceChange)}`;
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

/**
 * "Showing the 4 homes from your previous search"; "Showing the 10 homes from your previous search, ranked 11–20
 * of 25": a page of results kept on screen after a request failed, never passed off as every match.
 */
export function describePreviousHomes(count: number, firstRank: number, total: number, ranked = true): string {
  const shown = `Showing the ${plural(count, "home", "homes")} from your previous search`;
  if (count >= total || !ranked) return shown;
  const last = firstRank + count - 1;
  const ranks = count === 1 ? formatNumber(firstRank) : `${formatNumber(firstRank)}–${formatNumber(last)}`;
  return `${shown}, ranked ${ranks} of ${formatNumber(total)}`;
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

/** "3 bd · 2 ba · 1,450 sq ft · $362/sq ft", the facts line of a result row. */
export function describeFacts(listing: Pick<ListingResult, "bedrooms" | "bathrooms" | "sqft" | "price">): string {
  const parts = [`${formatNumber(listing.bedrooms)} bd`, `${formatNumber(listing.bathrooms)} ba`, `${formatNumber(listing.sqft)} sq ft`];
  const perSqft = formatPricePerSqft(listing.price, listing.sqft);
  if (perSqft) parts.push(perSqft);
  return parts.join(" · ");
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
