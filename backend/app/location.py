"""Interprets the free-text `location` filter.

Two stages, so validation needs no data and matching needs no parsing:

1. `split_places` turns the text into `PlaceSpec`s (pure string work, no gazetteer).
   Validation uses it to enforce the place limit.
2. `LocationMatcher` binds those specs to a `Gazetteer` (counties and regions, data in
   `data/places.json`) and answers "does this listing match any place?".

Everything here is linear in the input: scanning is by index, the only regular expression
is one single-class word scan, and the 200-character limit is checked by the caller before
any splitting. See README section 4 for the grammar.
"""

from __future__ import annotations

import re
from collections.abc import Iterable
from dataclasses import dataclass, field

from .models import Listing

MAX_LOCATION_LENGTH = 200
MAX_PLACES = 10

STATES: dict[str, str] = {
    "AL": "Alabama", "AK": "Alaska", "AZ": "Arizona", "AR": "Arkansas", "CA": "California",
    "CO": "Colorado", "CT": "Connecticut", "DE": "Delaware", "DC": "District of Columbia",
    "FL": "Florida", "GA": "Georgia", "HI": "Hawaii", "ID": "Idaho", "IL": "Illinois",
    "IN": "Indiana", "IA": "Iowa", "KS": "Kansas", "KY": "Kentucky", "LA": "Louisiana",
    "ME": "Maine", "MD": "Maryland", "MA": "Massachusetts", "MI": "Michigan", "MN": "Minnesota",
    "MS": "Mississippi", "MO": "Missouri", "MT": "Montana", "NE": "Nebraska", "NV": "Nevada",
    "NH": "New Hampshire", "NJ": "New Jersey", "NM": "New Mexico", "NY": "New York",
    "NC": "North Carolina", "ND": "North Dakota", "OH": "Ohio", "OK": "Oklahoma", "OR": "Oregon",
    "PA": "Pennsylvania", "PR": "Puerto Rico", "RI": "Rhode Island", "SC": "South Carolina",
    "SD": "South Dakota", "TN": "Tennessee", "TX": "Texas", "UT": "Utah", "VT": "Vermont",
    "VA": "Virginia", "WA": "Washington", "WV": "West Virginia", "WI": "Wisconsin", "WY": "Wyoming",
}

COUNTRY_ALIASES = frozenset(
    {"us", "u.s", "usa", "u.s.a", "united states", "united states of america", "america"}
)

# Abbreviation -> full word. Both the query and the address are mapped through this, so
# "St" and "Street" meet in the middle whichever side wrote which.
STREET_ABBREVIATIONS: dict[str, str] = {
    "st": "street", "ave": "avenue", "rd": "road", "dr": "drive", "ct": "court",
    "ln": "lane", "blvd": "boulevard", "pl": "place", "cir": "circle", "ter": "terrace",
    "pkwy": "parkway", "hwy": "highway",
}
STREET_TYPES = frozenset(STREET_ABBREVIATIONS.values()) | {"way"}

_WORD = re.compile(r"[^\W_]+")  # one quantifier over a single class: linear
_STATE_BY_NAME = {name.casefold(): code for code, name in STATES.items()}


def normalise(text: str) -> str:
    """Trim, collapse inner whitespace, case-fold and drop trailing dots."""
    return " ".join(text.split()).casefold().rstrip(".").rstrip()


def state_code(text: str) -> str | None:
    """The USPS code for a normalised state code or full name, else None."""
    if len(text) == 2 and text.upper() in STATES:
        return text.upper()
    return _STATE_BY_NAME.get(text)


def street_words(text: str) -> tuple[str, ...]:
    return tuple(STREET_ABBREVIATIONS.get(w, w) for w in _WORD.findall(text.casefold()))


@dataclass(frozen=True)
class PlaceSpec:
    """One place as typed: a normalised head plus optional trailing qualifiers."""

    head: str
    state: str | None = None  # USPS code from a ", ST" qualifier
    country: bool = False  # a ", USA" style qualifier (matches everything)


def _neighbour(text: str, index: int, step: int) -> str:
    """The nearest non-space character from `index` in direction `step`, or "" at an end."""
    while 0 <= index < len(text):
        if not text[index].isspace():
            return text[index]
        index += step
    return ""


def _is_state_code_or(text: str, start: int) -> bool:
    """`or` at `start` is Oregon's code, not the word, when it follows a comma and ends the place.

    `Springfield, OR` and `Reston, OR, USA` are Oregon; `Reston, or Vienna` and `Reston or `
    (still typing) are separators. Mirrored in frontend/src/places.ts.
    """
    return _neighbour(text, start - 1, -1) == "," and _neighbour(text, start + 2, 1) in ("", ",", ";", "|")


def _split_on_separators(text: str) -> list[str]:
    """Split on `;`, `|` and the whole word `or` (case-insensitive), except Oregon's `OR`.

    A text that is only `or` is the state code (so `OR` filters to Oregon).
    """
    if text.strip().casefold() == "or":
        return [text]
    pieces: list[str] = []
    start = 0
    n = len(text)
    i = 0
    while i < n:
        ch = text[i]
        if ch in ";|":
            pieces.append(text[start:i])
            start = i + 1
            i += 1
        elif (
            ch in "oO"
            and i + 1 < n
            and text[i + 1] in "rR"
            and (i == 0 or not text[i - 1].isalnum())
            and (i + 2 == n or not text[i + 2].isalnum())
            and not _is_state_code_or(text, i)
        ):
            pieces.append(text[start:i])
            start = i + 2
            i += 2
        else:
            i += 1
    pieces.append(text[start:])
    return pieces


def _group_commas(chunk: str) -> list[PlaceSpec]:
    """`Reston, VA` is one qualified place; `Reston, Vienna` is two."""
    heads: list[str] = []
    states: list[str | None] = []
    countries: list[bool] = []
    for raw in chunk.split(","):
        piece = normalise(raw)
        if not piece:
            continue
        if heads:
            if piece in COUNTRY_ALIASES and not countries[-1]:
                countries[-1] = True
                continue
            code = state_code(piece)
            # `VA, MD` stays two states, but a state's full name followed by a two-letter code
            # (`Washington, DC`) is a place named like a state, qualified by that code.
            head_is_state = state_code(heads[-1]) is not None
            if code is not None and states[-1] is None and (
                not head_is_state or (len(piece) == 2 and len(heads[-1]) > 2)
            ):
                states[-1] = code
                continue
        heads.append(piece)
        states.append(None)
        countries.append(False)
    return [PlaceSpec(h, s, c) for h, s, c in zip(heads, states, countries)]


def split_places(text: str) -> list[PlaceSpec]:
    """Split location text into places. The caller has already enforced the length limit."""
    specs: list[PlaceSpec] = []
    for chunk in _split_on_separators(text):
        specs.extend(_group_commas(chunk))
    return specs


@dataclass(frozen=True)
class Area:
    """A county or region from the gazetteer, matched through the ZIPs it covers."""

    name: str
    kind: str  # "county" | "region"
    state: str
    aliases: tuple[str, ...]
    zips: frozenset[str]


@dataclass(frozen=True)
class Gazetteer:
    areas: tuple[Area, ...] = ()
    by_name: dict[str, Area] = field(default_factory=dict, compare=False)
    # Normalised city names of the loaded listings; a piece that is one of these (or a
    # county / region name or alias) names a place, so it is not also read as a street.
    cities: frozenset[str] = field(default_factory=frozenset, compare=False)

    @staticmethod
    def of(areas: list[Area]) -> "Gazetteer":
        by_name: dict[str, Area] = {}
        for area in areas:
            for name in (area.name, *area.aliases):
                by_name.setdefault(normalise(name), area)
        return Gazetteer(tuple(areas), by_name)

    def with_cities(self, names: Iterable[str]) -> "Gazetteer":
        """A copy that also knows the listings' city names."""
        return Gazetteer(self.areas, self.by_name, frozenset(normalise(n) for n in names))


def _all_digits(text: str) -> bool:
    return bool(text) and text.isascii() and text.isdigit()


def _zip_form(head: str) -> tuple[str, bool] | None:
    """(digits, is_prefix) for `20190`, `20190-1234` or a three-digit prefix."""
    if _all_digits(head) and len(head) in (3, 5):
        return head, len(head) == 3
    if len(head) == 10 and head[5] == "-" and _all_digits(head[:5]) and _all_digits(head[6:]):
        return head[:5], False
    return None


@dataclass(frozen=True)
class Place:
    spec: PlaceSpec
    zip_exact: str | None = None
    zip_prefix: str | None = None
    state: str | None = None
    everything: bool = False
    zips: frozenset[str] | None = None
    city: str | None = None
    words: tuple[str, ...] = ()
    street_only: bool = False

    def matches(self, listing: Listing) -> bool:
        if self.spec.state is not None and listing.state.upper() != self.spec.state:
            return False
        if self.everything:
            return True
        if self.zip_exact is not None:
            return listing.zip == self.zip_exact
        if self.zip_prefix is not None:
            return listing.zip.startswith(self.zip_prefix)
        if self.state is not None:
            return listing.state.upper() == self.state
        if self.zips is not None:
            return listing.zip in self.zips
        if not self.street_only and normalise(listing.city) == self.city:
            return True
        return contains_run(street_words(listing.address), self.words)


def contains_run(haystack: tuple[str, ...], needle: tuple[str, ...]) -> bool:
    if not needle:
        return False
    last_start = len(haystack) - len(needle)
    for i in range(last_start + 1):
        if haystack[i : i + len(needle)] == needle:
            return True
    return False


def compile_place(spec: PlaceSpec, gazetteer: Gazetteer) -> Place:
    head = spec.head
    zip_form = _zip_form(head)
    if zip_form is not None:
        digits, is_prefix = zip_form
        return Place(spec, zip_prefix=digits) if is_prefix else Place(spec, zip_exact=digits)
    # In a qualified place the head is a city, county or street, never a state: `Washington, DC`.
    code = state_code(head) if spec.state is None else None
    if code is not None:
        return Place(spec, state=code)
    if head in COUNTRY_ALIASES:
        return Place(spec, everything=True)
    area = gazetteer.by_name.get(head)
    if area is not None:
        return Place(spec, zips=area.zips)
    words = street_words(head)
    street_first = bool(words) and (words[0][0].isdigit() or words[-1] in STREET_TYPES)
    if not street_first and head in gazetteer.cities:
        return Place(spec, city=head)  # a known city: no street reading (`Fairfax` is not `Fairfax Dr`)
    return Place(spec, city=head, words=words, street_only=street_first)


class LocationMatcher:
    """Keeps a listing when any of the places matches it."""

    def __init__(self, specs: list[PlaceSpec] | tuple[PlaceSpec, ...], gazetteer: Gazetteer):
        self._places = [compile_place(spec, gazetteer) for spec in specs]

    def matches(self, listing: Listing) -> bool:
        return any(place.matches(listing) for place in self._places)
