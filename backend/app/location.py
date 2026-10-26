"""Interprets the free-text `location` filter.

Two stages, so validation needs no data and matching needs no parsing:

1. `split_places` turns the text into `PlaceSpec`s (pure string work, no gazetteer).
   Validation uses it to enforce the place limit.
2. `LocationMatcher` binds those specs to a `Gazetteer` (counties and regions, data in
   `data/places.json`, plus the listings' city names) and answers "does this listing match
   any place?". The one reading that needs data is decided here: `Virginia, MD` is a city
   only when the listings have a city named Virginia, otherwise two states.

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
# The dotted spellings people actually write for a code, as `normalise` leaves them (`D.C.` ->
# `d.c`). A short explicit list, not a rule: nobody writes `V.A.`.
_DOTTED_CODES = {"d.c": "DC"}


def normalise(text: str) -> str:
    """Trim, collapse inner whitespace, case-fold and drop trailing dots."""
    return " ".join(text.split()).casefold().rstrip(".").rstrip()


def state_code(text: str) -> str | None:
    """The USPS code for a normalised state code, full name or `D.C.`, else None."""
    if len(text) == 2 and text.upper() in STATES:
        return text.upper()
    return _STATE_BY_NAME.get(text) or _DOTTED_CODES.get(text)


def _is_state_name(text: str) -> bool:
    """A normalised full state name (`virginia`), as opposed to a code (`va`, `d.c`)."""
    return text in _STATE_BY_NAME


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


_PIECE_EDGES = ("", ",", ";", "|")  # what can stand either side of Oregon's code ("" is an end)


def _skip_spaces(text: str, index: int) -> int:
    """The index of the first non-space character from `index` on, or len(text)."""
    while index < len(text) and text[index].isspace():
        index += 1
    return index


def _is_word_or(text: str, index: int) -> bool:
    """The letters `or` (any case) at `index`, not followed by a letter or digit."""
    return (
        index + 1 < len(text)
        and text[index] in "oO"
        and text[index + 1] in "rR"
        and (index + 2 == len(text) or not text[index + 2].isalnum())
    )


def _is_state_code_or(text: str, start: int) -> bool:
    """`or` at `start` is Oregon's code, not the word, when it stands alone as a place or qualifier.

    That is: the previous non-space character is a comma, `;`, `|` or the start of the text, and
    the next non-space text is the end, a comma, `;`, `|` or the word `or`. So `Springfield, OR`,
    `Reston, OR, USA`, `OR`, `OR, USA`, `Reston ; OR` and `Portland, OR or Seattle, WA` are
    Oregon, while `or Reston`, `Reston, or Vienna` and `Reston or ` (still typing) separate.
    Each run of spaces is scanned at most twice, so splitting stays linear. Mirrored in
    frontend/src/places.ts (`isStateCodeOr`).
    """
    if _neighbour(text, start - 1, -1) not in _PIECE_EDGES:
        return False
    after = _skip_spaces(text, start + 2)
    return after == len(text) or text[after] in ",;|" or _is_word_or(text, after)


def _split_on_separators(text: str) -> list[str]:
    """Split on `;`, `|` and the whole word `or` (case-insensitive), except Oregon's `OR`."""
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
            # `VA, MD` and `Virginia, Maryland` stay two states. A state's full name followed by a
            # code (`Washington, DC`, `Virginia, MD`) stays one qualified place here, and
            # `compile_places` decides from the listings' cities whether it is a city in that
            # state or two states.
            head_is_state = state_code(heads[-1]) is not None
            if code is not None and states[-1] is None and (
                not head_is_state or (_is_state_name(heads[-1]) and not _is_state_name(piece))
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
    # (normalised city, state code) pairs of the loaded listings: a state's name qualified by a
    # code (`Virginia, MN`) is that city only when a listing is in that city in that state.
    city_states: frozenset[tuple[str, str]] = field(default_factory=frozenset, compare=False)

    @staticmethod
    def of(areas: list[Area]) -> "Gazetteer":
        by_name: dict[str, Area] = {}
        for area in areas:
            for name in (area.name, *area.aliases):
                by_name.setdefault(normalise(name), area)
        return Gazetteer(tuple(areas), by_name)

    def with_places(self, places: Iterable[tuple[str, str]]) -> "Gazetteer":
        """A copy that knows the listings' (city, state) pairs, and so their city names too."""
        pairs = frozenset((normalise(city), state.upper()) for city, state in places)
        return Gazetteer(self.areas, self.by_name, frozenset(city for city, _ in pairs), pairs)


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


def _readings(spec: PlaceSpec, gazetteer: Gazetteer) -> tuple[PlaceSpec, ...]:
    """How to read a state's name qualified by another code. Anything else reads as typed.

    - `Washington, DC` (or `D.C.`) is the District itself: the city of Washington is all of it,
      so it is never the state of Washington, whatever cities the listings have.
    - `Virginia, MN` is the city in that state when a listing is in that city in that state.
    - Otherwise (`Virginia, MD`) it is the two states, so `Virginia, MD, DC` keeps the Virginia
      homes rather than looking for a city that no listing has."""
    if spec.state is None or not _is_state_name(spec.head):
        return (spec,)
    if spec.head == "washington" and spec.state == "DC":
        return (PlaceSpec("dc", None, spec.country),)
    if (spec.head, spec.state) in gazetteer.city_states:
        return (spec,)
    return (PlaceSpec(spec.head, None, spec.country), PlaceSpec(spec.state.casefold(), None, spec.country))


def compile_places(specs: Iterable[PlaceSpec], gazetteer: Gazetteer) -> list[Place]:
    """The places to try: one per spec, or two states for `Virginia, MD` (`_readings`).

    The place limit counts specs, so ten such pairs are at most twenty places."""
    return [compile_place(reading, gazetteer) for spec in specs for reading in _readings(spec, gazetteer)]


def compile_place(spec: PlaceSpec, gazetteer: Gazetteer) -> Place:
    head = spec.head
    zip_form = _zip_form(head)
    if zip_form is not None:
        digits, is_prefix = zip_form
        return Place(spec, zip_prefix=digits) if is_prefix else Place(spec, zip_exact=digits)
    # In a qualified place the head is a city, county or street, never a state: a state's name
    # keeps its qualifier only when the listings have that city in that state (`_readings`).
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
        self._places = compile_places(specs, gazetteer)

    def matches(self, listing: Listing) -> bool:
        return any(place.matches(listing) for place in self._places)
