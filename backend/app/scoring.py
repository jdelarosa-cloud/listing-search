"""Relevance scoring and ranking.

Score = BUDGET_WEIGHT * budget_score + RECENCY_WEIGHT * recency_score

Both components are in [0, 1], and the weights sum to 1, so the total is in
[0, 1] too (1.0 = priced exactly at the target budget and listed today).

budget_score (unit: fraction of targetBudget)
    distance = |price - targetBudget| / targetBudget
    score    = max(0, 1 - distance / BUDGET_TOLERANCE)
    A listing priced at the target scores 1.0; one that is BUDGET_TOLERANCE
    (50%) or more away from the target scores 0. The fall-off is linear and
    symmetric: being under budget is not treated as better than being over,
    because "target" means the price the buyer actually wants, not a ceiling
    (maxPrice is the ceiling filter).

recency_score (unit: days)
    days_old = reference_date - listedDate, floored at 0
    score    = max(0, 1 - days_old / RECENCY_WINDOW_DAYS)
    Listed today scores 1.0; listed RECENCY_WINDOW_DAYS (180) or more days ago
    scores 0. A listing dated in the future is treated as "listed today"
    (days_old clamped to 0) rather than rewarded for being impossible.

When targetBudget is omitted, there is nothing to compare prices to, so the
score is the recency_score alone (budget component reported as None).

reference_date is injected by the caller (the API passes today's UTC date;
tests pass a fixed date) so scoring is deterministic.

Ranking is by the total score, descending, then listedDate descending (newer
first), then source ascending, then id ascending. The last two make the order
fully deterministic for ties. For the purpose of deciding "tied", totals are
compared at SCORE_PRECISION decimal places: two listings whose scores are
mathematically equal can still differ in the last bits of their float
representation (0.7 * b1 + 0.3 * r1 vs 0.7 * b2 + 0.3 * r2), and without the
rounding that noise would silently decide the order instead of the documented
tie-breakers. The reported relevanceScore itself is never rounded.
"""

from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass
from datetime import date
from fractions import Fraction

from .models import Listing

BUDGET_WEIGHT = 0.7
RECENCY_WEIGHT = 0.3
BUDGET_TOLERANCE = 0.5  # fraction of targetBudget at which budget_score hits 0
RECENCY_WINDOW_DAYS = 180  # age at which recency_score hits 0
SCORE_PRECISION = 9  # decimal places at which two totals count as tied (ranking only)


@dataclass(frozen=True)
class ScoreBreakdown:
    budget: float | None  # None when targetBudget was not supplied
    recency: float
    total: float


@dataclass(frozen=True)
class ScoredListing:
    listing: Listing
    score: ScoreBreakdown
    also_listed: tuple[Listing, ...] = ()


def budget_score(price: float, target_budget: float) -> float:
    distance = abs(price - target_budget) / target_budget
    return max(0.0, 1.0 - distance / BUDGET_TOLERANCE)


def recency_score(listed_date: date, reference_date: date) -> float:
    days_old = max(0, (reference_date - listed_date).days)
    return max(0.0, 1.0 - days_old / RECENCY_WINDOW_DAYS)


def score_listing(listing: Listing, target_budget: float | None, reference_date: date) -> ScoreBreakdown:
    recency = recency_score(listing.listed_date, reference_date)
    if target_budget is None:
        return ScoreBreakdown(budget=None, recency=recency, total=recency)
    budget = budget_score(listing.price, target_budget)
    total = BUDGET_WEIGHT * budget + RECENCY_WEIGHT * recency
    return ScoreBreakdown(budget=budget, recency=recency, total=total)


def rank_key(item: ScoredListing) -> tuple[float, int, str, str]:
    """Sort key: best score first, then newest, then source, then id.

    The total is rounded here, and only here, so that float noise between
    mathematically equal scores cannot pre-empt the tie-breakers.
    """
    return (
        -round(item.score.total, SCORE_PRECISION),
        -item.listing.listed_date.toordinal(),
        item.listing.source,
        item.listing.id,
    )


def rank(items: list[ScoredListing]) -> list[ScoredListing]:
    return sorted(items, key=rank_key)


def _sort_key(sort: str) -> Callable[[ScoredListing], tuple[object, ...]]:
    if sort == "price_asc":
        return lambda item: (item.listing.price,)
    if sort == "price_desc":
        return lambda item: (-item.listing.price,)
    if sort == "newest":
        return lambda item: (-item.listing.listed_date.toordinal(),)
    if sort == "size_desc":
        return lambda item: (-item.listing.sqft,)
    if sort == "price_per_sqft_asc":
        # Exact quotient; homes without a meaningful sqft go after all others.
        return lambda item: (
            (0, Fraction(item.listing.price) / item.listing.sqft)
            if item.listing.sqft > 0
            else (1, Fraction(0)),
        )
    raise ValueError(f"unknown sort: {sort}")


def order(items: list[ScoredListing], sort: str = "fit") -> list[ScoredListing]:
    """Total, deterministic order: the chosen key, then the full fit rank_key."""
    if sort == "fit":
        return rank(items)
    primary = _sort_key(sort)
    return sorted(items, key=lambda item: (primary(item), rank_key(item)))
