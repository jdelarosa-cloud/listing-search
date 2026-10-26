"""The search pipeline: filter -> score -> order -> paginate.

The whole matching set is scored and ordered (by fit or the requested sort) before slicing, so
page N is always the N-th slice of one globally ordered list.
"""

from __future__ import annotations

from datetime import date

from .filtering import apply_filters
from .location import Gazetteer
from .models import Listing
from .pagination import Page, paginate
from .scoring import ScoredListing, order, score_listing
from .validation import SearchQuery


def search_listings(
    listings: list[Listing],
    query: SearchQuery,
    reference_date: date,
    gazetteer: Gazetteer | None = None,
) -> Page[ScoredListing]:
    matched = apply_filters(listings, query, gazetteer)
    scored = [
        ScoredListing(listing, score_listing(listing, query.target_budget, reference_date))
        for listing in matched
    ]
    return paginate(order(scored, query.sort), query.page, query.page_size)
