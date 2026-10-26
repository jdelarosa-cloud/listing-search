from __future__ import annotations

from app.filtering import apply_filters, matches, matches_home
from app.models import Home
from app.validation import SearchQuery, parse_search_query

from .factories import make_listing


def keys(homes):
    return [home.listing.key for home in homes]


def test_no_filters_keeps_everything(sample_homes):
    assert apply_filters(sample_homes, SearchQuery()) == sample_homes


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


def test_combined_filters_require_every_condition(sample_homes):
    query = SearchQuery(city="Springfield", min_bedrooms=3, max_price=526_000, keyword="kitchen")
    assert keys(apply_filters(sample_homes, query)) == ["MLS_A:A2"]


def test_price_range_on_sample_data(sample_homes):
    query = SearchQuery(min_price=450_000, max_price=470_000)
    assert keys(apply_filters(sample_homes, query)) == ["MLS_A:A1", "MLS_A:A5"]


def test_city_with_no_matches_returns_empty_list(sample_homes):
    assert apply_filters(sample_homes, SearchQuery(city="Atlantis")) == []


def test_pending_listings_are_not_filtered_out(sample_homes):
    assert "MLS_A:A7" in keys(apply_filters(sample_homes, SearchQuery(city="Chantilly")))


def elm_court(sample_homes):
    return next(home for home in sample_homes if home.listing.key == "MLS_A:A5")


def test_max_price_uses_the_current_record_not_an_older_feeds_price(sample_homes):
    # A5 is $470,000 now; B11's older $465,000 must not bring the home back under the cap.
    home = elm_court(sample_homes)
    assert not matches_home(home, SearchQuery(max_price=468_000))
    assert matches_home(home, SearchQuery(min_price=468_000))


def test_min_bedrooms_uses_the_current_record():
    current = make_listing(id="n", source="MLS_A", bedrooms=2)
    older = make_listing(id="o", source="MLS_B", bedrooms=5)
    assert not matches_home(Home(current, (older,)), SearchQuery(min_bedrooms=3))


def test_text_filters_pass_when_any_record_matches(sample_homes):
    def found(query):
        return keys(apply_filters(sample_homes, query))

    assert found(SearchQuery(keyword="renovated")) == ["MLS_A:A2"]  # only B8's description
    assert found(SearchQuery(keyword="transit")) == ["MLS_A:A1"]  # only A1's description
    assert found(parse_search_query({"location": "22151"})) == ["MLS_A:A2"]  # only B8's zip


def test_city_matches_any_record_of_the_home():
    current = make_listing(id="n", source="MLS_A", city="Springfield")
    older = make_listing(id="o", source="MLS_B", city="Fairfax")
    assert matches_home(Home(current, (older,)), SearchQuery(city="fairfax"))


def test_each_text_filter_is_evaluated_independently():
    current = make_listing(id="n", source="MLS_A", city="Springfield", description="plain")
    older = make_listing(id="o", source="MLS_B", city="Fairfax", description="renovated")
    assert matches_home(Home(current, (older,)), SearchQuery(city="Springfield", keyword="renovated"))
