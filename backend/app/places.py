"""Place suggestions for GET /api/places.

The candidate list (cities, ZIPs, states, counties, regions, streets) and each candidate's
home count are computed once at startup, because the listings are fixed for the life of
the process. Counts come from `LocationMatcher` run on the candidate's own `value`, so a
suggestion's "N homes" is exactly what searching that value returns.
"""

from __future__ import annotations

from dataclasses import dataclass

from .location import STATES, Gazetteer, LocationMatcher, normalise, split_places, street_words
from .models import Home, Listing

KIND_ORDER = ("city", "zip", "county", "region", "state", "street")


@dataclass(frozen=True)
class Candidate:
    label: str
    value: str
    kind: str
    count: int
    detail: str | None = None
    state: str | None = None  # USPS code, so "va" finds everything in Virginia

    def to_json(self) -> dict[str, object]:
        item: dict[str, object] = {
            "label": self.label,
            "value": self.value,
            "kind": self.kind,
            "count": self.count,
        }
        if self.detail is not None:
            item["detail"] = self.detail
        return item


def _street_label(address: str) -> str | None:
    """`123 Main St, Apt 4B` -> `Main St`; None when there is no street name."""
    first = address.split(",", 1)[0].split()
    if first and first[0][0].isdigit():
        first = first[1:]
    return " ".join(first) or None


def build_candidates(
    listings: list[Listing], gazetteer: Gazetteer, homes: list[Home] | None = None
) -> list[Candidate]:
    """Labels come from every record; counts are homes, a home counting once when any of its
    records matches (the same rule search applies)."""
    if homes is None:
        homes = [Home(listing) for listing in listings]
    raw: list[Candidate] = []
    seen: set[tuple[str, ...]] = set()

    def add(label: str, value: str, kind: str, detail: str | None, state: str | None) -> None:
        key = (kind, *street_words(label)) if kind == "street" else (kind, normalise(label))
        if key in seen:
            return
        seen.add(key)
        raw.append(Candidate(label, value, kind, 0, detail, state))

    for listing in listings:
        place = f"{listing.city}, {listing.state}"
        add(place, place, "city", None, listing.state.upper())
        add(listing.zip, listing.zip, "zip", place, listing.state.upper())
        name = STATES.get(listing.state.upper())
        if name is not None:
            add(name, name, "state", None, listing.state.upper())
        street = _street_label(listing.address)
        if street is not None:
            add(street, street, "street", place, listing.state.upper())
    for area in gazetteer.areas:
        label = f"{area.name}, {area.state}" if area.kind == "county" else area.name
        add(label, label, area.kind, None, area.state)

    counted: list[Candidate] = []
    for candidate in raw:
        matcher = LocationMatcher(split_places(candidate.value), gazetteer)
        count = sum(1 for home in homes if any(matcher.matches(r) for r in home.records))
        if count > 0:
            counted.append(Candidate(**{**candidate.__dict__, "count": count}))
    return counted


def _words(label: str) -> list[str]:
    return label.replace(",", " ").split()


def suggest(candidates: list[Candidate], q: str, limit: int) -> list[Candidate]:
    """Label-prefix matches first (a state's own code counts, so `va` leads with Virginia), then
    word-prefix or state-code matches; within a tier by kind, then label."""
    needle = normalise(q)
    if not needle:
        return []
    ranked: list[tuple[int, int, str, Candidate]] = []
    for candidate in candidates:
        label = normalise(candidate.label)
        is_state_code = candidate.state is not None and needle == candidate.state.casefold()
        if label.startswith(needle) or (candidate.kind == "state" and is_state_code):
            tier = 0
        elif any(word.startswith(needle) for word in _words(label)) or is_state_code:
            tier = 1
        else:
            continue
        ranked.append((tier, KIND_ORDER.index(candidate.kind), label, candidate))
    ranked.sort(key=lambda row: row[:3])
    return [row[3] for row in ranked[:limit]]
