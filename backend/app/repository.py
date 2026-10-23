"""Loads the JSON dataset (and its photo manifest) into memory.

Deliberately does no filtering and no de-duplication: every supplied record
(including "pending" listings and near-duplicates across feeds) is kept, because
no requirement asks for them to be dropped. The only check is that
source + id is unique, since that is how we identify a record.

Photos come from a separate manifest, `photos.json`, keyed by `source:id`:
    {"MLS_A:A1": [{"file": "MLS_A-A1-exterior.jpg", "caption": "Exterior"}, ...]}
A listing with no entry simply has no photos. An entry for a listing that does
not exist fails fast, like a duplicate identity does: it means the manifest and
the dataset have drifted apart.
"""

from __future__ import annotations

import json
from dataclasses import replace
from datetime import date
from pathlib import Path
from typing import Any

from .models import Listing, Photo

# <repo root>/data/sample_listings.json
DEFAULT_DATA_PATH = Path(__file__).resolve().parent.parent.parent / "data" / "sample_listings.json"
PHOTOS_MANIFEST_NAME = "photos.json"  # looked for next to the listings file
PHOTOS_DIR_NAME = "photos"  # likewise


class DuplicateListingError(ValueError):
    """Raised when two records share the same source + id."""


class OrphanPhotoEntryError(ValueError):
    """Raised when the photo manifest has an entry for a listing that does not exist."""


def listing_from_dict(raw: dict[str, Any]) -> Listing:
    """Convert one raw JSON object into a Listing. Fails fast on bad data."""
    return Listing(
        id=str(raw["id"]),
        source=str(raw["source"]),
        address=str(raw["address"]),
        city=str(raw["city"]),
        state=str(raw["state"]),
        zip=str(raw["zip"]),
        price=float(raw["price"]),
        bedrooms=int(raw["bedrooms"]),
        bathrooms=float(raw["bathrooms"]),
        sqft=int(raw["sqft"]),
        latitude=float(raw["latitude"]),
        longitude=float(raw["longitude"]),
        listed_date=date.fromisoformat(raw["listedDate"]),
        status=str(raw["status"]),
        description=str(raw["description"]),
    )


def load_photo_manifest(path: Path) -> dict[str, tuple[Photo, ...]]:
    """Read the photo manifest: listing key -> photos, in manifest order."""
    with path.open(encoding="utf-8") as handle:
        raw_manifest = json.load(handle)
    return {
        str(key): tuple(Photo(file=str(photo["file"]), caption=str(photo["caption"])) for photo in photos)
        for key, photos in raw_manifest.items()
    }


def attach_photos(listings: list[Listing], manifest: dict[str, tuple[Photo, ...]]) -> list[Listing]:
    known = {listing.key for listing in listings}
    orphans = sorted(key for key in manifest if key not in known)
    if orphans:
        raise OrphanPhotoEntryError(f"Photo manifest names unknown listings: {', '.join(orphans)}")
    return [replace(listing, photos=manifest.get(listing.key, ())) for listing in listings]


def load_listings(path: Path = DEFAULT_DATA_PATH, photos_path: Path | None = None) -> list[Listing]:
    """Read the dataset file and return listings in file order, with their photos.

    `photos_path` defaults to `photos.json` next to the dataset; a missing
    default manifest just means no photos. An explicitly given path must exist.
    """
    with path.open(encoding="utf-8") as handle:
        raw_records = json.load(handle)

    listings = [listing_from_dict(record) for record in raw_records]

    seen: set[str] = set()
    for listing in listings:
        if listing.key in seen:
            raise DuplicateListingError(f"Duplicate listing identity: {listing.key}")
        seen.add(listing.key)

    if photos_path is None:
        photos_path = path.parent / PHOTOS_MANIFEST_NAME
        if not photos_path.is_file():
            return listings
    return attach_photos(listings, load_photo_manifest(photos_path))
