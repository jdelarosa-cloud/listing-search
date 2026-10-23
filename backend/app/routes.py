"""HTTP layer: GET /api/listings.

Query parameters are taken as raw strings so that validation.py owns every
parsing rule and can report all problems in one response.
"""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Query, Request

from .scoring import ScoredListing
from .search import search_listings
from .validation import parse_search_query

router = APIRouter(prefix="/api")


def serialize(item: ScoredListing) -> dict[str, Any]:
    listing = item.listing
    return {
        "key": listing.key,
        "id": listing.id,
        "source": listing.source,
        "address": listing.address,
        "city": listing.city,
        "state": listing.state,
        "zip": listing.zip,
        "price": listing.price,
        "bedrooms": listing.bedrooms,
        "bathrooms": listing.bathrooms,
        "sqft": listing.sqft,
        "latitude": listing.latitude,
        "longitude": listing.longitude,
        "listedDate": listing.listed_date.isoformat(),
        "status": listing.status,
        "description": listing.description,
        "relevanceScore": item.score.total,
        "scoreBreakdown": {"budget": item.score.budget, "recency": item.score.recency},
    }


@router.get("/listings")
def get_listings(
    request: Request,
    min_price: str | None = Query(None, alias="minPrice"),
    max_price: str | None = Query(None, alias="maxPrice"),
    min_bedrooms: str | None = Query(None, alias="minBedrooms"),
    city: str | None = Query(None),
    keyword: str | None = Query(None),
    target_budget: str | None = Query(None, alias="targetBudget"),
    page: str | None = Query(None),
    page_size: str | None = Query(None, alias="pageSize"),
) -> dict[str, Any]:
    query = parse_search_query(
        {
            "minPrice": min_price,
            "maxPrice": max_price,
            "minBedrooms": min_bedrooms,
            "city": city,
            "keyword": keyword,
            "targetBudget": target_budget,
            "page": page,
            "pageSize": page_size,
        }
    )
    reference_date = request.app.state.reference_date_provider()
    result = search_listings(request.app.state.listings, query, reference_date)
    return {
        "items": [serialize(item) for item in result.items],
        "total": result.total,
        "page": result.page,
        "pageSize": result.page_size,
        "totalPages": result.total_pages,
        "referenceDate": reference_date.isoformat(),
    }
