"""Filter predicates. A listing is kept only if it passes every supplied filter.

Search filters homes (see dedup.py): numeric filters look at the home's current record, the
price and bedroom count the user sees, so an older feed's stale price never makes a home
match. Text filters (city, location, keyword) pass when any record of the home passes, each
filter on its own, because the feeds describe and place the same home differently.

- Numeric filters are inclusive (price == minPrice matches).
- city: exact match after trimming, case-insensitive.
- location: free text naming one or more places (see location.py); a listing is kept when any
  place matches. Independent of city; when both are given, both must hold.
- keyword: case-insensitive substring of description.
- A filter that is None is not applied.
"""

from __future__ import annotations

from collections.abc import Sequence

from .location import Gazetteer, LocationMatcher
from .models import Home, Listing
from .validation import SearchQuery


def matches_home(home: Home, query: SearchQuery, location: LocationMatcher | None = None) -> bool:
    current = home.listing
    if query.min_price is not None and current.price < query.min_price:
        return False
    if query.max_price is not None and current.price > query.max_price:
        return False
    if query.min_bedrooms is not None and current.bedrooms < query.min_bedrooms:
        return False
    if query.city is not None and not any(
        r.city.strip().casefold() == query.city.casefold() for r in home.records
    ):
        return False
    if query.location is not None:
        if location is None:
            raise ValueError("a query with a location needs a LocationMatcher (see apply_filters)")
        if not any(location.matches(r) for r in home.records):
            return False
    if query.keyword is not None and not any(
        query.keyword.casefold() in r.description.casefold() for r in home.records
    ):
        return False
    return True


def matches(listing: Listing, query: SearchQuery, location: LocationMatcher | None = None) -> bool:
    """A single listing is a home with no other records, so this is the same check search runs."""
    return matches_home(Home(listing), query, location)


def apply_filters(
    homes: Sequence[Home], query: SearchQuery, gazetteer: Gazetteer | None = None
) -> list[Home]:
    location = None
    if query.location is not None:
        location = LocationMatcher(query.location, gazetteer or Gazetteer())
    return [home for home in homes if matches_home(home, query, location)]
