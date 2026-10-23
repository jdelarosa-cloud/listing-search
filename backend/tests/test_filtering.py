from __future__ import annotations

from app.filtering import apply_filters, matches
from app.validation import SearchQuery

from .factories import make_listing


def keys(listings):
    return [listing.key for listing in listings]


def test_no_filters_keeps_everything(sample_listings):
    assert apply_filters(sample_listings, SearchQuery()) == sample_listings


def test_min_price_is_inclusive():
    listing = make_listing(price=400_000)
    assert matches(listing, SearchQuery(min_price=400_000))
    assert not matches(listing, SearchQuery(min_price=400_000.01))


def test_max_price_is_inclusive():
    listing = make_listing(price=400_000)
    assert matches(listing, SearchQuery(max_price=400_000))
    assert not matches(listing, SearchQuery(max_price=399_999.99))


def test_min_bedrooms_is_inclusive():
    listing = make_listing(bedrooms=3)
    assert matches(listing, SearchQuery(min_bedrooms=3))
    assert not matches(listing, SearchQuery(min_bedrooms=4))


def test_city_matches_case_insensitively_and_ignores_surrounding_whitespace():
    listing = make_listing(city="Springfield")
    assert matches(listing, SearchQuery(city="springfield"))
    assert matches(listing, SearchQuery(city="SPRINGFIELD"))
    assert matches(make_listing(city="  Springfield "), SearchQuery(city="Springfield"))


def test_city_is_an_exact_match_not_a_substring():
    assert not matches(make_listing(city="Springfield"), SearchQuery(city="Spring"))


def test_keyword_is_a_case_insensitive_substring_of_description():
    listing = make_listing(description="Bright condo. Pet friendly.")
    assert matches(listing, SearchQuery(keyword="PET"))
    assert matches(listing, SearchQuery(keyword="pet friendly"))
    assert not matches(listing, SearchQuery(keyword="garage"))


def test_keyword_does_not_search_other_fields():
    listing = make_listing(address="Garage Lane", description="No parking")
    assert not matches(listing, SearchQuery(keyword="garage"))


def test_combined_filters_require_every_condition(sample_listings):
    query = SearchQuery(city="Springfield", min_bedrooms=3, max_price=526_000, keyword="kitchen")
    assert keys(apply_filters(sample_listings, query)) == ["MLS_A:A2"]


def test_price_range_on_sample_data(sample_listings):
    query = SearchQuery(min_price=450_000, max_price=470_000)
    assert keys(apply_filters(sample_listings, query)) == ["MLS_A:A1", "MLS_B:B7", "MLS_A:A5", "MLS_B:B11"]


def test_city_with_no_matches_returns_empty_list(sample_listings):
    assert apply_filters(sample_listings, SearchQuery(city="Atlantis")) == []


def test_pending_listings_are_not_filtered_out(sample_listings):
    assert "MLS_A:A7" in keys(apply_filters(sample_listings, SearchQuery(city="Chantilly")))
