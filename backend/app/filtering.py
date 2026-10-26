"""Filter predicates. A listing is kept only if it passes every supplied filter.

- Numeric filters are inclusive (price == minPrice matches).
- city: exact match after trimming, case-insensitive.
- location: free text naming one or more places (see location.py); a listing is kept when any
  place matches. Independent of city; when both are given, both must hold.
- keyword: case-insensitive substring of description.
- A filter that is None is not applied.
"""

from __future__ import annotations

from .location import Gazetteer, LocationMatcher
from .models import Listing
from .validation import SearchQuery


def matches(listing: Listing, query: SearchQuery, location: LocationMatcher | None = None) -> bool:
    if query.min_price is not None and listing.price < query.min_price:
        return False
    if query.max_price is not None and listing.price > query.max_price:
        return False
    if query.min_bedrooms is not None and listing.bedrooms < query.min_bedrooms:
        return False
    if query.city is not None and listing.city.strip().casefold() != query.city.casefold():
        return False
    if query.location is not None:
        if location is None:
            raise ValueError("a query with a location needs a LocationMatcher (see apply_filters)")
        if not location.matches(listing):
            return False
    if query.keyword is not None and query.keyword.casefold() not in listing.description.casefold():
        return False
    return True


def apply_filters(
    listings: list[Listing], query: SearchQuery, gazetteer: Gazetteer | None = None
) -> list[Listing]:
    location = None
    if query.location is not None:
        location = LocationMatcher(query.location, gazetteer or Gazetteer())
    return [listing for listing in listings if matches(listing, query, location)]
