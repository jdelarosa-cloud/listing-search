"""Turns raw query-string values into a typed SearchQuery.

`parse_search_query` collects every problem and reports them together in one
SearchValidationError, so the client can show every message at once instead of
fixing them one by one. The module also exports `parse_target_budget` for the
single-listing route: it validates just that one value, with the same rule and
messages as a search, and returns a float (or None when it is blank).

Rules (documented in docs/API.md):
- Blank optional inputs mean "no filter".
- Numbers are plain ASCII decimals: an optional sign, digits, an optional
  decimal point. No exponent ("1e5"), digit separators ("4_00_000"),
  non-ASCII digits or hex. Python's float()/int() accept all of those, so the
  text is checked against a regex first. Prices must be >= 0. minBedrooms
  must be a whole number >= 0. targetBudget, when supplied, must be > 0.
- page defaults to 1 and pageSize to 10; both must be whole numbers >= 1 and
  pageSize is capped at 100.
- minPrice must not be greater than maxPrice.
- location is free text of at most 200 characters naming at most 10 places (location.py).
- sort defaults to "fit"; otherwise it must be exactly one of SORT_OPTIONS.
"""

from __future__ import annotations

import math
import re
from collections.abc import Mapping
from dataclasses import dataclass

from .location import MAX_LOCATION_LENGTH, MAX_PLACES, PlaceSpec, split_places

DEFAULT_PAGE = 1
DEFAULT_PAGE_SIZE = 10
MAX_PAGE_SIZE = 100
SORT_OPTIONS = ("fit", "price_asc", "price_desc", "newest", "size_desc", "price_per_sqft_asc")
DEFAULT_SORT = "fit"

# [0-9] rather than \d: \d also matches non-ASCII digits (e.g. Arabic-Indic),
# which int()/float() would happily convert. Fullmatch, so no trailing junk.
_WHOLE_NUMBER = re.compile(r"[+-]?[0-9]+")
_DECIMAL_NUMBER = re.compile(r"[+-]?(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)")


@dataclass(frozen=True)
class SearchQuery:
    min_price: float | None = None
    max_price: float | None = None
    min_bedrooms: int | None = None
    city: str | None = None
    location: tuple[PlaceSpec, ...] | None = None
    keyword: str | None = None
    target_budget: float | None = None
    page: int = DEFAULT_PAGE
    page_size: int = DEFAULT_PAGE_SIZE
    sort: str = DEFAULT_SORT


@dataclass(frozen=True)
class FieldError:
    field: str
    message: str


class SearchValidationError(Exception):
    def __init__(self, errors: list[FieldError]):
        super().__init__("; ".join(f"{e.field}: {e.message}" for e in errors))
        self.errors = errors


def _is_blank(value: str | None) -> bool:
    return value is None or value.strip() == ""


def _format_number(value: float) -> str:
    return f"{int(value):,}" if value == int(value) else f"{value:,.2f}"


class _Errors:
    def __init__(self) -> None:
        self.items: list[FieldError] = []

    def add(self, field: str, message: str) -> None:
        self.items.append(FieldError(field, message))


def _parse_number(field: str, value: str | None, errors: _Errors) -> float | None:
    if _is_blank(value):
        return None
    assert value is not None
    text = value.strip()
    if not _DECIMAL_NUMBER.fullmatch(text):
        errors.add(field, f"{field} must be a number")
        return None
    number = float(text)
    if not math.isfinite(number):
        # Only reachable by overflow (hundreds of digits); "inf"/"nan" fail the regex.
        errors.add(field, f"{field} must be a finite number")
        return None
    return number


def _parse_whole_number(field: str, value: str | None, errors: _Errors) -> int | None:
    if _is_blank(value):
        return None
    assert value is not None
    text = value.strip()
    if not _WHOLE_NUMBER.fullmatch(text):
        errors.add(field, f"{field} must be a whole number")
        return None
    return int(text)


def _parse_text(value: str | None) -> str | None:
    if _is_blank(value):
        return None
    assert value is not None
    return value.strip()


def _parse_location(value: str | None, errors: _Errors) -> tuple[PlaceSpec, ...] | None:
    text = _parse_text(value)
    if text is None:
        return None
    # The length check comes first so nothing longer than the limit is ever scanned.
    if len(text) > MAX_LOCATION_LENGTH:
        errors.add("location", f"location must be at most {MAX_LOCATION_LENGTH} characters")
        return None
    places = split_places(text)
    if len(places) > MAX_PLACES:
        errors.add("location", f"location can name at most {MAX_PLACES} places")
        return None
    return tuple(places) or None


def _check_target_budget(target_budget: float | None, errors: _Errors) -> None:
    if target_budget is not None and target_budget <= 0:
        errors.add("targetBudget", "targetBudget must be greater than 0")


def parse_target_budget(value: str | None) -> float | None:
    """Parse targetBudget on its own (the single-listing endpoint), with exactly
    the rules and messages it has in a search.

    Raises SearchValidationError naming targetBudget.
    """
    errors = _Errors()
    target_budget = _parse_number("targetBudget", value, errors)
    _check_target_budget(target_budget, errors)
    if errors.items:
        raise SearchValidationError(errors.items)
    return target_budget


def parse_search_query(raw: Mapping[str, str | None]) -> SearchQuery:
    """Parse and validate raw query-string values.

    Raises SearchValidationError listing every invalid field.
    """
    errors = _Errors()

    min_price = _parse_number("minPrice", raw.get("minPrice"), errors)
    max_price = _parse_number("maxPrice", raw.get("maxPrice"), errors)
    min_bedrooms = _parse_whole_number("minBedrooms", raw.get("minBedrooms"), errors)
    target_budget = _parse_number("targetBudget", raw.get("targetBudget"), errors)
    page = _parse_whole_number("page", raw.get("page"), errors)
    page_size = _parse_whole_number("pageSize", raw.get("pageSize"), errors)
    city = _parse_text(raw.get("city"))
    location = _parse_location(raw.get("location"), errors)
    keyword = _parse_text(raw.get("keyword"))
    sort = _parse_text(raw.get("sort"))
    if sort is None:
        sort = DEFAULT_SORT
    elif sort not in SORT_OPTIONS:
        errors.add("sort", f"sort must be one of: {', '.join(SORT_OPTIONS)}")

    if min_price is not None and min_price < 0:
        errors.add("minPrice", "minPrice must be 0 or greater")
    if max_price is not None and max_price < 0:
        errors.add("maxPrice", "maxPrice must be 0 or greater")
    if min_bedrooms is not None and min_bedrooms < 0:
        errors.add("minBedrooms", "minBedrooms must be 0 or greater")
    _check_target_budget(target_budget, errors)

    if page is None:
        page = DEFAULT_PAGE
    elif page < 1:
        errors.add("page", "page must be 1 or greater")

    if page_size is None:
        page_size = DEFAULT_PAGE_SIZE
    elif page_size < 1:
        errors.add("pageSize", "pageSize must be 1 or greater")
    elif page_size > MAX_PAGE_SIZE:
        errors.add("pageSize", f"pageSize must be at most {MAX_PAGE_SIZE}")

    if min_price is not None and max_price is not None and min_price > max_price:
        errors.add(
            "minPrice",
            f"minPrice ({_format_number(min_price)}) must not be greater than "
            f"maxPrice ({_format_number(max_price)})",
        )

    if errors.items:
        raise SearchValidationError(errors.items)

    return SearchQuery(
        min_price=min_price,
        max_price=max_price,
        min_bedrooms=min_bedrooms,
        city=city,
        location=location,
        keyword=keyword,
        target_budget=target_budget,
        page=page,
        page_size=page_size,
        sort=sort,
    )


DEFAULT_PLACES_LIMIT = 8
MAX_PLACES_LIMIT = 20
MAX_PLACES_QUERY_LENGTH = 100


def parse_places_query(q: str | None, limit: str | None) -> tuple[str, int]:
    """Validate the /api/places inputs; returns the trimmed text and the limit.

    Raises SearchValidationError naming q and/or limit.
    """
    errors = _Errors()
    text = (q or "").strip()
    if len(text) > MAX_PLACES_QUERY_LENGTH:
        errors.add("q", f"q must be at most {MAX_PLACES_QUERY_LENGTH} characters")
    count = _parse_whole_number("limit", limit, errors)
    if count is None:
        count = DEFAULT_PLACES_LIMIT
    elif count < 1:
        errors.add("limit", "limit must be 1 or greater")
    elif count > MAX_PLACES_LIMIT:
        errors.add("limit", f"limit must be at most {MAX_PLACES_LIMIT}")
    if errors.items:
        raise SearchValidationError(errors.items)
    return text, count
