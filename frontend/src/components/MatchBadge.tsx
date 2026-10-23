import type { ScoreBreakdown } from "../api/types";
import { describeBreakdown, formatScore } from "../format";

interface MatchBadgeProps {
  score: number;
  breakdown: ScoreBreakdown;
  size?: "small" | "large";
}

export function MatchBadge({ score, breakdown, size = "small" }: MatchBadgeProps) {
  return (
    <span className={`match-badge match-badge--${size}`} title={describeBreakdown(breakdown)}>
      <span className="match-badge__label">Match</span> <span className="match-badge__value">{formatScore(score)}</span>
    </span>
  );
}
