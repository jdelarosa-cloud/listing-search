"""The `location` grammar: splitting, per-rule matching, limits and the linear-time guard."""

from __future__ import annotations

import time

import pytest
from fastapi.testclient import TestClient

from app.filtering import apply_filters
from app.location import Gazetteer, LocationMatcher, split_places
from app.main import create_app
from app.repository import DEFAULT_DATA_PATH, InvalidGazetteerError, load_gazetteer
from app.validation import SearchQuery, SearchValidationError, parse_search_query

from .factories import make_listing

GAZETTEER = load_gazetteer(DEFAULT_DATA_PATH.parent / "places.json")


def heads(text: str) -> list[tuple[str, str | None, bool]]:
    return [(p.head, p.state, p.country) for p in split_places(text)]


def ids(sample_listings, text: str) -> set[str]:
    query = parse_search_query({"location": text})
    return {l.id for l in apply_filters(sample_listings, query, GAZETTEER)}


@pytest.mark.parametrize(
    "text, expected",
    [
        ("Reston or Vienna", [("reston", None, False), ("vienna", None, False)]),
        ("Reston OR Vienna", [("reston", None, False), ("vienna", None, False)]),
        ("Reston; Vienna | Fairfax", [("reston", None, False), ("vienna", None, False), ("fairfax", None, False)]),
        ("Orlando", [("orlando", None, False)]),
        ("Oregon", [("oregon", None, False)]),
        ("Reston,or,Vienna", [("reston", None, False), ("vienna", None, False)]),
        ("Reston, VA", [("reston", "VA", False)]),
        ("Fairfax County, Virginia", [("fairfax county", "VA", False)]),
        ("Reston, VA, USA", [("reston", "VA", True)]),
        ("Reston, Vienna", [("reston", None, False), ("vienna", None, False)]),
        ("20190, 22180", [("20190", None, False), ("22180", None, False)]),
        ("Reston, Vienna, VA", [("reston", None, False), ("vienna", "VA", False)]),
        ("VA, MD", [("va", None, False), ("md", None, False)]),
        ("  Reston   Town  ", [("reston town", None, False)]),
        ("N. Virginia.", [("n. virginia", None, False)]),
        ("", []),
        (" or ; | ,", []),
    ],
)
def test_splitting(text, expected):
    assert heads(text) == expected


@pytest.mark.parametrize(
    "text, expected",
    [
        ("20190", {"A4", "B10"}),
        ("20190-1234", {"A4", "B10"}),
        ("201", {"A4", "B10", "A6", "A7"}),
        ("22151", {"B8"}),
        ("va", {"A1", "B7", "A2", "B8", "A3", "B9", "A4", "B10", "A5", "B11", "A6", "A7"}),
        ("Virginia", {"A1", "B7", "A2", "B8", "A3", "B9", "A4", "B10", "A5", "B11", "A6", "A7"}),
        ("md", set()),
        ("Maryland", set()),
        ("USA", {"A1", "B7", "A2", "B8", "A3", "B9", "A4", "B10", "A5", "B11", "A6", "A7"}),
        ("U.S.", {"A1", "B7", "A2", "B8", "A3", "B9", "A4", "B10", "A5", "B11", "A6", "A7"}),
        ("United States of America", {"A1", "B7", "A2", "B8", "A3", "B9", "A4", "B10", "A5", "B11", "A6", "A7"}),
        ("Canada", set()),
        ("Fairfax County", {"A1", "B7", "A2", "B8", "A3", "B9", "A4", "B10", "A5", "B11", "A7"}),
        ("Prince William County", {"A6"}),
        ("Northern Virginia", {"A1", "B7", "A2", "B8", "A3", "B9", "A4", "B10", "A5", "B11", "A6", "A7"}),
        ("NoVA", {"A1", "B7", "A2", "B8", "A3", "B9", "A4", "B10", "A5", "B11", "A6", "A7"}),
        ("N. Virginia", {"A1", "B7", "A2", "B8", "A3", "B9", "A4", "B10", "A5", "B11", "A6", "A7"}),
        ("reston", {"A4", "B10"}),
        ("RESTON", {"A4", "B10"}),
        ("Reston, VA", {"A4", "B10"}),
        ("Reston, MD", set()),
        ("Fairfax County, VA", {"A1", "B7", "A2", "B8", "A3", "B9", "A4", "B10", "A5", "B11", "A7"}),
        ("Fairfax County, MD", set()),
        ("Springfield, VA", {"A1", "B7", "A2", "B8"}),
        ("Main St", {"A1", "B7"}),
        ("Main Street", {"A1", "B7"}),
        ("main st.", {"A1", "B7"}),
        ("123 Main", {"A1", "B7"}),
        ("Oak Avenue", {"A2", "B8"}),
        ("Oak Ave", {"A2", "B8"}),
        ("Elm", {"A5", "B11"}),
        ("Elm Court", {"A5", "B11"}),
        ("55 Elm Ct", {"A5", "B11"}),
        ("Willow Way", {"A7"}),
        ("Birch Lane", {"A4"}),
        ("Maple Dr", {"B10"}),
        ("Cedar Boulevard", {"A6"}),
        ("Pine Road", {"A3", "B9"}),
        ("Main Elm", set()),
        ("ain", set()),
        ("Atlantis", set()),
        ("Reston or Vienna", {"A4", "B10", "A5", "B11"}),
        ("Reston; 22030 | Oak Ave", {"A4", "B10", "A3", "B9", "A2", "B8"}),
        ("Reston, Vienna", {"A4", "B10", "A5", "B11"}),
        ("20190, 22180", {"A4", "B10", "A5", "B11"}),
        ("Orlando", set()),
    ],
)
def test_matching_against_the_sample_data(sample_listings, text, expected):
    assert ids(sample_listings, text) == expected


@pytest.mark.parametrize(
    "short, long",
    [("St", "Street"), ("Ave", "Avenue"), ("Rd", "Road"), ("Dr", "Drive"), ("Ct", "Court"), ("Ln", "Lane"),
     ("Blvd", "Boulevard"), ("Pl", "Place"), ("Cir", "Circle"), ("Ter", "Terrace"), ("Pkwy", "Parkway"),
     ("Hwy", "Highway")],
)
def test_street_abbreviations_expand_in_both_directions(short, long):
    abbreviated = make_listing(address=f"9 Lake {short}, Unit 2")
    spelled_out = make_listing(address=f"9 Lake {long}")
    for query_type in (short, long):
        matcher = LocationMatcher(split_places(f"Lake {query_type}"), Gazetteer())
        assert matcher.matches(abbreviated) and matcher.matches(spelled_out)


def test_street_words_must_be_a_contiguous_run():
    matcher = LocationMatcher(split_places("Oak Hill"), Gazetteer())
    assert matcher.matches(make_listing(address="1 Oak Hill Rd"))
    assert not matcher.matches(make_listing(address="1 Oak Old Hill Rd"))


def test_a_street_type_word_skips_the_city_check():
    matcher = LocationMatcher(split_places("Main St"), Gazetteer())
    assert not matcher.matches(make_listing(city="Main St", address="1 Other Rd"))


def test_unknown_county_without_a_gazetteer_matches_nothing():
    matcher = LocationMatcher(split_places("Fairfax County"), Gazetteer())
    assert not matcher.matches(make_listing(zip="22030"))


def test_location_and_city_must_both_hold(sample_listings):
    query = parse_search_query({"location": "VA", "city": "Reston"})
    assert {l.id for l in apply_filters(sample_listings, query, GAZETTEER)} == {"A4", "B10"}
    query = parse_search_query({"location": "Vienna", "city": "Reston"})
    assert apply_filters(sample_listings, query, GAZETTEER) == []


def test_city_stays_an_exact_city_match(sample_listings):
    assert apply_filters(sample_listings, SearchQuery(city="22150")) == []
    assert apply_filters(sample_listings, SearchQuery(city="Reston, VA")) == []


def test_blank_location_is_no_filter():
    for blank in (None, "", "   ", " or ; | "):
        assert parse_search_query({"location": blank}).location is None


def test_length_limit_uses_the_usual_error():
    assert parse_search_query({"location": "a" * 200}).location is not None
    with pytest.raises(SearchValidationError) as caught:
        parse_search_query({"location": "a" * 201})
    assert [(e.field, e.message) for e in caught.value.errors] == [
        ("location", "location must be at most 200 characters")
    ]


def test_place_limit_uses_the_usual_error():
    assert len(parse_search_query({"location": " or ".join(["a"] * 10)}).location) == 10
    with pytest.raises(SearchValidationError) as caught:
        parse_search_query({"location": " or ".join(["a"] * 11)})
    assert [(e.field, e.message) for e in caught.value.errors] == [
        ("location", "location can name at most 10 places")
    ]


def test_api_reports_location_errors_in_the_common_envelope(sample_listings):
    client = TestClient(create_app(listings=sample_listings))
    body = client.get("/api/listings", params={"location": "a" * 201}).json()
    assert body["error"] == "validation_error"
    assert body["details"] == [{"field": "location", "message": "location must be at most 200 characters"}]
    assert client.get("/api/listings", params={"location": "Reston"}).json()["total"] == 2


def test_the_length_check_runs_before_any_parsing(monkeypatch):
    import app.validation as validation

    def explode(_text):
        raise AssertionError("split_places must not run on over-long text")

    monkeypatch.setattr(validation, "split_places", explode)
    with pytest.raises(SearchValidationError):
        parse_search_query({"location": "," * 201})


@pytest.mark.parametrize(
    "build",
    [
        lambda n: "," * n,
        lambda n: " " * (n - 1) + "x",
        lambda n: "or" * (n // 2),
        lambda n: " or" * (n // 3),
        lambda n: "; " * (n // 2),
        lambda n: "a," * (n // 2),
        lambda n: "va," * (n // 3),
        lambda n: "1 " * (n // 2),
    ],
)
def test_parsing_and_matching_are_linear_time(build):
    listing = make_listing()
    for size in (50, 100, 150, 200):
        text = build(size)
        started = time.perf_counter()
        specs = split_places(text)
        LocationMatcher(specs, Gazetteer()).matches(listing)
        assert time.perf_counter() - started < 0.05, f"{size} characters took too long"


def test_gazetteer_loads_counties_and_region_zips():
    by_name = {a.name: a for a in GAZETTEER.areas}
    assert by_name["Northern Virginia"].zips == by_name["Fairfax County"].zips | by_name["Prince William County"].zips


@pytest.mark.parametrize(
    "content",
    ["{not json", "[]", '{"counties": {}}', '{"counties": [{"name": "X County", "state": "ZZ", "zips": []}]}',
     '{"counties": [{"name": "X County", "state": "VA", "zips": ["123"]}]}',
     '{"regions": [{"name": "R", "state": "VA", "counties": ["Nowhere County"]}]}'],
)
def test_malformed_gazetteer_fails_with_a_clear_error(tmp_path, content):
    path = tmp_path / "places.json"
    path.write_text(content, encoding="utf-8")
    with pytest.raises(InvalidGazetteerError, match="places.json"):
        load_gazetteer(path)


def test_missing_gazetteer_is_empty(tmp_path):
    assert load_gazetteer(tmp_path / "places.json").areas == ()
