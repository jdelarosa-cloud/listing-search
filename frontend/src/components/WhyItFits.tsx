import type { ListingDetailResponse } from "../api/types";
import { daysBetween, formatDate, formatNumber, formatPercent, formatPrice, plural } from "../format";
import { FitBadge, ScoreBar } from "./FitBadge";
import { MiniFitField } from "./MiniFitField";

interface WhyItFitsProps {
  listing: ListingDetailResponse;
}

/** `target` is the server's parsed budget: null exactly when the budget component is unscored. */
function budgetSentence(price: number, target: number | null, score: number | null): string {
  if (target === null || score === null) {
    return "No target budget was set, so price did not count toward this fit. Add one to your search to rank homes by how close they are to it.";
  }
  const difference = price - target;
  if (difference === 0) return `Priced exactly at your ${formatPrice(target)} target.`;
  const percent = formatNumber((Math.abs(difference) / target) * 100);
  const position = `Priced ${formatPrice(Math.abs(difference))} (${percent}%) ${difference > 0 ? "above" : "below"} your ${formatPrice(target)} target.`;
  return score === 0
    ? `${position} That is too far from your target for price to count toward this fit.`
    : `${position} The closer a home is to your target, the higher this score.`;
}

function recencySentence(listedDate: string, referenceDate: string, score: number): string {
  const days = daysBetween(listedDate, referenceDate);
  const listed = formatDate(listedDate);
  if (days === 0) return `Listed on ${listed}: as fresh as a listing gets.`;
  if (score === 0) return `Listed ${plural(days, "day", "days")} ago, on ${listed}: old enough that recency no longer counts toward this fit.`;
  return `Listed ${plural(days, "day", "days")} ago, on ${listed}. Newer listings score higher.`;
}

export function WhyItFits({ listing }: WhyItFitsProps) {
  const { budget, recency } = listing.scoreBreakdown;
  const overall =
    budget === null
      ? "With no target budget, your overall fit is the recency score alone."
      : "Your overall fit blends the two, with budget weighted more heavily than recency.";

  return (
    <section className="why" aria-labelledby="why-title">
      <h2 id="why-title">Why it fits</h2>
      <div className="why__total">
        <FitBadge score={listing.relevanceScore} breakdown={listing.scoreBreakdown} size="large" />
      </div>
      <MiniFitField listing={listing} />
      <div className="why__component">
        <h3>
          <span>Budget</span> <span className="why__score">{budget === null ? "Not scored" : formatPercent(budget)}</span>
        </h3>
        {budget !== null && <ScoreBar score={budget} className="why__bar" />}
        <p>{budgetSentence(listing.price, listing.targetBudget, budget)}</p>
      </div>
      <div className="why__component">
        <h3>
          <span>Recency</span> <span className="why__score">{formatPercent(recency)}</span>
        </h3>
        <ScoreBar score={recency} className="why__bar" />
        <p>{recencySentence(listing.listedDate, listing.referenceDate, recency)}</p>
      </div>
      <p className="why__note">
        {overall} Recency is measured from {formatDate(listing.referenceDate)} (today, UTC).
      </p>
    </section>
  );
}
