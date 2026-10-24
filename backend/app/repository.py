"""Loads the JSON dataset (and its photo manifest) into memory.

Deliberately does no filtering and no de-duplication: every supplied record
(including "pending" listings and near-duplicates across feeds) is kept, because
no requirement asks for them to be dropped. The only checks are on the record
identity, since source + id is how we identify a record:

- `(source, id)` must be unique (`index_listings`).
- Neither `source` nor `id` may be empty or contain `/` or `:`. The API path is
  `/api/listings/{source}/{id}`, so a `/` inside either part could never be
  routed to its listing, and `Listing.key` joins them as `source:id`, so a `:`
  would let two different identities collide on one key (`"A:B" + "C"` and
  `"A" + "B:C"`).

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


class InvalidListingIdentityError(ValueError):
    """Raised when a record's source or id is empty or contains `/` or `:` (see module docstring)."""


class OrphanPhotoEntryError(ValueError):
    """Raised when the photo manifest has an entry for a listing that does not exist."""


_FORBIDDEN_IDENTITY_CHARACTERS = ("/", ":")


def _check_identity_part(field: str, value: str) -> None:
    if not value.strip():
        raise InvalidListingIdentityError(f"Listing {field} must not be empty (got {value!r})")
    for character in _FORBIDDEN_IDENTITY_CHARACTERS:
        if character in value:
            raise InvalidListingIdentityError(f"Listing {field} must not contain {character!r} (got {value!r})")


def listing_from_dict(raw: dict[str, Any]) -> Listing:
    """Convert one raw JSON object into a Listing. Fails fast on bad data."""
    listing_id = str(raw["id"])
    source = str(raw["source"])
    _check_identity_part("id", listing_id)
    _check_identity_part("source", source)
    return Listing(
        id=listing_id,
        source=source,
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


def index_listings(listings: list[Listing]) -> dict[tuple[str, str], Listing]:
    """Map `(source, id)` to its listing, rejecting a repeated identity."""
    by_identity: dict[tuple[str, str], Listing] = {}
    for listing in listings:
        identity = (listing.source, listing.id)
        if identity in by_identity:
            raise DuplicateListingError(f"Duplicate listing identity: {listing.key}")
        by_identity[identity] = listing
    return by_identity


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
    index_listings(listings)  # uniqueness check only; create_app builds the lookup it keeps

    if photos_path is None:
        photos_path = path.parent / PHOTOS_MANIFEST_NAME
        if not photos_path.is_file():
            return listings
    return attach_photos(listings, load_photo_manifest(photos_path))
