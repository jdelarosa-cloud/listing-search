"""The `location` grammar: splitting, per-rule matching, limits and the linear-time guard."""

from __future__ import annotations

import json
import time
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.filtering import apply_filters
from app.location import Gazetteer, LocationMatcher, _split_on_separators, split_places
from app.main import create_app
from app.repository import DEFAULT_DATA_PATH, InvalidGazetteerError, load_gazetteer
from app.validation import SearchQuery, SearchValidationError, parse_search_query

from .factories import make_listing

GAZETTEER = load_gazetteer(DEFAULT_DATA_PATH.parent / "places.json")


# The frontend's currentPlace test reads this same file: both stacks must split alike.
SPLIT_CASES = json.loads(
    (Path(__file__).resolve().parents[2] / "frontend" / "src" / "placeSplits.fixture.json").read_text(encoding="utf-8")
)["cases"]


@pytest.mark.parametrize("text, last_place", SPLIT_CASES)
def test_the_last_piece_is_what_the_frontend_calls_the_current_place(text, last_place):
    assert _split_on_separators(text)[-1].strip() == last_place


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
        ("Reston,or,Vienna", [("reston", "OR", False), ("vienna", None, False)]),
        ("Reston, or Vienna", [("reston", None, False), ("vienna", None, False)]),
        ("Reston or ", [("reston", None, False)]),
        ("Reston or", [("reston", None, False)]),
        ("Springfield, OR", [("springfield", "OR", False)]),
        ("Springfield, or", [("springfield", "OR", False)]),
        ("Springfield,OR", [("springfield", "OR", False)]),
        ("Reston, OR, USA", [("reston", "OR", True)]),
        ("Reston, OR; Vienna", [("reston", "OR", False), ("vienna", None, False)]),
        ("Reston, OR | Vienna, VA", [("reston", "OR", False), ("vienna", "VA", False)]),
        ("Reston, OR or Vienna", [("reston", "OR", False), ("vienna", None, False)]),
        ("Springfield, OR or Reston", [("springfield", "OR", False), ("reston", None, False)]),
        ("Portland, OR or Seattle, WA", [("portland", "OR", False), ("seattle", "WA", False)]),
        ("Reston ; OR", [("reston", None, False), ("or", None, False)]),
        ("Reston |OR", [("reston", None, False), ("or", None, False)]),
        ("OR, USA", [("or", None, True)]),
        ("Reston | OR, USA", [("reston", None, False), ("or", None, True)]),
        ("OR, WA", [("or", None, False), ("wa", None, False)]),
        ("OR, Portland", [("or", None, False), ("portland", None, False)]),
        ("OR or WA", [("or", None, False), ("wa", None, False)]),
        ("OR or", [("or", None, False)]),
        ("or Reston", [("reston", None, False)]),
        ("Reston; or Vienna", [("reston", None, False), ("vienna", None, False)]),
        ("Reston or or Vienna", [("reston", None, False), ("vienna", None, False)]),
        ("OR orlando", [("orlando", None, False)]),
        ("OR", [("or", None, False)]),
        ("or", [("or", None, False)]),
        ("  Or  ", [("or", None, False)]),
        ("Washington, DC", [("washington", "DC", False)]),
        ("Washington, DC, USA", [("washington", "DC", True)]),
        ("Washington, D.C.", [("washington", "DC", False)]),
        ("Washington, d.c", [("washington", "DC", False)]),
        ("D.C.", [("d.c", None, False)]),
        ("D.C., VA", [("d.c", None, False), ("va", None, False)]),
        ("Virginia, MD", [("virginia", "MD", False)]),  # city or two states: decided when matching
        ("Virginia, MD, DC", [("virginia", "MD", False), ("dc", None, False)]),
        ("Washington", [("washington", None, False)]),
        ("Virginia, Maryland", [("virginia", None, False), ("maryland", None, False)]),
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
        (" ; | ,", []),
        (" or ; | ,", [("or", None, False)]),  # an `or` that is a place of its own is Oregon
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
        ("OR", set()),
        ("Springfield, OR", set()),
        ("Reston, OR, USA", set()),
        ("Washington, DC", set()),
        ("Washington", set()),
        ("DC", set()),
        ("PR", set()),
        ("Puerto Rico", set()),
        ("Reston, or Vienna", {"A4", "B10", "A5", "B11"}),
        ("Reston, OR or Vienna", {"A5", "B11"}),
        ("OR, USA", set()),
        ("Reston ; OR", {"A4", "B10"}),
        ("Washington, D.C.", set()),
        ("D.C.", set()),
        ("V.A.", set()),
        ("Virginia, MD", {"A1", "B7", "A2", "B8", "A3", "B9", "A4", "B10", "A5", "B11", "A6", "A7"}),
        ("Maryland, VA", {"A1", "B7", "A2", "B8", "A3", "B9", "A4", "B10", "A5", "B11", "A6", "A7"}),
        ("Virginia, MD, DC", {"A1", "B7", "A2", "B8", "A3", "B9", "A4", "B10", "A5", "B11", "A6", "A7"}),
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
    for blank in (None, "", "   ", " ; | , "):
        assert parse_search_query({"location": blank}).location is None
    assert parse_search_query({"location": " or ; | "}).location is not None  # Oregon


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
        lambda n: ", or" * (n // 4),
        lambda n: "or" + " " * (n - 3) + "x",
    ],
)
def test_parsing_and_matching_are_linear_time(build):
    listing = make_listing()
    # Each step at most 25% (and 2 to 8 characters) bigger than the last, so a backtracking
    # regression fails at the first slow step before a later one can take seconds.
    for size in (8, 10, 12, 14, 16, 18, 20, 22, 24, 28, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 200):
        text = build(size)
        started = time.perf_counter()
        specs = split_places(text)
        LocationMatcher(specs, Gazetteer()).matches(listing)
        elapsed = time.perf_counter() - started
        assert elapsed < 0.05, f"{size} characters took {elapsed:.3f}s"


@pytest.mark.parametrize("alias", ["us", "U.S", "u.s.a.", "U.S.A", "United States", "america", "America."])
def test_every_country_alias_matches_everything(alias):
    listings = [make_listing(id="A"), make_listing(id="B", state="OR", city="Portland", zip="97201")]
    assert _homes(listings, alias) == {"A", "B"}
    assert _homes(listings, f"Portland, {alias}") == {"B"}


@pytest.mark.parametrize("text", ["DC", "dc", "D.C.", "d.c.", "D.C", "District of Columbia", "district of columbia"])
def test_dc_is_a_state(text):
    listings = [make_listing(id="D", city="Washington", state="DC", zip="20001"), make_listing(id="V")]
    assert _homes(listings, text) == {"D"}


@pytest.mark.parametrize("text", ["PR", "pr", "Puerto Rico"])
def test_puerto_rico_is_a_state(text):
    listings = [make_listing(id="P", city="San Juan", state="PR", zip="00901"), make_listing(id="V")]
    assert _homes(listings, text) == {"P"}


def _homes(listings, text: str, cities=None) -> set[str]:
    gazetteer = GAZETTEER.with_places((l.city, l.state) for l in listings)
    matcher = LocationMatcher(split_places(text), gazetteer)
    return {l.id for l in listings if matcher.matches(l)}


@pytest.mark.parametrize(
    "text, expected",
    [
        ("Springfield, OR", set()),
        ("Reston, OR, USA", set()),
        ("OR", {"P"}),
        ("or", {"P"}),
        ("Springfield", {"S"}),
        ("Springfield, VA", {"S"}),
        ("Springfield or Reston", {"S", "R"}),
        ("Springfield, or Reston", {"S", "R"}),
        ("Springfield or ", {"S"}),
        ("Portland, OR", {"P"}),
        ("Portland, OR, USA", {"P"}),
        ("Washington, DC", {"W"}),
        ("Washington, D.C.", {"W"}),
        ("washington, d.c.", {"W"}),
        ("D.C.", {"W"}),
        ("Washington", set()),
        ("Washington, WA", set()),
        ("District of Columbia", {"W"}),
        ("DC", {"W"}),
    ],
)
def test_oregon_and_washington_dc_are_not_misread(text, expected):
    listings = [
        make_listing(id="S", city="Springfield", state="VA", zip="22150", address="1 Birch Ln"),
        make_listing(id="R", city="Reston", state="VA", zip="20190", address="2 Birch Ln"),
        make_listing(id="P", city="Portland", state="OR", zip="97201", address="3 Birch Ln"),
        make_listing(id="W", city="Washington", state="DC", zip="20001", address="4 Birch Ln"),
    ]
    assert _homes(listings, text) == expected


OREGON_LISTINGS = [
    make_listing(id="P", city="Portland", state="OR", zip="97201", address="1 Burnside St"),
    make_listing(id="E", city="Eugene", state="OR", zip="97401", address="2 Pearl St"),
    make_listing(id="M", city="Portland", state="ME", zip="04101", address="3 Fore St"),
    make_listing(id="T", city="Seattle", state="WA", zip="98101", address="4 Pike St"),
    make_listing(id="R", city="Reston", state="VA", zip="20190", address="5 Birch Ln"),
    make_listing(id="V", city="Vienna", state="VA", zip="22180", address="6 Elm Ct"),
    make_listing(id="S", city="Springfield", state="VA", zip="22150", address="7 Main St"),
]


@pytest.mark.parametrize(
    "text, expected",
    [
        ("Portland, OR or Seattle, WA", {"P", "T"}),  # not Portland, ME
        ("Springfield, OR or Reston", {"R"}),  # no Springfield in Oregon here
        ("Reston, OR or Vienna", {"V"}),  # no Reston in Oregon here
        ("OR, USA", {"P", "E"}),  # Oregon, not every home
        ("Reston | OR, USA", {"R", "P", "E"}),
        ("OR, WA", {"P", "E", "T"}),
        ("OR, Portland", {"P", "E", "M"}),  # Oregon, or a Portland in any state
        ("Reston ; OR", {"R", "P", "E"}),
        ("OR or WA", {"P", "E", "T"}),
        ("or Reston", {"R"}),  # an `or` with a place after it still separates
        ("Reston, or Vienna", {"R", "V"}),
        ("Reston or ", {"R"}),
    ],
)
def test_oregon_before_another_or_and_at_the_start_of_a_place(text, expected):
    assert _homes(OREGON_LISTINGS, text) == expected


NO_CITY_NAMED_LIKE_A_STATE = [
    make_listing(id="V", city="Reston", state="VA", zip="20190", address="1 Birch Ln"),
    make_listing(id="M", city="Bethesda", state="MD", zip="20814", address="2 Elm St"),
    make_listing(id="W", city="Seattle", state="WA", zip="98101", address="4 Pike St"),
]
CITIES_NAMED_LIKE_STATES = [
    *NO_CITY_NAMED_LIKE_A_STATE,
    make_listing(id="D", city="Washington", state="DC", zip="20001", address="3 Pine Rd"),
    make_listing(id="N", city="Virginia", state="MN", zip="55792", address="5 Chestnut St"),
]


@pytest.mark.parametrize(
    "text, expected",
    [
        ("Virginia, MD", {"V", "M"}),
        ("Maryland, VA", {"V", "M"}),
        ("Virginia, MD, DC", {"V", "M"}),  # the Virginia homes are not lost
        ("Virginia, VA", {"V"}),
        ("Virginia, MD, USA", {"V", "M"}),
        ("Washington, DC", set()),  # the District, never the state of Washington (no DC homes here)
        ("Washington, D.C.", set()),
        ("Virginia, Maryland", {"V", "M"}),
    ],
)
def test_a_state_name_and_another_code_are_two_states_when_no_city_has_that_name(text, expected):
    assert _homes(NO_CITY_NAMED_LIKE_A_STATE, text) == expected


@pytest.mark.parametrize(
    "text, expected",
    [
        ("Virginia, MN", {"N"}),
        ("Virginia, MD", {"V", "M"}),  # a Virginia is listed, but not in Maryland: the two states
        ("Washington, DC", {"D"}),
        ("Washington, D.C.", {"D"}),
        ("Maryland, VA", {"V", "M"}),  # no city named Maryland
        ("Virginia", {"V"}),  # a name alone is still the state
        ("Washington", {"W"}),
    ],
)
def test_a_state_name_and_a_code_are_a_city_when_the_listings_have_one_in_that_state(text, expected):
    assert _homes(CITIES_NAMED_LIKE_STATES, text) == expected


def test_a_state_name_alone_is_still_the_state():
    listings = [make_listing(id="W", city="Seattle", state="WA", zip="98101", address="1 Pine Rd")]
    assert _homes(listings, "Washington") == {"W"}


STREET_LISTINGS = [
    make_listing(id="F1", city="Fairfax", state="VA", zip="22030", address="9 Birch Ln"),
    make_listing(id="F2", city="Arlington", state="VA", zip="22201", address="100 Fairfax Dr"),
    make_listing(id="R1", city="Reston", state="VA", zip="20190", address="5 Birch Ln"),
    make_listing(id="R2", city="Herndon", state="VA", zip="20170", address="1 Reston Pkwy"),
]


@pytest.mark.parametrize(
    "text, expected",
    [
        ("Fairfax", {"F1"}),
        ("fairfax", {"F1"}),
        ("Fairfax, VA", {"F1"}),
        ("Reston", {"R1"}),
        ("Fairfax Dr", {"F2"}),
        ("Fairfax Drive", {"F2"}),
        ("100 Fairfax", {"F2"}),
        ("Reston Pkwy", {"R2"}),
        ("Reston Parkway", {"R2"}),
        ("Fairfax or Reston Pkwy", {"F1", "R2"}),
    ],
)
def test_a_known_city_name_is_not_also_a_street(text, expected):
    assert _homes(STREET_LISTINGS, text) == expected


def test_without_the_listings_cities_a_city_name_still_falls_through_to_streets():
    matcher = LocationMatcher(split_places("Fairfax"), GAZETTEER)
    assert {l.id for l in STREET_LISTINGS if matcher.matches(l)} == {"F1", "F2"}


def test_county_and_region_names_are_places_too():
    assert _homes([make_listing(id="X", city="Fairfax County", zip="99999", address="1 Birch Ln")], "Fairfax County") == set()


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
