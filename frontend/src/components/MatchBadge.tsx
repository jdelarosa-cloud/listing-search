import type { ScoreBreakdown } from "../api/types";
import { describeMatch, formatPercent } from "../format";

interface MatchBadgeProps {
  score: number;
  breakdown: ScoreBreakdown;
  size?: "small" | "large";
}

export function MatchBadge({ score, breakdown, size = "small" }: MatchBadgeProps) {
  const exact = describeMatch(score, breakdown);
  return (
    <span className={`match-badge match-badge--${size}`} title={exact}>
      <span className="match-badge__value">{formatPercent(score)} match</span>
      <ScoreBar score={score} className="match-badge__bar" />
      {/* The title only shows on hover; this gives keyboard and screen-reader users the same exact values. */}
      <span className="visually-hidden">. {exact}</span>
    </span>
  );
}

/** A 0-1 score drawn as a filled track; decorative, the text beside it carries the value. */
export function ScoreBar({ score, className }: { score: number; className: string }) {
  return (
    <span className={`score-bar ${className}`} role="presentation">
      <span className="score-bar__fill" style={{ width: formatPercent(score) }} />
    </span>
  );
}
