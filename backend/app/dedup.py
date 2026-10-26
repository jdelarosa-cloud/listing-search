"""Cross-feed de-duplication: group the records that describe one home.

Two records are the same home when all of these hold:
- they come from different sources (within one feed `id` is the identity, so two records
  of one feed are two listings, never merged);
- their addresses are equal after `normalize_address` (addresses are free
  text and not normalized, so "Main St, Apt 4B" and "Main Street, Unit 4B" must compare
  equal);
- their coordinates are within MATCH_RADIUS_METERS, so the same street address in two
  different towns does not merge.

City, state, zip, beds, price and the rest are deliberately not compared: the data shows
that city/zip can differ slightly between feeds (A2 says 22150, B8 says 22151). Proximity
alone is never enough (A4 and B10 are both in Reston, about 600 m apart).

A home's records are its listing history. The most recently listed record is the current
listing, and the difference from the record listed before it is the price change. This is
an inference: `listedDate` is when a feed went live, not when a price changed, and no
price-update timestamp exists. It is why "newest wins" rather than "lowest price wins".

Grouping is deterministic: records are processed in (source, id) order, and a record joins
the first group that has no record from its source and where every member is within the
radius (no chaining through intermediate records).
"""

from __future__ import annotations

import math
from collections.abc import Sequence

from .models import Home, Listing

MATCH_RADIUS_METERS = 100.0
EARTH_RADIUS_METERS = 6_371_000.0

_WORDS = {
    "street": "st",
    "avenue": "ave",
    "av": "ave",
    "road": "rd",
    "drive": "dr",
    "lane": "ln",
    "court": "ct",
    "boulevard": "blvd",
    "place": "pl",
    "terrace": "ter",
    "circle": "cir",
    "parkway": "pkwy",
    "highway": "hwy",
    "square": "sq",
    "north": "n",
    "south": "s",
    "east": "e",
    "west": "w",
    "northeast": "ne",
    "northwest": "nw",
    "southeast": "se",
    "southwest": "sw",
    "apt": "#",
    "apartment": "#",
    "unit": "#",
    "suite": "#",
    "ste": "#",
}


def normalize_address(address: str) -> str:
    """A comparison key for an address; never shown to users."""
    text = address.casefold().replace(".", " ").replace(",", " ")
    tokens: list[str] = []
    for token in text.split():
        if token.startswith("#") and len(token) > 1:
            tokens.extend(["#", token[1:]])
        else:
            tokens.append(token)
    return " ".join(_WORDS.get(token, token) for token in tokens)


def distance_meters(a: Listing, b: Listing) -> float:
    lat1, lat2 = math.radians(a.latitude), math.radians(b.latitude)
    d_lat = lat2 - lat1
    d_lon = math.radians(b.longitude - a.longitude)
    h = math.sin(d_lat / 2) ** 2 + math.cos(lat1) * math.cos(lat2) * math.sin(d_lon / 2) ** 2
    return 2 * EARTH_RADIUS_METERS * math.asin(min(1.0, math.sqrt(h)))


# `id` is last only to make the order total; a home has at most one record per source, so
# source already decides any tie that gets that far.
def _history_key(listing: Listing) -> tuple[int, float, str, str]:
    return (-listing.listed_date.toordinal(), listing.price, listing.source, listing.id)


def _fits(listing: Listing, group: list[Listing]) -> bool:
    return all(
        member.source != listing.source and distance_meters(member, listing) <= MATCH_RADIUS_METERS
        for member in group
    )


def group_homes(listings: Sequence[Listing]) -> list[Home]:
    buckets: dict[str, list[list[Listing]]] = {}
    for listing in sorted(listings, key=lambda l: (l.source, l.id)):
        groups = buckets.setdefault(normalize_address(listing.address), [])
        for group in groups:
            if _fits(listing, group):
                group.append(listing)
                break
        else:
            groups.append([listing])
    homes = []
    for groups in buckets.values():
        for group in groups:
            history = sorted(group, key=_history_key)
            homes.append(Home(history[0], tuple(history[1:])))
    return sorted(homes, key=lambda h: (h.listing.source, h.listing.id))


def price_change(record: Listing, others: Sequence[Listing]) -> float | None:
    """Signed change from the most recent strictly earlier record (negative = cut).

    `others` must be in history order. None when nothing went live earlier or prices match.
    """
    for other in others:
        if other.listed_date < record.listed_date:
            change = record.price - other.price
            return change if change != 0 else None
    return None


def others_of(home: Home, record: Listing) -> tuple[Listing, ...]:
    return tuple(r for r in home.records if r.key != record.key)
