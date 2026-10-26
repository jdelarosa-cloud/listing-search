"""HTTP layer: GET /api/listings, GET /api/listings/{source}/{id} and GET /api/places.

Query parameters are taken as raw strings so that validation.py owns every
parsing rule and can report all problems in one response.
"""

from __future__ import annotations

from typing import Any
from urllib.parse import quote

from fastapi import APIRouter, HTTPException, Query, Request

from .dedup import others_of, price_change
from .scoring import ScoredListing, score_listing
from .places import suggest
from .search import search_listings
from .validation import parse_places_query, parse_search_query, parse_target_budget

PHOTOS_URL_PATH = "/api/photos"  # main.py mounts the photos directory here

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
        "photos": [
            {"url": f"{PHOTOS_URL_PATH}/{quote(photo.file)}", "caption": photo.caption}
            for photo in listing.photos
        ],
        "relevanceScore": item.score.total,
        "scoreBreakdown": {"budget": item.score.budget, "recency": item.score.recency},
        "alsoListed": [
            {
                "key": other.key,
                "source": other.source,
                "id": other.id,
                "price": other.price,
                "listedDate": other.listed_date.isoformat(),
            }
            for other in item.also_listed
        ],
        "priceChange": price_change(listing, item.also_listed),
    }


@router.get("/listings")
def get_listings(
    request: Request,
    min_price: str | None = Query(None, alias="minPrice"),
    max_price: str | None = Query(None, alias="maxPrice"),
    min_bedrooms: str | None = Query(None, alias="minBedrooms"),
    city: str | None = Query(None),
    location: str | None = Query(None),
    keyword: str | None = Query(None),
    target_budget: str | None = Query(None, alias="targetBudget"),
    page: str | None = Query(None),
    page_size: str | None = Query(None, alias="pageSize"),
    sort: str | None = Query(None),
) -> dict[str, Any]:
    query = parse_search_query(
        {
            "minPrice": min_price,
            "maxPrice": max_price,
            "minBedrooms": min_bedrooms,
            "city": city,
            "location": location,
            "keyword": keyword,
            "targetBudget": target_budget,
            "page": page,
            "pageSize": page_size,
            "sort": sort,
        }
    )
    reference_date = request.app.state.reference_date_provider()
    result = search_listings(
        request.app.state.homes, query, reference_date, request.app.state.gazetteer
    )
    return {
        "items": [serialize(item) for item in result.items],
        "total": result.total,
        "page": result.page,
        "pageSize": result.page_size,
        "totalPages": result.total_pages,
        "sort": query.sort,
        "referenceDate": reference_date.isoformat(),
    }


@router.get("/listings/{source}/{listing_id}")
def get_listing(
    request: Request,
    source: str,
    listing_id: str,
    target_budget: str | None = Query(None, alias="targetBudget"),
) -> dict[str, Any]:
    budget = parse_target_budget(target_budget)
    listing = request.app.state.listings_by_identity.get((source, listing_id))
    if listing is None:
        raise HTTPException(status_code=404, detail=f"Listing {source}:{listing_id} not found")
    reference_date = request.app.state.reference_date_provider()
    home = request.app.state.homes_by_key[listing.key]
    scored = ScoredListing(
        listing, score_listing(listing, budget, reference_date), others_of(home, listing)
    )
    return {**serialize(scored), "referenceDate": reference_date.isoformat(), "targetBudget": budget}


@router.get("/places")
def get_places(
    request: Request,
    q: str | None = Query(None),
    limit: str | None = Query(None),
) -> dict[str, Any]:
    text, count = parse_places_query(q, limit)
    return {"items": [c.to_json() for c in suggest(request.app.state.place_candidates, text, count)]}
