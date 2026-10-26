from __future__ import annotations

from datetime import timedelta

from app.dedup import group_homes
from app.search import search_listings
from app.validation import SearchQuery

from .factories import REFERENCE_DATE, make_listing


def keys(page):
    return [item.listing.key for item in page.items]


def test_filters_then_scores_then_sorts_then_paginates():
    listings = [
        make_listing(id="far", price=700_000, city="Reston"),
        make_listing(id="close", price=505_000),
        make_listing(id="exact", price=500_000),
        make_listing(id="mid", price=540_000),
    ]
    query = SearchQuery(city="Springfield", target_budget=500_000, page=1, page_size=2)

    page = search_listings(group_homes(listings), query, REFERENCE_DATE)

    assert keys(page) == ["MLS_A:exact", "MLS_A:close"]
    assert (page.total, page.total_pages) == (3, 2)

    page_two = search_listings(group_homes(listings), SearchQuery(city="Springfield", target_budget=500_000, page=2, page_size=2), REFERENCE_DATE)
    assert keys(page_two) == ["MLS_A:mid"]


def test_sorting_happens_over_the_whole_set_not_per_page():
    # If sorting were per-page, "best" (last in input) could never reach page 1.
    listings = [make_listing(id=f"n{i}", price=600_000) for i in range(10)] + [make_listing(id="best", price=500_000)]
    page = search_listings(group_homes(listings), SearchQuery(target_budget=500_000, page_size=5), REFERENCE_DATE)
    assert keys(page)[0] == "MLS_A:best"


def test_without_budget_newest_comes_first():
    listings = [
        make_listing(id="old", listed_date=REFERENCE_DATE - timedelta(days=60)),
        make_listing(id="new", listed_date=REFERENCE_DATE - timedelta(days=1)),
        make_listing(id="mid", listed_date=REFERENCE_DATE - timedelta(days=30)),
    ]
    page = search_listings(group_homes(listings), SearchQuery(), REFERENCE_DATE)
    assert keys(page) == ["MLS_A:new", "MLS_A:mid", "MLS_A:old"]
    assert all(item.score.budget is None for item in page.items)


def test_no_matches_is_an_empty_page_not_an_error(sample_homes):
    page = search_listings(sample_homes, SearchQuery(city="Nowhere"), REFERENCE_DATE)
    assert page.items == []
    assert (page.total, page.total_pages, page.page) == (0, 0, 1)


def test_page_beyond_the_end_is_empty_with_metadata(sample_homes):
    page = search_listings(sample_homes, SearchQuery(page=99, page_size=10), REFERENCE_DATE)
    assert page.items == []
    assert (page.total, page.total_pages, page.page) == (8, 1, 99)


def test_sample_dataset_ranking_with_budget(sample_homes):
    page = search_listings(sample_homes, SearchQuery(target_budget=500_000, page_size=100), REFERENCE_DATE)
    scores = [item.score.total for item in page.items]
    assert scores == sorted(scores, reverse=True)
    assert len(page.items) == 8
    # Ranking uses unrounded scores: two different totals must never be
    # reported as equal just because they would round the same.
    assert len(set(scores)) == len(scores)
