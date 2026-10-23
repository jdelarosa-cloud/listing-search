"""Loads the JSON dataset into memory.

Deliberately does no filtering and no de-duplication: every supplied record
(including "pending" listings and near-duplicates across feeds) is kept, because
no requirement asks for them to be dropped. The only check is that
source + id is unique, since that is how we identify a record.
"""

from __future__ import annotations

import json
from datetime import date
from pathlib import Path
from typing import Any

from .models import Listing

# <repo root>/data/sample_listings.json
DEFAULT_DATA_PATH = Path(__file__).resolve().parent.parent.parent / "data" / "sample_listings.json"


class DuplicateListingError(ValueError):
    """Raised when two records share the same source + id."""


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


def load_listings(path: Path = DEFAULT_DATA_PATH) -> list[Listing]:
    """Read the dataset file and return listings in file order."""
    with path.open(encoding="utf-8") as handle:
        raw_records = json.load(handle)

    listings = [listing_from_dict(record) for record in raw_records]

    seen: set[str] = set()
    for listing in listings:
        if listing.key in seen:
            raise DuplicateListingError(f"Duplicate listing identity: {listing.key}")
        seen.add(listing.key)

    return listings
