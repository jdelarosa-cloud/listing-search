import type { ListingDetailResponse } from "../api/types";
import { daysBetween, formatDate, formatNumber, formatPrice, formatScore, plural } from "../format";
import { MatchBadge } from "./MatchBadge";

interface WhyThisMatchProps {
  listing: ListingDetailResponse;
  /** The target budget the listing was scored against, as it appears in the URL ("" when none). */
  targetBudget: string;
}

function budgetSentence(price: number, targetText: string, score: number | null): string {
  if (score === null) {
    return "No target budget was set, so price did not count toward this match. Add one to your search to rank homes by how close they are to it.";
  }
  const target = Number(targetText.trim());
  if (!Number.isFinite(target) || target <= 0) return "Scored on how close the price is to your target budget.";
  const difference = price - target;
  if (difference === 0) return `Priced exactly at your ${formatPrice(target)} target.`;
  const percent = formatNumber((Math.abs(difference) / target) * 100);
  const position = `Priced ${formatPrice(Math.abs(difference))} (${percent}%) ${difference > 0 ? "above" : "below"} your ${formatPrice(target)} target.`;
  return score === 0
    ? `${position} That is too far from your target for price to count toward this match.`
    : `${position} The closer a home is to your target, the higher this score.`;
}

function recencySentence(listedDate: string, referenceDate: string, score: number): string {
  const days = daysBetween(listedDate, referenceDate);
  const listed = formatDate(listedDate);
  if (days === 0) return `Listed on ${listed}: as fresh as a listing gets.`;
  if (score === 0) return `Listed ${plural(days, "day", "days")} ago, on ${listed}: old enough that recency no longer counts toward this match.`;
  return `Listed ${plural(days, "day", "days")} ago, on ${listed}. Newer listings score higher.`;
}

export function WhyThisMatch({ listing, targetBudget }: WhyThisMatchProps) {
  const { budget, recency } = listing.scoreBreakdown;
  const overall =
    budget === null
      ? "With no target budget, your overall match is the recency score alone."
      : "Your overall match blends the two, with budget weighted more heavily than recency.";

  return (
    <section className="why" aria-labelledby="why-title">
      <h2 id="why-title">Why this match</h2>
      <div className="why__total">
        <MatchBadge score={listing.relevanceScore} breakdown={listing.scoreBreakdown} size="large" />
      </div>
      <div className="why__component">
        <h3>
          <span>Budget</span> <span className="why__score">{budget === null ? "Not scored" : formatScore(budget)}</span>
        </h3>
        <p>{budgetSentence(listing.price, targetBudget, budget)}</p>
      </div>
      <div className="why__component">
        <h3>
          <span>Recency</span> <span className="why__score">{formatScore(recency)}</span>
        </h3>
        <p>{recencySentence(listing.listedDate, listing.referenceDate, recency)}</p>
      </div>
      <p className="why__note">
        {overall} Recency is measured from {formatDate(listing.referenceDate)} (today, UTC).
      </p>
    </section>
  );
}
