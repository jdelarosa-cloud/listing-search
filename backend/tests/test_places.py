"""GET /api/places suggestions."""

from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

from app.main import create_app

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
