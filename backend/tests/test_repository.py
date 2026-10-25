from __future__ import annotations

import json
from datetime import date
from pathlib import Path

import pytest

from app.models import Photo
from app.repository import (
    DEFAULT_DATA_PATH,
    DuplicateListingError,
    InvalidListingIdentityError,
    OrphanPhotoEntryError,
    PHOTOS_DIR_NAME,
    index_listings,
    listing_from_dict,
    load_listings,
)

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


@pytest.mark.parametrize(
    ("field", "value", "reason"),
    [
        ("id", "A/2", "'/'"),  # could never be routed as /api/listings/{source}/{id}
        ("id", "B:1", "':'"),  # would collide with another identity in the source:id key
        ("source", "MLS:A", "':'"),
        ("source", "MLS/A", "'/'"),
        ("id", "", "empty"),
        ("id", "   ", "empty"),
        ("source", "", "empty"),
    ],
)
def test_identity_with_a_slash_colon_or_nothing_in_it_is_rejected(field, value, reason):
    with pytest.raises(InvalidListingIdentityError, match=rf"Listing {field} must not .*{reason}") as info:
        listing_from_dict({**RECORD, field: value})
    assert repr(value) in str(info.value)


def test_identity_rule_is_a_value_error_like_the_other_data_errors():
    assert issubclass(InvalidListingIdentityError, ValueError)


def test_invalid_identity_in_the_dataset_fails_at_load(tmp_path: Path):
    path = write_dataset(tmp_path, [RECORD, {**RECORD, "id": "2/b"}])
    with pytest.raises(InvalidListingIdentityError):
        load_listings(path)


def test_index_listings_maps_source_and_id_tuples(sample_listings):
    index = index_listings(sample_listings)
    assert len(index) == 12
    assert index[("MLS_A", "A1")] is sample_listings[0]
    assert ("MLS_A:A1", "") not in index


def test_index_listings_rejects_a_repeated_identity():
    first = listing_from_dict(RECORD)
    with pytest.raises(DuplicateListingError, match="Duplicate listing identity: MLS_A:1"):
        index_listings([first, listing_from_dict({**RECORD, "address": "elsewhere"})])


def test_sample_manifest_gives_every_listing_seven_photos_starting_with_the_exterior(sample_listings):
    for listing in sample_listings:
        assert len(listing.photos) == 7
        assert listing.photos[0] == Photo(file=f"{listing.source}-{listing.id}-exterior.jpg", caption="Exterior")


def test_every_file_named_in_the_sample_manifest_exists_in_data_photos(sample_listings):
    photo_dir = DEFAULT_DATA_PATH.parent / PHOTOS_DIR_NAME
    missing = [photo.file for listing in sample_listings for photo in listing.photos if not (photo_dir / photo.file).is_file()]

    assert missing == []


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
