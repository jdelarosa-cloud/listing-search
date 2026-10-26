from __future__ import annotations

import json
from datetime import timedelta
from pathlib import Path

import pytest

from app.scoring import ScoreBreakdown, ScoredListing, order, rank, score_listing
from app.dedup import group_homes
from app.search import search_listings
from app.validation import SORT_OPTIONS, SearchQuery

from .factories import REFERENCE_DATE, make_listing

# The frontend's orderListings test reads this same file, so the two orderings are checked against one set of lists.
FIXTURE_PATH = Path(__file__).resolve().parents[2] / "frontend" / "src" / "sortOrders.fixture.json"


def scored(**overrides) -> ScoredListing:
    listing = make_listing(**overrides)
    return ScoredListing(listing, score_listing(listing, 500_000, REFERENCE_DATE))


def tied(total: float, **overrides) -> ScoredListing:
    return ScoredListing(make_listing(**overrides), ScoreBreakdown(budget=None, recency=total, total=total))


def ids(items: list[ScoredListing]) -> list[str]:
    return [item.listing.id for item in items]


def test_fit_is_the_existing_rank():
    items = [scored(id="far", price=700_000), scored(id="near", price=500_000)]
    assert order(items, "fit") == rank(items)


def test_unknown_sort_is_rejected():
    with pytest.raises(ValueError):
        order([scored()], "bogus")


def test_price_ascending_and_descending():
    items = [scored(id="mid", price=500_000), scored(id="low", price=300_000), scored(id="high", price=900_000)]
    assert ids(order(items, "price_asc")) == ["low", "mid", "high"]
    assert ids(order(items, "price_desc")) == ["high", "mid", "low"]


def test_newest_first():
    items = [
        scored(id="old", listed_date=REFERENCE_DATE - timedelta(days=40)),
        scored(id="new", listed_date=REFERENCE_DATE - timedelta(days=1)),
        scored(id="mid", listed_date=REFERENCE_DATE - timedelta(days=10)),
    ]
    assert ids(order(items, "newest")) == ["new", "mid", "old"]


def test_largest_first():
    items = [scored(id="small", sqft=800), scored(id="big", sqft=3000), scored(id="mid", sqft=1500)]
    assert ids(order(items, "size_desc")) == ["big", "mid", "small"]


def test_price_per_sqft_ascending_with_no_sqft_last_in_fit_order():
    items = [
        scored(id="dear", price=600_000, sqft=1000),
        scored(id="cheap", price=300_000, sqft=1500),
        scored(id="none_far", price=100_000, sqft=0, listed_date=REFERENCE_DATE - timedelta(days=30)),
        scored(id="none_near", price=900_000, sqft=0),
    ]
    assert ids(order(items, "price_per_sqft_asc")) == ["cheap", "dear", "none_near", "none_far"]


@pytest.mark.parametrize("sort", [s for s in SORT_OPTIONS if s != "fit"])
def test_ties_fall_back_to_the_full_fit_order(sort):
    # Every sort key is equal (price, sqft, date, quotient); only the fit rank_key's source and id tiebreakers differ.
    items = [
        scored(id="b", source="MLS_B"),
        scored(id="c", source="MLS_A"),
        scored(id="a", source="MLS_A"),
    ]
    assert [i.listing.key for i in order(items, sort)] == ["MLS_A:a", "MLS_A:c", "MLS_B:b"]
    assert [i.listing.key for i in order(list(reversed(items)), sort)] == ["MLS_A:a", "MLS_A:c", "MLS_B:b"]


def test_equal_price_ties_go_to_the_better_fit():
    near = scored(id="near", price=500_000)
    far_but_same_price = scored(id="same", price=500_000, listed_date=REFERENCE_DATE - timedelta(days=90))
    assert far_but_same_price.score.total < near.score.total
    assert ids(order([far_but_same_price, near], "price_asc")) == ["near", "same"]
    assert ids(order([far_but_same_price, near], "price_desc")) == ["near", "same"]


def test_equal_dates_for_newest_fall_to_score_then_source_and_id():
    a = scored(id="a", price=500_000)
    b = scored(id="b", price=520_000)
    c = scored(id="c", price=600_000)
    assert ids(order([c, b, a], "newest")) == ["a", "b", "c"]


def test_equal_sizes_fall_to_fit_order():
    a = scored(id="a", price=500_000, sqft=1200)
    b = scored(id="b", price=560_000, sqft=1200)
    assert ids(order([b, a], "size_desc")) == ["a", "b"]


def test_price_per_sqft_ties_in_the_exact_quotient_fall_to_fit_order():
    # 500/sq ft three ways, none of them the same price or size.
    items = [
        scored(id="x", price=1_000_000, sqft=2000),
        scored(id="y", price=250_000, sqft=500),
        scored(id="z", price=500_000, sqft=1000),
    ]
    assert ids(order(items, "price_per_sqft_asc")) == ["z", "x", "y"]


def test_price_per_sqft_uses_the_exact_quotient_not_a_rounded_one():
    # 333333/1000 = 333.333 and 333334/1000 = 333.334 round to the same two decimals; the exact quotient still separates them.
    low = scored(id="low", price=333_333, sqft=1000, listed_date=REFERENCE_DATE - timedelta(days=100))
    high = scored(id="high", price=333_334, sqft=1000)
    assert ids(order([high, low], "price_per_sqft_asc")) == ["low", "high"]


def test_fit_float_noise_stays_a_tie_under_another_sort():
    older = tied(0.9933333333333334, id="older", listed_date=REFERENCE_DATE - timedelta(days=4), price=1)
    newer = tied(0.9933333333333333, id="newer", listed_date=REFERENCE_DATE, price=1)
    assert ids(order([older, newer], "price_asc")) == ["newer", "older"]


def test_pagination_with_a_sort_continues_the_same_sorted_list():
    listings = group_homes([make_listing(id=f"h{i:02d}", price=100_000 + 7_000 * ((i * 5) % 11)) for i in range(11)])
    query = dict(sort="price_asc", page_size=4)
    pages = [search_listings(listings, SearchQuery(page=p, **query), REFERENCE_DATE) for p in (1, 2, 3)]
    whole = search_listings(listings, SearchQuery(sort="price_asc", page_size=100), REFERENCE_DATE)
    stitched = [i.listing.key for page in pages for i in page.items]
    assert stitched == [i.listing.key for i in whole.items]
    prices = [i.listing.price for page in pages for i in page.items]
    assert prices == sorted(prices)
    assert [len(p.items) for p in pages] == [4, 4, 3]


def _minimal(item: ScoredListing) -> dict:
    listing = item.listing
    return {
        "key": listing.key,
        "id": listing.id,
        "source": listing.source,
        "price": listing.price,
        "sqft": listing.sqft,
        "listedDate": listing.listed_date.isoformat(),
        "relevanceScore": item.score.total,
    }


def _tie_heavy_listings():
    d = REFERENCE_DATE
    return [
        make_listing(id="t1", source="MLS_A", price=500_000, sqft=1000, listed_date=d),
        make_listing(id="t2", source="MLS_B", price=500_000, sqft=1000, listed_date=d),
        make_listing(id="t3", source="MLS_A", price=500_000, sqft=1000, listed_date=d),
        make_listing(id="t4", source="MLS_A", price=250_000, sqft=500, listed_date=d - timedelta(days=9)),
        make_listing(id="t5", source="MLS_A", price=1_000_000, sqft=2000, listed_date=d - timedelta(days=9)),
        make_listing(id="t6", source="MLS_A", price=100_000, sqft=0, listed_date=d - timedelta(days=20)),
        make_listing(id="t7", source="MLS_B", price=90_000, sqft=0, listed_date=d),
        make_listing(id="t8", source="MLS_A", price=300_000, sqft=1500, listed_date=d - timedelta(days=5)),
        make_listing(id="t9", source="MLS_A", price=500_000, sqft=1000, listed_date=d - timedelta(days=5)),
        make_listing(id="t10", source="MLS_A", price=400_000, sqft=1500, listed_date=d - timedelta(days=5)),
        make_listing(id="t11", source="MLS_B", price=400_000, sqft=1500, listed_date=d - timedelta(days=5)),
    ]


def _fractional_listings():
    # f1 / f2 and f3 / f4 are each $315.55 and $348.02 a sq ft as decimals, but not as the doubles the prices are:
    # Fraction(price) / sqft puts f1 before f2 and f3 before f4, while the doubles' cross products are equal
    # (493520.2 * 1746 == 550950.3 * 1564 in floating point), so comparing those would fall to the fit order,
    # which here puts f2 and f4 first. f5 / f6 and f7 / f8 are exact ties (a price doubled with its size), and
    # f9 / f10 differ by a cent and have no size.
    d = REFERENCE_DATE
    return [
        make_listing(id="f1", source="MLS_A", price=493_520.2, sqft=1564, listed_date=d - timedelta(days=120)),
        make_listing(id="f2", source="MLS_A", price=550_950.3, sqft=1746, listed_date=d),
        make_listing(id="f3", source="MLS_B", price=494_536.42, sqft=1421, listed_date=d - timedelta(days=150)),
        make_listing(id="f4", source="MLS_B", price=468_086.9, sqft=1345, listed_date=d),
        make_listing(id="f5", source="MLS_A", price=250_000.25, sqft=1000, listed_date=d - timedelta(days=3)),
        make_listing(id="f6", source="MLS_B", price=500_000.5, sqft=2000, listed_date=d - timedelta(days=3)),
        make_listing(id="f7", source="MLS_A", price=333_333.33, sqft=1000, listed_date=d - timedelta(days=7)),
        make_listing(id="f8", source="MLS_A", price=666_666.66, sqft=2000, listed_date=d - timedelta(days=7)),
        make_listing(id="f9", source="MLS_B", price=500_000.01, sqft=0, listed_date=d - timedelta(days=40)),
        make_listing(id="f10", source="MLS_B", price=500_000.02, sqft=0, listed_date=d - timedelta(days=10)),
    ]


def test_fractional_prices_per_sqft_order_by_the_exact_quotient_of_the_doubles():
    items = [ScoredListing(l, score_listing(l, 500_000, REFERENCE_DATE)) for l in _fractional_listings()]
    by_id = {item.listing.id: item.listing for item in items}
    for first, second in (("f1", "f2"), ("f3", "f4")):
        a, b = by_id[first], by_id[second]
        assert a.price * b.sqft == b.price * a.sqft  # the float cross products tie...
        assert ids(rank(items)).index(second) < ids(rank(items)).index(first)  # ...and the fit order would put `second` first
    assert ids(order(items, "price_per_sqft_asc")) == ["f6", "f5", "f1", "f2", "f8", "f7", "f3", "f4", "f10", "f9"]


def build_sort_fixture(sample_homes) -> dict:
    sample_listings = [home.listing for home in sample_homes]
    scenarios = []
    for name, listings, budget in (
        ("sample homes, no budget", sample_listings, None),
        ("sample homes, budget 500000", sample_listings, 500_000),
        ("tied prices, sizes, dates and quotients, budget 500000", _tie_heavy_listings(), 500_000),
        ("fractional prices and near-tie prices per sq ft, budget 500000", _fractional_listings(), 500_000),
    ):
        base = [ScoredListing(l, score_listing(l, budget, REFERENCE_DATE)) for l in listings]
        scenarios.append(
            {
                "name": name,
                "fitItems": [_minimal(item) for item in rank(base)],
                "expected": {sort: [i.listing.key for i in order(base, sort)] for sort in SORT_OPTIONS},
            }
        )
    return {"scenarios": scenarios}


def test_frontend_fixture_matches_the_backend_orders(sample_homes):
    expected = build_sort_fixture(sample_homes)
    assert json.loads(FIXTURE_PATH.read_text(encoding="utf-8")) == expected
