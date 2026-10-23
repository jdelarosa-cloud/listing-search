from __future__ import annotations

import json
from datetime import date
from pathlib import Path

import pytest

from app.repository import DuplicateListingError, listing_from_dict, load_listings


def test_loads_every_supplied_record(sample_listings):
    assert len(sample_listings) == 12


def test_keeps_pending_listings(sample_listings):
    statuses = {listing.status for listing in sample_listings}
    assert "pending" in statuses


def test_keeps_near_duplicates_from_different_feeds(sample_listings):
    pine_road = [l for l in sample_listings if l.address == "789 Pine Rd"]
    assert {l.key for l in pine_road} == {"MLS_A:A3", "MLS_B:B9"}


def test_parses_listed_date_and_numeric_fields(sample_listings):
    first = sample_listings[0]
    assert first.key == "MLS_A:A1"
    assert first.listed_date == date(2026, 8, 29)
    assert first.price == 450_000
    assert first.bedrooms == 2


def test_same_id_in_different_sources_is_allowed(tmp_path: Path):
    record = {
        "id": "1", "source": "MLS_A", "address": "x", "city": "c", "state": "s", "zip": "z",
        "price": 1, "bedrooms": 1, "bathrooms": 1, "sqft": 1, "latitude": 0, "longitude": 0,
        "listedDate": "2026-01-01", "status": "active", "description": "d",
    }
    path = tmp_path / "data.json"
    path.write_text(json.dumps([record, {**record, "source": "MLS_B"}]))

    listings = load_listings(path)

    assert [l.key for l in listings] == ["MLS_A:1", "MLS_B:1"]


def test_same_source_and_id_twice_is_rejected(tmp_path: Path):
    record = {
        "id": "1", "source": "MLS_A", "address": "x", "city": "c", "state": "s", "zip": "z",
        "price": 1, "bedrooms": 1, "bathrooms": 1, "sqft": 1, "latitude": 0, "longitude": 0,
        "listedDate": "2026-01-01", "status": "active", "description": "d",
    }
    path = tmp_path / "data.json"
    path.write_text(json.dumps([record, record]))

    with pytest.raises(DuplicateListingError):
        load_listings(path)


def test_invalid_date_fails_fast():
    record = {
        "id": "1", "source": "MLS_A", "address": "x", "city": "c", "state": "s", "zip": "z",
        "price": 1, "bedrooms": 1, "bathrooms": 1, "sqft": 1, "latitude": 0, "longitude": 0,
        "listedDate": "not-a-date", "status": "active", "description": "d",
    }
    with pytest.raises(ValueError):
        listing_from_dict(record)
