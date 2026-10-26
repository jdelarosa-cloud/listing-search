"""GET /api/places suggestions."""

from __future__ import annotations

import time

import pytest
from fastapi.testclient import TestClient

from app.dedup import group_homes
from app.location import LocationMatcher, split_places
from app.main import create_app
from app.places import build_candidates

from .factories import make_listing


@pytest.fixture()
def client(sample_listings) -> TestClient:
    return TestClient(create_app(listings=sample_listings))


def items(client, **params):
    response = client.get("/api/places", params=params)
    assert response.status_code == 200
    return response.json()["items"]


def summary(client, **params):
    return [(i["label"], i["kind"], i["count"]) for i in items(client, **params)]


@pytest.mark.parametrize(
    "q, expected",
    [
        ("res", [("Reston, VA", "city", 2)]),
        ("RES", [("Reston, VA", "city", 2)]),
        ("fair", [("Fairfax, VA", "city", 1), ("Fairfax County, VA", "county", 7)]),
        ("201", [("20110", "zip", 1), ("20151", "zip", 1), ("20190", "zip", 2)]),
        ("northern", [("Northern Virginia", "region", 8)]),
        ("virg", [("Virginia", "state", 8), ("Northern Virginia", "region", 8)]),
        ("main", [("Main St", "street", 1)]),
        ("oak av", [("Oak Ave", "street", 1)]),
        ("prince", [("Prince William County, VA", "county", 1)]),
        ("springfield, v", [("Springfield, VA", "city", 2)]),
        ("zzz", []),
    ],
)
def test_suggestions(client, q, expected):
    assert summary(client, q=q) == expected


def test_label_prefix_matches_come_before_word_prefix_matches(client):
    labels = [i["label"] for i in items(client, q="va")]
    assert labels[0] == "Virginia"
    assert [i["kind"] for i in items(client, q="va")][1:3] == ["city", "city"]
    word_prefix = [i["label"] for i in items(client, q="vi")]
    assert word_prefix[:2] == ["Vienna, VA", "Virginia"]
    assert "Northern Virginia" in word_prefix[2:]


def test_kind_order_within_a_tier(client):
    kinds = [i["kind"] for i in items(client, q="va", limit=20)][1:]
    order = ["city", "zip", "county", "region", "state", "street"]
    assert kinds == sorted(kinds, key=order.index)


def test_items_carry_value_detail_and_count(client):
    zip_item = items(client, q="20190")[0]
    assert zip_item == {"label": "20190", "value": "20190", "kind": "zip", "detail": "Reston, VA", "count": 2}
    street = items(client, q="elm")[0]
    assert street["detail"] == "Vienna, VA" and street["count"] == 1 and street["value"] == "Elm Ct"


def test_counts_match_what_searching_the_value_returns(client):
    for item in client.app.state.place_candidates:
        item = item.to_json()
        total = client.get("/api/listings", params={"location": item["value"]}).json()["total"]
        assert total == item["count"], item


def test_zero_count_candidates_are_dropped():
    only_reston = [make_listing(city="Reston", zip="20190", address="1 Birch Ln")]
    client = TestClient(create_app(listings=only_reston))
    labels = [i["label"] for i in items(client, q="fair")]
    assert "Fairfax County, VA" in labels
    assert "Prince William County, VA" not in [i["label"] for i in items(client, q="prince")]
    assert all(i["count"] > 0 for i in items(client, q="r", limit=20))


@pytest.mark.parametrize("params", [{}, {"q": ""}, {"q": "   "}])
def test_blank_q_returns_no_items(client, params):
    assert client.get("/api/places", params=params).json() == {"items": []}


def test_default_limit_is_eight_and_limit_caps_the_items(client):
    assert len(items(client, q="va", limit=20)) > 8
    assert len(items(client, q="va")) == 8
    assert len(items(client, q="va", limit=2)) == 2


@pytest.mark.parametrize(
    "params, field, message",
    [
        ({"q": "x", "limit": "0"}, "limit", "limit must be 1 or greater"),
        ({"q": "x", "limit": "21"}, "limit", "limit must be at most 20"),
        ({"q": "x", "limit": "abc"}, "limit", "limit must be a whole number"),
        ({"q": "x" * 101}, "q", "q must be at most 100 characters"),
    ],
)
def test_validation_errors_use_the_common_envelope(client, params, field, message):
    response = client.get("/api/places", params=params)
    assert response.status_code == 400
    assert response.json() == {
        "error": "validation_error",
        "message": "One or more query parameters are invalid.",
        "details": [{"field": field, "message": message}],
    }


def test_q_of_exactly_100_characters_is_accepted(client):
    assert client.get("/api/places", params={"q": "x" * 100}).status_code == 200


def _counts_equal_the_matcher(listings, gazetteer):
    """The indexed count equals a plain scan over homes (a home counts once if any record matches)."""
    gazetteer = gazetteer.with_places((l.city, l.state) for l in listings)
    homes = group_homes(listings)
    candidates = build_candidates(homes, gazetteer)
    assert candidates
    for candidate in candidates:
        matcher = LocationMatcher(split_places(candidate.value), gazetteer)
        expected = sum(1 for home in homes if any(matcher.matches(r) for r in home.records))
        assert candidate.count == expected, candidate


def test_counts_equal_the_matcher_on_the_sample_data(client, sample_listings):
    _counts_equal_the_matcher(sample_listings, client.app.state.gazetteer)


def _synthetic(n: int):
    cities = [("Fairfax", "VA", "22030"), ("Reston", "VA", "20190"), ("Arlington", "VA", "22201"),
              ("Portland", "OR", "97201"), ("Washington", "DC", "20001"), ("Herndon", "VA", "20170")]
    streets = ["Main St", "Fairfax Dr", "Reston Pkwy", "Oak Ave", "Elm Ct", "Birch Ln", "Cedar Blvd"]
    out = []
    for i in range(n):
        city, state, zip_code = cities[i % len(cities)]
        out.append(make_listing(
            id=f"L{i}", city=city, state=state, zip=zip_code,
            address=f"{i} {streets[(i // 3) % len(streets)]}, Unit {i % 7}",
        ))
    return out


def test_counts_equal_the_matcher_on_a_larger_synthetic_set(client):
    _counts_equal_the_matcher(_synthetic(300), client.app.state.gazetteer)


def test_building_candidates_scales_roughly_linearly(client):
    gazetteer = client.app.state.gazetteer
    listings = [make_listing(id=f"L{i}", city=f"City{i % 500}", zip=f"{20000 + i % 900:05d}",
                             address=f"{i} Street{i % 700} Rd") for i in range(2_000)]
    homes = group_homes(listings)
    started = time.perf_counter()
    candidates = build_candidates(homes, gazetteer)
    elapsed = time.perf_counter() - started
    assert candidates
    assert elapsed < 1.0, f"2,000 listings took {elapsed:.2f}s"


def _street_client():
    listings = [
        make_listing(id="1", city="Springfield", state="VA", zip="22150", address="1 Main St"),
        make_listing(id="2", city="Arlington", state="VA", zip="22201", address="2 Main St"),
        make_listing(id="3", city="Arlington", state="VA", zip="22201", address="3 Pine Rd"),
        make_listing(id="4", city="Arlington", state="VA", zip="22201", address="100 Fairfax Dr"),
        make_listing(id="5", city="Fairfax", state="VA", zip="22030", address="9 Birch Ln"),
        make_listing(id="6", city="Herndon", state="VA", zip="20170", address="1 Reston Pkwy"),
        make_listing(id="7", city="Reston", state="VA", zip="20190", address="5 Birch Ln"),
    ]
    return TestClient(create_app(listings=listings))


def test_a_street_in_several_cities_is_one_item_that_says_how_many_cities():
    client = _street_client()
    main = [i for i in items(client, q="main") if i["kind"] == "street"]
    assert main == [{"label": "Main St", "value": "Main St", "kind": "street", "detail": "2 cities", "count": 2}]
    pine = [i for i in items(client, q="pine") if i["kind"] == "street"]
    assert pine[0]["detail"] == "Arlington, VA"


def test_street_items_do_not_inflate_city_counts_and_stay_streets():
    client = _street_client()
    assert ("Fairfax, VA", "city", 1) in summary(client, q="fairfax")
    assert ("Fairfax Dr", "street", 1) in summary(client, q="fairfax")
    assert ("Reston, VA", "city", 1) in summary(client, q="reston")
    assert ("Reston Pkwy", "street", 1) in summary(client, q="reston")


def test_washington_dc_is_a_city_and_washington_the_state():
    listings = [make_listing(id="D", city="Washington", state="DC", zip="20001", address="1 Pine Rd")]
    client = TestClient(create_app(listings=listings))
    got = summary(client, q="washington")
    assert ("Washington, DC", "city", 1) in got
    assert not any(kind == "state" for _label, kind, _count in got)  # no Washington-state listings
    assert client.get("/api/listings", params={"location": "Washington, DC"}).json()["total"] == 1
    assert client.get("/api/listings", params={"location": "Washington"}).json()["total"] == 0
