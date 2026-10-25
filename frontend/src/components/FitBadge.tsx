import type { ScoreBreakdown } from "../api/types";
import { describeFit, formatPercent } from "../format";

interface FitBadgeProps {
  score: number;
  breakdown: ScoreBreakdown;
  size?: "small" | "large";
}

export function FitBadge({ score, breakdown, size = "small" }: FitBadgeProps) {
  const exact = describeFit(score, breakdown);
  return (
    <span className={`fit-badge fit-badge--${size}`} title={exact}>
      <span className="fit-badge__value">{formatPercent(score)} fit</span>
      <ScoreBar score={score} className="fit-badge__bar" />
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
