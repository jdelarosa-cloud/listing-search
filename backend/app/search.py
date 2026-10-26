"""The search pipeline: filter -> score -> order -> paginate, run over homes (dedup.py).

Each home is scored and ordered by its current record, so totals and pages count homes. The whole matching set is scored and ordered (by fit or the requested sort) before slicing, so
page N is always the N-th slice of one globally ordered list.
"""

from __future__ import annotations

from collections.abc import Sequence
from datetime import date

from .filtering import apply_filters
from .location import Gazetteer
from .models import Home
from .pagination import Page, paginate
from .scoring import ScoredListing, order, score_listing
from .validation import SearchQuery


def search_listings(
    homes: Sequence[Home],
    query: SearchQuery,
    reference_date: date,
    gazetteer: Gazetteer | None = None,
) -> Page[ScoredListing]:
    matched = apply_filters(list(homes), query, gazetteer)
    scored = [
        ScoredListing(
            home.listing,
            score_listing(home.listing, query.target_budget, reference_date),
            home.also_listed,
        )
        for home in matched
    ]
    return paginate(order(scored, query.sort), query.page, query.page_size)
