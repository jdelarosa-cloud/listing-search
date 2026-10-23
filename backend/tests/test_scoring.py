from __future__ import annotations

from datetime import date, timedelta

import pytest

from app.scoring import (
    BUDGET_TOLERANCE,
    BUDGET_WEIGHT,
    RECENCY_WEIGHT,
    RECENCY_WINDOW_DAYS,
    ScoreBreakdown,
    ScoredListing,
    budget_score,
    rank,
    recency_score,
    score_listing,
)

from .factories import REFERENCE_DATE, make_listing


class TestBudgetScore:
    def test_exact_match_scores_one(self):
        assert budget_score(500_000, 500_000) == 1.0

    def test_linear_falloff_is_symmetric(self):
        assert budget_score(450_000, 500_000) == pytest.approx(0.8)
        assert budget_score(550_000, 500_000) == pytest.approx(0.8)

    def test_hits_zero_at_tolerance(self):
        edge = 500_000 * (1 + BUDGET_TOLERANCE)
        assert budget_score(edge, 500_000) == pytest.approx(0.0)

    def test_never_goes_below_zero(self):
        assert budget_score(5_000_000, 500_000) == 0.0
        assert budget_score(1, 500_000) == 0.0


class TestRecencyScore:
    def test_listed_today_scores_one(self):
        assert recency_score(REFERENCE_DATE, REFERENCE_DATE) == 1.0

    def test_linear_falloff(self):
        half = REFERENCE_DATE - timedelta(days=RECENCY_WINDOW_DAYS // 2)
        assert recency_score(half, REFERENCE_DATE) == pytest.approx(0.5)

    def test_hits_zero_at_window_and_stays_there(self):
        edge = REFERENCE_DATE - timedelta(days=RECENCY_WINDOW_DAYS)
        assert recency_score(edge, REFERENCE_DATE) == 0.0
        assert recency_score(REFERENCE_DATE - timedelta(days=5000), REFERENCE_DATE) == 0.0

    def test_future_date_is_treated_as_listed_today(self):
        future = REFERENCE_DATE + timedelta(days=30)
        assert recency_score(future, REFERENCE_DATE) == 1.0

    def test_reference_date_is_injectable(self):
        listed = date(2026, 1, 1)
        assert recency_score(listed, date(2026, 1, 1)) == 1.0
        assert recency_score(listed, date(2026, 1, 19)) == pytest.approx(0.9)


class TestScoreListing:
    def test_weights_sum_to_one(self):
        assert BUDGET_WEIGHT + RECENCY_WEIGHT == pytest.approx(1.0)

    def test_combines_components_with_weights(self):
        listing = make_listing(price=450_000, listed_date=REFERENCE_DATE - timedelta(days=90))
        breakdown = score_listing(listing, 500_000, REFERENCE_DATE)
        assert breakdown.budget == pytest.approx(0.8)
        assert breakdown.recency == pytest.approx(0.5)
        assert breakdown.total == pytest.approx(0.7 * 0.8 + 0.3 * 0.5)

    def test_perfect_listing_scores_one(self):
        listing = make_listing(price=500_000, listed_date=REFERENCE_DATE)
        assert score_listing(listing, 500_000, REFERENCE_DATE).total == pytest.approx(1.0)

    def test_missing_budget_uses_recency_only(self):
        listing = make_listing(price=999_999, listed_date=REFERENCE_DATE - timedelta(days=18))
        breakdown = score_listing(listing, None, REFERENCE_DATE)
        assert breakdown.budget is None
        assert breakdown.total == breakdown.recency == pytest.approx(0.9)

    def test_total_is_bounded(self, sample_listings):
        for listing in sample_listings:
            for budget in (None, 1.0, 400_000.0, 10_000_000.0):
                total = score_listing(listing, budget, REFERENCE_DATE).total
                assert 0.0 <= total <= 1.0


class TestRank:
    def scored(self, **overrides):
        listing = make_listing(**overrides)
        return ScoredListing(listing, score_listing(listing, 500_000, REFERENCE_DATE))

    @staticmethod
    def tied(total: float, **overrides):
        """A ScoredListing with a hand-set total, to test tie-breaking in isolation."""
        listing = make_listing(**overrides)
        return ScoredListing(listing, ScoreBreakdown(budget=None, recency=total, total=total))

    def test_higher_score_first(self):
        close = self.scored(id="close", price=500_000)
        far = self.scored(id="far", price=600_000)
        assert [i.listing.id for i in rank([far, close])] == ["close", "far"]

    def test_uses_unrounded_score(self):
        a = self.tied(0.85001, id="a")
        b = self.tied(0.85000, id="b", listed_date=REFERENCE_DATE + timedelta(days=1))
        # b is newer, but a's score is (very slightly) higher, so a still wins.
        assert [i.listing.id for i in rank([b, a])] == ["a", "b"]

    def test_float_noise_between_mathematically_equal_scores_is_still_a_tie(self):
        # 0.7*1.0 + 0.3*(1 - 4/180) and 0.7*b + 0.3*1.0, with b chosen so the two
        # are algebraically equal, evaluate to these two adjacent doubles. The
        # older listing is given the (one-ulp) higher float: without rounding in
        # rank_key that noise, not the documented newer-first rule, would win.
        older = self.tied(0.9933333333333334, id="older", listed_date=REFERENCE_DATE - timedelta(days=4))
        newer = self.tied(0.9933333333333333, id="newer", listed_date=REFERENCE_DATE)
        assert older.score.total > newer.score.total  # the noise is real
        assert [i.listing.id for i in rank([older, newer])] == ["newer", "older"]

    def test_reported_total_is_not_rounded_by_ranking(self):
        item = self.tied(0.123456789012345, id="x")
        assert rank([item])[0].score.total == 0.123456789012345

    def test_tie_broken_by_newer_listed_date(self):
        older = self.tied(0.5, id="older", listed_date=REFERENCE_DATE - timedelta(days=10))
        newer = self.tied(0.5, id="newer", listed_date=REFERENCE_DATE - timedelta(days=1))
        assert [i.listing.id for i in rank([older, newer])] == ["newer", "older"]

    def test_tie_on_score_and_date_broken_by_source_ascending(self):
        b = self.tied(0.5, id="1", source="MLS_B")
        a = self.tied(0.5, id="1", source="MLS_A")
        assert [i.listing.key for i in rank([b, a])] == ["MLS_A:1", "MLS_B:1"]

    def test_tie_on_score_date_and_source_broken_by_id_ascending(self):
        second = self.tied(0.5, id="B", source="MLS_A")
        first = self.tied(0.5, id="A", source="MLS_A")
        assert [i.listing.key for i in rank([second, first])] == ["MLS_A:A", "MLS_A:B"]

    def test_ranking_is_deterministic_regardless_of_input_order(self):
        items = [self.scored(id=str(i), source="MLS_A", price=500_000) for i in range(5)]
        assert [i.listing.id for i in rank(list(reversed(items)))] == ["0", "1", "2", "3", "4"]
        assert [i.listing.id for i in rank(items)] == ["0", "1", "2", "3", "4"]
