"""Domain model for a listing.

A plain frozen dataclass with no framework coupling, so filtering, scoring and
pagination can be unit-tested without FastAPI.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date


@dataclass(frozen=True)
class Photo:
    file: str  # file name inside the photos directory, served at /api/photos/<file>
    caption: str


@dataclass(frozen=True)
class Listing:
    id: str
    source: str
    address: str
    city: str
    state: str
    zip: str
    price: float
    bedrooms: int
    bathrooms: float
    sqft: int
    latitude: float
    longitude: float
    listed_date: date
    status: str
    description: str
    photos: tuple[Photo, ...] = ()

    @property
    def key(self) -> str:
        """Globally unique identity.

        `id` is only unique within one feed, so two feeds can both have an "A1".
        `source` + `id` is unique across the whole dataset.
        """
        return f"{self.source}:{self.id}"


@dataclass(frozen=True)
class Home:
    """One physical home: its current record plus the same home's records from other feeds.

    `listing` is one real record, never a blend of several, so a search card and that
    record's detail page always agree. `also_listed` is newest first.
    """

    listing: Listing
    also_listed: tuple[Listing, ...] = ()

    @property
    def records(self) -> tuple[Listing, ...]:
        return (self.listing, *self.also_listed)
