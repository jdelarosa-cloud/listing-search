"""API shape of de-duplication: alsoListed, priceChange and detail routes for every record."""

from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

from app.main import create_app

from .factories import REFERENCE_DATE

MERGED = {
    "MLS_A:A1": ("MLS_B:B7", -2000),
    "MLS_A:A2": ("MLS_B:B8", -2500),
    "MLS_A:A3": ("MLS_B:B9", -500),
    "MLS_A:A5": ("MLS_B:B11", 5000),
}
OLDER = {older: current for current, (older, _) in MERGED.items()}


@pytest.fixture()
def client(sample_listings) -> TestClient:
    return TestClient(create_app(listings=sample_listings, reference_date_provider=lambda: REFERENCE_DATE))


def test_search_returns_one_item_per_home_as_its_newer_record(client):
    body = client.get("/api/listings", params={"pageSize": 100}).json()
    by_key = {i["key"]: i for i in body["items"]}

    assert body["total"] == 8 and len(by_key) == 8
    for key, (older, change) in MERGED.items():
        assert older not in by_key
        assert [o["key"] for o in by_key[key]["alsoListed"]] == [older]
        assert by_key[key]["priceChange"] == change
    assert "MLS_A:A4" in by_key and "MLS_B:B10" in by_key


def test_also_listed_entry_shape_and_single_feed_home(client):
    by_key = {i["key"]: i for i in client.get("/api/listings", params={"pageSize": 100}).json()["items"]}

    assert by_key["MLS_A:A3"]["alsoListed"] == [
        {"key": "MLS_B:B9", "source": "MLS_B", "id": "B9", "price": 399500, "listedDate": "2026-08-25"}
    ]
    assert by_key["MLS_A:A6"]["alsoListed"] == [] and by_key["MLS_A:A6"]["priceChange"] is None


def test_detail_of_an_older_record_is_its_own_data_and_lists_the_newer_one(client):
    response = client.get("/api/listings/MLS_B/B9")
    body = response.json()

    assert response.status_code == 200
    assert body["key"] == "MLS_B:B9" and body["price"] == 399500
    assert [o["key"] for o in body["alsoListed"]] == ["MLS_A:A3"]
    assert body["alsoListed"][0]["price"] == 399000
    assert body["priceChange"] is None


def test_detail_of_a_current_record_lists_the_older_one_with_its_price_change(client):
    body = client.get("/api/listings/MLS_A/A3").json()
    assert [o["key"] for o in body["alsoListed"]] == ["MLS_B:B9"]
    assert body["priceChange"] == -500


def test_every_record_still_has_a_detail_route(client, sample_listings):
    assert len(sample_listings) == 12
    for listing in sample_listings:
        response = client.get(f"/api/listings/{listing.source}/{listing.id}")
        assert response.status_code == 200
        body = response.json()
        assert body["key"] == listing.key
        assert body["priceChange"] == MERGED.get(listing.key, (None, None))[1]
        merged_partner = listing.key in MERGED or listing.key in OLDER
        assert len(body["alsoListed"]) == (1 if merged_partner else 0)
