"""API contract tests over the real HTTP layer (FastAPI TestClient)."""

from __future__ import annotations

from datetime import date, timedelta

import pytest
from fastapi.testclient import TestClient

from app.main import create_app

from .factories import REFERENCE_DATE, make_listing

ITEM_FIELDS = {
    "key", "id", "source", "address", "city", "state", "zip", "price", "bedrooms", "bathrooms",
    "sqft", "latitude", "longitude", "listedDate", "status", "description", "relevanceScore",
    "scoreBreakdown",
}


@pytest.fixture
def client(sample_listings) -> TestClient:
    app = create_app(listings=sample_listings, reference_date_provider=lambda: REFERENCE_DATE)
    return TestClient(app)


def test_default_request_returns_first_page_of_everything(client):
    response = client.get("/api/listings")

    assert response.status_code == 200
    body = response.json()
    assert set(body) == {"items", "total", "page", "pageSize", "totalPages", "referenceDate"}
    assert (body["total"], body["page"], body["pageSize"], body["totalPages"]) == (12, 1, 10, 2)
    assert len(body["items"]) == 10
    assert body["referenceDate"] == "2026-10-23"
    assert set(body["items"][0]) == ITEM_FIELDS


def test_item_shape_and_score_breakdown(client):
    item = client.get("/api/listings", params={"targetBudget": 500000, "city": "Springfield", "pageSize": 1}).json()["items"][0]

    assert item["key"] == "MLS_A:A2"
    assert item["listedDate"] == "2026-09-02"
    assert item["scoreBreakdown"]["budget"] == pytest.approx(0.9)
    assert item["scoreBreakdown"]["recency"] == pytest.approx(1 - 51 / 180)
    assert item["relevanceScore"] == pytest.approx(0.7 * 0.9 + 0.3 * (1 - 51 / 180))


def test_missing_budget_reports_null_budget_component(client):
    item = client.get("/api/listings", params={"pageSize": 1}).json()["items"][0]
    assert item["scoreBreakdown"]["budget"] is None
    assert item["relevanceScore"] == item["scoreBreakdown"]["recency"]


def test_filters_are_applied_from_query_string(client):
    body = client.get(
        "/api/listings",
        params={"city": "  reston ", "minBedrooms": "4", "minPrice": "600000", "maxPrice": "610000", "keyword": "PETS"},
    ).json()
    assert [item["key"] for item in body["items"]] == ["MLS_A:A4"]
    assert body["total"] == 1


def test_city_with_no_matches_is_a_successful_empty_result(client):
    response = client.get("/api/listings", params={"city": "Atlantis"})
    assert response.status_code == 200
    assert response.json() == {
        "items": [], "total": 0, "page": 1, "pageSize": 10, "totalPages": 0, "referenceDate": "2026-10-23",
    }


def test_pagination_first_last_and_beyond(client):
    first = client.get("/api/listings", params={"pageSize": 5, "page": 1}).json()
    last = client.get("/api/listings", params={"pageSize": 5, "page": 3}).json()
    beyond = client.get("/api/listings", params={"pageSize": 5, "page": 4}).json()

    assert (len(first["items"]), first["totalPages"]) == (5, 3)
    assert (len(last["items"]), last["page"]) == (2, 3)
    assert beyond["items"] == []
    assert (beyond["total"], beyond["page"], beyond["totalPages"]) == (12, 4, 3)

    all_keys = [i["key"] for page in (first, client.get("/api/listings", params={"pageSize": 5, "page": 2}).json(), last) for i in page["items"]]
    assert len(all_keys) == 12 and len(set(all_keys)) == 12


def test_validation_error_response_shape(client):
    response = client.get("/api/listings", params={"minPrice": "500000", "maxPrice": "100000"})

    assert response.status_code == 400
    body = response.json()
    assert body["error"] == "validation_error"
    assert body["details"] == [
        {"field": "minPrice", "message": "minPrice (500,000) must not be greater than maxPrice (100,000)"}
    ]


@pytest.mark.parametrize(
    "params,field",
    [
        ({"pageSize": "0"}, "pageSize"),
        ({"pageSize": "-5"}, "pageSize"),
        ({"pageSize": "101"}, "pageSize"),
        ({"page": "0"}, "page"),
        ({"minPrice": "abc"}, "minPrice"),
        ({"maxPrice": "inf"}, "maxPrice"),
        ({"minBedrooms": "1.5"}, "minBedrooms"),
        ({"targetBudget": "0"}, "targetBudget"),
    ],
)
def test_invalid_inputs_return_400_naming_the_field(client, params, field):
    response = client.get("/api/listings", params=params)
    assert response.status_code == 400
    assert [d["field"] for d in response.json()["details"]] == [field]


def test_multiple_invalid_inputs_are_all_reported(client):
    details = client.get("/api/listings", params={"minPrice": "x", "page": "0", "pageSize": "0"}).json()["details"]
    assert {d["field"] for d in details} == {"minPrice", "page", "pageSize"}


def test_unknown_path_uses_the_common_error_shape(client):
    response = client.get("/api/nope")
    assert response.status_code == 404
    assert response.json() == {"error": "not_found", "message": "Not Found", "details": []}


def test_wrong_method_uses_the_common_error_shape(client):
    response = client.post("/api/listings")
    assert response.status_code == 405
    assert response.json() == {"error": "method_not_allowed", "message": "Method Not Allowed", "details": []}
    assert "GET" in response.headers["allow"]


def test_unexpected_server_error_uses_the_common_error_shape_without_leaking(sample_listings):
    def broken_clock() -> date:
        raise RuntimeError("secret internal detail")

    app = create_app(listings=sample_listings, reference_date_provider=broken_clock)
    response = TestClient(app, raise_server_exceptions=False).get("/api/listings")

    assert response.status_code == 500
    assert response.json() == {
        "error": "internal_error",
        "message": "The server hit an unexpected error. Try again later.",
        "details": [],
    }
    assert "secret" not in response.text


def test_records_are_identified_by_source_plus_id():
    listings = [
        make_listing(id="42", source="MLS_A", address="Feed A house"),
        make_listing(id="42", source="MLS_B", address="Feed B house"),
    ]
    client = TestClient(create_app(listings=listings, reference_date_provider=lambda: REFERENCE_DATE))

    items = client.get("/api/listings").json()["items"]

    assert len(items) == 2
    assert {i["key"] for i in items} == {"MLS_A:42", "MLS_B:42"}


def test_reference_date_provider_is_used_for_recency():
    listing = make_listing(listed_date=date(2026, 1, 1))
    client = TestClient(create_app(listings=[listing], reference_date_provider=lambda: date(2026, 1, 1) + timedelta(days=90)))
    item = client.get("/api/listings").json()["items"][0]
    assert item["scoreBreakdown"]["recency"] == pytest.approx(0.5)


def test_tied_scores_fall_back_to_documented_order():
    ref = REFERENCE_DATE
    listings = [
        make_listing(id="2", source="MLS_B", listed_date=ref),
        make_listing(id="1", source="MLS_B", listed_date=ref),
        make_listing(id="9", source="MLS_A", listed_date=ref),
        make_listing(id="5", source="MLS_A", listed_date=ref - timedelta(days=1)),
    ]
    client = TestClient(create_app(listings=listings, reference_date_provider=lambda: ref))
    keys = [i["key"] for i in client.get("/api/listings").json()["items"]]
    assert keys == ["MLS_A:9", "MLS_B:1", "MLS_B:2", "MLS_A:5"]
