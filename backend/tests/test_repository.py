from __future__ import annotations

import json
from datetime import date
from pathlib import Path

import pytest

from app.models import Photo
from app.repository import DuplicateListingError, OrphanPhotoEntryError, listing_from_dict, load_listings

RECORD = {
    "id": "1", "source": "MLS_A", "address": "x", "city": "c", "state": "s", "zip": "z",
    "price": 1, "bedrooms": 1, "bathrooms": 1, "sqft": 1, "latitude": 0, "longitude": 0,
    "listedDate": "2026-01-01", "status": "active", "description": "d",
}


def write_dataset(directory: Path, records: list[dict], manifest: dict | None = None) -> Path:
    path = directory / "data.json"
    path.write_text(json.dumps(records))
    if manifest is not None:
        (directory / "photos.json").write_text(json.dumps(manifest))
    return path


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


def test_sample_manifest_gives_every_listing_an_exterior_and_an_interior(sample_listings):
    for listing in sample_listings:
        stem = f"{listing.source}-{listing.id}"
        assert listing.photos == (
            Photo(file=f"{stem}-exterior.jpg", caption="Exterior"),
            Photo(file=f"{stem}-interior.jpg", caption="Interior"),
        )


def test_manifest_photos_are_attached_by_source_and_id(tmp_path: Path):
    manifest = {"MLS_B:1": [{"file": "b1.jpg", "caption": "Front"}, {"file": "b1-in.jpg", "caption": "Kitchen"}]}
    path = write_dataset(tmp_path, [RECORD, {**RECORD, "source": "MLS_B"}], manifest)

    listings = load_listings(path)

    assert listings[1].key == "MLS_B:1"
    assert listings[1].photos == (Photo("b1.jpg", "Front"), Photo("b1-in.jpg", "Kitchen"))


def test_listing_without_a_manifest_entry_has_no_photos(tmp_path: Path):
    manifest = {"MLS_B:1": [{"file": "b1.jpg", "caption": "Front"}]}
    path = write_dataset(tmp_path, [RECORD, {**RECORD, "source": "MLS_B"}], manifest)

    listings = load_listings(path)

    assert listings[0].key == "MLS_A:1"
    assert listings[0].photos == ()


def test_missing_default_manifest_means_no_photos(tmp_path: Path):
    path = write_dataset(tmp_path, [RECORD])

    assert load_listings(path)[0].photos == ()


def test_manifest_entry_for_an_unknown_listing_fails_fast(tmp_path: Path):
    manifest = {"MLS_A:1": [], "MLS_C:9": [{"file": "x.jpg", "caption": "Exterior"}]}
    path = write_dataset(tmp_path, [RECORD], manifest)

    with pytest.raises(OrphanPhotoEntryError, match="MLS_C:9"):
        load_listings(path)


def test_explicit_manifest_path_overrides_the_default(tmp_path: Path):
    path = write_dataset(tmp_path, [RECORD], {"MLS_A:1": [{"file": "default.jpg", "caption": "Exterior"}]})
    other = tmp_path / "elsewhere.json"
    other.write_text(json.dumps({"MLS_A:1": [{"file": "other.jpg", "caption": "Exterior"}]}))

    assert load_listings(path, other)[0].photos == (Photo("other.jpg", "Exterior"),)


def test_explicit_manifest_path_that_does_not_exist_fails_fast(tmp_path: Path):
    path = write_dataset(tmp_path, [RECORD])

    with pytest.raises(FileNotFoundError):
        load_listings(path, tmp_path / "missing.json")


def test_manifest_entry_without_a_file_name_fails_fast(tmp_path: Path):
    path = write_dataset(tmp_path, [RECORD], {"MLS_A:1": [{"caption": "Exterior"}]})

    with pytest.raises(KeyError):
        load_listings(path)
