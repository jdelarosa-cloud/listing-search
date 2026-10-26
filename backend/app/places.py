"""Place suggestions for GET /api/places.

The candidate list (cities, ZIPs, states, counties, regions, streets) and each candidate's
home count are computed once at startup, because the listings are fixed for the life of
the process. A suggestion's "N homes" is exactly what searching its `value` returns: the
count is taken from indexes over every home's records (by city, ZIP, state and street word),
applying the same compiled `Place` the `location` filter uses, and a home counts once when
any of its records matches (the rule search applies, see dedup.py). Building is close to
linear in the number of records. Anything the indexes do not cover (a ZIP prefix, a country
alias) is counted by scanning, so it can only be slower, never different.

Streets: one candidate per street name (`Main St`), however many cities have one. The
`location` grammar has no "street in this city" form, so searching `Main St` finds that
street in every city, and the detail says which city when there is one, else "N cities".
"""

from __future__ import annotations

from collections.abc import Collection, Sequence
from dataclasses import dataclass, field, replace

from .location import (
    STATES,
    Gazetteer,
    LocationMatcher,
    Place,
    compile_places,
    contains_run,
    normalise,
    split_places,
    street_words,
)
from .models import Home, Listing

KIND_ORDER = ("city", "zip", "county", "region", "state", "street")


def _words(label: str) -> list[str]:
    return label.replace(",", " ").split()


@dataclass(frozen=True)
class Candidate:
    label: str
    value: str
    kind: str
    count: int
    detail: str | None = None
    state: str | None = None  # USPS code, so "va" finds everything in Virginia
    # The label normalised and split into words once, when the candidate is built, for `suggest`.
    key: str = field(init=False, repr=False, compare=False)
    key_words: tuple[str, ...] = field(init=False, repr=False, compare=False)

    def __post_init__(self) -> None:
        key = normalise(self.label)
        object.__setattr__(self, "key", key)
        object.__setattr__(self, "key_words", tuple(_words(key)))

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


class _Index:
    """Record positions by city, ZIP, state and street word, built once over every home's records.

    `count` answers in homes: positions are records, and `home_of` maps each back to its home.
    """

    def __init__(self, homes: Sequence[Home]):
        self.listings: list[Listing] = [record for home in homes for record in home.records]
        self.home_of: list[int] = [h for h, home in enumerate(homes) for _ in home.records]
        self.by_city: dict[str, list[int]] = {}
        self.by_zip: dict[str, list[int]] = {}
        self.by_state: dict[str, list[int]] = {}
        self.by_word: dict[str, list[int]] = {}
        self.words: list[tuple[str, ...]] = []
        for position, listing in enumerate(self.listings):
            self.by_city.setdefault(normalise(listing.city), []).append(position)
            self.by_zip.setdefault(listing.zip, []).append(position)
            self.by_state.setdefault(listing.state.upper(), []).append(position)
            words = street_words(listing.address)
            self.words.append(words)
            for word in set(words):
                self.by_word.setdefault(word, []).append(position)

    def count(self, place: Place) -> int:
        """How many homes have a record `place.matches`, using the indexes where the place allows."""
        positions = self._positions(place)
        if positions is None:
            matching: Collection[int] = [p for p, listing in enumerate(self.listings) if place.matches(listing)]
        elif place.spec.state is not None:
            state = place.spec.state
            matching = [p for p in positions if self.listings[p].state.upper() == state]
        else:
            matching = positions
        return len({self.home_of[p] for p in matching})

    def _positions(self, place: Place) -> Collection[int] | None:
        """Candidate positions before the place's `, ST` qualifier; None to scan instead."""
        if place.zip_prefix is not None:
            return None
        if place.everything:
            return range(len(self.listings))
        if place.zip_exact is not None:
            return self.by_zip.get(place.zip_exact, [])
        if place.state is not None:
            return self.by_state.get(place.state, [])
        if place.zips is not None:
            return [p for z in place.zips for p in self.by_zip.get(z, [])]
        found: set[int] = set()
        if not place.street_only:
            found.update(self.by_city.get(place.city or "", []))
        if place.words:
            found.update(p for p in self.by_word.get(place.words[0], []) if contains_run(self.words[p], place.words))
        return found


def build_candidates(homes: Sequence[Home], gazetteer: Gazetteer) -> list[Candidate]:
    """Every suggestion with its count, dropping those with none.

    Labels come from every record; counts are homes, a home counting once when any of its
    records matches (the same rule search applies). `gazetteer` must be the one searches use,
    already knowing the listings' cities (`create_app` attaches them once,
    `Gazetteer.with_places`): a count equals a search's total only when both read a city name,
    and a state's name qualified by a code, the same way.
    """
    raw: list[Candidate] = []
    seen: set[tuple[str, str]] = set()
    streets: dict[tuple[str, ...], tuple[str, list[tuple[str, str]]]] = {}

    def add(label: str, value: str, kind: str, detail: str | None, state: str | None) -> None:
        key = (kind, normalise(label))
        if key in seen:
            return
        seen.add(key)
        raw.append(Candidate(label, value, kind, 0, detail, state))

    for listing in (r for home in homes for r in home.records):
        place = f"{listing.city}, {listing.state}"
        add(place, place, "city", None, listing.state.upper())
        add(listing.zip, listing.zip, "zip", place, listing.state.upper())
        name = STATES.get(listing.state.upper())
        if name is not None:
            add(name, name, "state", None, listing.state.upper())
        street = _street_label(listing.address)
        if street is not None:
            _label, where = streets.setdefault(street_words(street), (street, []))
            if (place, listing.state.upper()) not in where:
                where.append((place, listing.state.upper()))
    for area in gazetteer.areas:
        label = f"{area.name}, {area.state}" if area.kind == "county" else area.name
        add(label, label, area.kind, None, area.state)
    for label, where in streets.values():
        states = {state for _place, state in where}
        detail = where[0][0] if len(where) == 1 else f"{len(where)} cities"
        raw.append(Candidate(label, label, "street", 0, detail, states.pop() if len(states) == 1 else None))

    index = _Index(homes)
    counted: list[Candidate] = []
    for candidate in raw:
        specs = split_places(candidate.value)
        places = compile_places(specs, gazetteer)
        if len(places) == 1:
            count = index.count(places[0])
        else:  # a label that reads as several places (an `or` in a street name): count by scanning
            matcher = LocationMatcher(specs, gazetteer)
            count = sum(1 for home in homes if any(matcher.matches(r) for r in home.records))
        if count > 0:
            counted.append(replace(candidate, count=count))
    return counted


def suggest(candidates: list[Candidate], q: str, limit: int) -> list[Candidate]:
    """Label-prefix matches first (a state's own code counts, so `va` leads with Virginia), then
    word-prefix or state-code matches; within a tier by kind, then label."""
    needle = normalise(q)
    if not needle:
        return []
    ranked: list[tuple[int, int, str, Candidate]] = []
    for candidate in candidates:
        label = candidate.key
        is_state_code = candidate.state is not None and needle == candidate.state.casefold()
        if label.startswith(needle) or (candidate.kind == "state" and is_state_code):
            tier = 0
        elif any(word.startswith(needle) for word in candidate.key_words) or is_state_code:
            tier = 1
        else:
            continue
        ranked.append((tier, KIND_ORDER.index(candidate.kind), label, candidate))
    ranked.sort(key=lambda row: row[:3])
    return [row[3] for row in ranked[:limit]]
