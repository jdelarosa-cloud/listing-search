"""API contract tests over the real HTTP layer (FastAPI TestClient)."""

from __future__ import annotations

import json
from datetime import date, timedelta
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.main import create_app
from app.models import Photo
from app.repository import DuplicateListingError

from .factories import REFERENCE_DATE, make_listing

ITEM_FIELDS = {
    "key", "id", "source", "address", "city", "state", "zip", "price", "bedrooms", "bathrooms",
    "sqft", "latitude", "longitude", "listedDate", "status", "description", "photos",
    "relevanceScore", "scoreBreakdown",
}
JPEG_MAGIC = b"\xff\xd8"


@pytest.fixture
def client(sample_listings) -> TestClient:
    app = create_app(listings=sample_listings, reference_date_provider=lambda: REFERENCE_DATE)
    return TestClient(app)


def test_default_request_returns_first_page_of_everything(client):
    response = client.get("/api/listings")

    assert response.status_code == 200
    body = response.json()
    assert set(body) == {"items", "total", "page", "pageSize", "totalPages", "sort", "referenceDate"}
    assert body["sort"] == "fit"
    assert (body["total"], body["page"], body["pageSize"], body["totalPages"]) == (12, 1, 10, 2)
    assert len(body["items"]) == 10
    assert body["referenceDate"] == "2026-10-23"
    assert set(body["items"][0]) == ITEM_FIELDS


def test_item_shape_and_score_breakdown(client):
    item = client.get("/api/listings", params={"targetBudget": 500000, "city": "Springfield", "pageSize": 1}).json()["items"][0]

    assert item["key"] == "MLS_A:A2"
    assert item["listedDate"] == "2026-09-02"
    assert item["scoreBreakdown"]["budget"] == pytest.approx(0.9)
    assert item["scoreBreakdown"]["recency"] == pytest.approx(1 - 51 / 180)
    assert item["relevanceScore"] == pytest.approx(0.7 * 0.9 + 0.3 * (1 - 51 / 180))


def test_missing_budget_reports_null_budget_component(client):
    item = client.get("/api/listings", params={"pageSize": 1}).json()["items"][0]
    assert item["scoreBreakdown"]["budget"] is None
    assert item["relevanceScore"] == item["scoreBreakdown"]["recency"]


def test_filters_are_applied_from_query_string(client):
    body = client.get(
        "/api/listings",
        params={"city": "  reston ", "minBedrooms": "4", "minPrice": "600000", "maxPrice": "610000", "keyword": "PETS"},
    ).json()
    assert [item["key"] for item in body["items"]] == ["MLS_A:A4"]
    assert body["total"] == 1


def test_city_with_no_matches_is_a_successful_empty_result(client):
    response = client.get("/api/listings", params={"city": "Atlantis"})
    assert response.status_code == 200
    assert response.json() == {
        "items": [], "total": 0, "page": 1, "pageSize": 10, "totalPages": 0, "sort": "fit", "referenceDate": "2026-10-23",
    }


def test_pagination_first_last_and_beyond(client):
    first = client.get("/api/listings", params={"pageSize": 5, "page": 1}).json()
    last = client.get("/api/listings", params={"pageSize": 5, "page": 3}).json()
    beyond = client.get("/api/listings", params={"pageSize": 5, "page": 4}).json()

    assert (len(first["items"]), first["totalPages"]) == (5, 3)
    assert (len(last["items"]), last["page"]) == (2, 3)
    assert beyond["items"] == []
    assert (beyond["total"], beyond["page"], beyond["totalPages"]) == (12, 4, 3)

    all_keys = [i["key"] for page in (first, client.get("/api/listings", params={"pageSize": 5, "page": 2}).json(), last) for i in page["items"]]
    assert len(all_keys) == 12 and len(set(all_keys)) == 12


def test_validation_error_response_shape(client):
    response = client.get("/api/listings", params={"minPrice": "500000", "maxPrice": "100000"})

    assert response.status_code == 400
    body = response.json()
    assert body["error"] == "validation_error"
    assert body["details"] == [
        {"field": "minPrice", "message": "minPrice (500,000) must not be greater than maxPrice (100,000)"}
    ]


@pytest.mark.parametrize(
    "params,field",
    [
        ({"pageSize": "0"}, "pageSize"),
        ({"pageSize": "-5"}, "pageSize"),
        ({"pageSize": "101"}, "pageSize"),
        ({"page": "0"}, "page"),
        ({"minPrice": "abc"}, "minPrice"),
        ({"maxPrice": "inf"}, "maxPrice"),
        ({"minBedrooms": "1.5"}, "minBedrooms"),
        ({"targetBudget": "0"}, "targetBudget"),
        ({"sort": "bogus"}, "sort"),
        ({"sort": "PRICE_ASC"}, "sort"),
        ({"sort": "price asc"}, "sort"),
    ],
)
def test_invalid_inputs_return_400_naming_the_field(client, params, field):
    response = client.get("/api/listings", params=params)
    assert response.status_code == 400
    assert [d["field"] for d in response.json()["details"]] == [field]


def test_multiple_invalid_inputs_are_all_reported(client):
    details = client.get("/api/listings", params={"minPrice": "x", "page": "0", "pageSize": "0"}).json()["details"]
    assert {d["field"] for d in details} == {"minPrice", "page", "pageSize"}


def test_unknown_path_uses_the_common_error_shape(client):
    response = client.get("/api/nope")
    assert response.status_code == 404
    assert response.json() == {"error": "not_found", "message": "Not Found", "details": []}


def test_wrong_method_uses_the_common_error_shape(client):
    response = client.post("/api/listings")
    assert response.status_code == 405
    assert response.json() == {"error": "method_not_allowed", "message": "Method Not Allowed", "details": []}
    assert "GET" in response.headers["allow"]


def test_unexpected_server_error_uses_the_common_error_shape_without_leaking(sample_listings):
    def broken_clock() -> date:
        raise RuntimeError("secret internal detail")

    app = create_app(listings=sample_listings, reference_date_provider=broken_clock)
    response = TestClient(app, raise_server_exceptions=False).get("/api/listings")

    assert response.status_code == 500
    assert response.json() == {
        "error": "internal_error",
        "message": "The server hit an unexpected error. Try again later.",
        "details": [],
    }
    assert "secret" not in response.text


def test_records_are_identified_by_source_plus_id():
    listings = [
        make_listing(id="42", source="MLS_A", address="Feed A house"),
        make_listing(id="42", source="MLS_B", address="Feed B house"),
    ]
    client = TestClient(create_app(listings=listings, reference_date_provider=lambda: REFERENCE_DATE))

    items = client.get("/api/listings").json()["items"]

    assert len(items) == 2
    assert {i["key"] for i in items} == {"MLS_A:42", "MLS_B:42"}


def test_injected_listings_with_the_same_source_and_id_are_rejected_at_startup():
    listings = [
        make_listing(id="42", source="MLS_A", address="Feed A house"),
        make_listing(id="42", source="MLS_A", address="The same house again"),
    ]
    with pytest.raises(DuplicateListingError, match="MLS_A:42"):
        create_app(listings=listings, reference_date_provider=lambda: REFERENCE_DATE)


def test_reference_date_provider_is_used_for_recency():
    listing = make_listing(listed_date=date(2026, 1, 1))
    client = TestClient(create_app(listings=[listing], reference_date_provider=lambda: date(2026, 1, 1) + timedelta(days=90)))
    item = client.get("/api/listings").json()["items"][0]
    assert item["scoreBreakdown"]["recency"] == pytest.approx(0.5)


def test_tied_scores_fall_back_to_documented_order():
    ref = REFERENCE_DATE
    listings = [
        make_listing(id="2", source="MLS_B", listed_date=ref),
        make_listing(id="1", source="MLS_B", listed_date=ref),
        make_listing(id="9", source="MLS_A", listed_date=ref),
        make_listing(id="5", source="MLS_A", listed_date=ref - timedelta(days=1)),
    ]
    client = TestClient(create_app(listings=listings, reference_date_provider=lambda: ref))
    keys = [i["key"] for i in client.get("/api/listings").json()["items"]]
    assert keys == ["MLS_A:9", "MLS_B:1", "MLS_B:2", "MLS_A:5"]


# --- photos -------------------------------------------------------------------


def test_search_items_carry_their_photo_urls(client):
    items = client.get("/api/listings", params={"targetBudget": "500000", "pageSize": "3"}).json()["items"]

    assert len(items) == 3
    for item in items:
        stem = f"{item['source']}-{item['id']}"
        assert len(item["photos"]) == 7
        assert item["photos"][0] == {"url": f"/api/photos/{stem}-exterior.jpg", "caption": "Exterior"}
        assert all(photo["url"].startswith(f"/api/photos/{stem}-") for photo in item["photos"])


def test_a2_photos_are_a_house_tour_in_room_order(client):
    item = client.get("/api/listings/MLS_A/A2").json()

    assert [photo["caption"] for photo in item["photos"]] == [
        "Exterior",
        "Living room",
        "Dining room",
        "Kitchen",
        "Primary bedroom",
        "Bathroom",
        "Backyard",
    ]
    assert item["photos"][4]["url"] == "/api/photos/MLS_A-A2-primary-bedroom.jpg"


def test_photo_urls_serve_the_jpeg_files(client):
    item = client.get("/api/listings", params={"targetBudget": "500000", "pageSize": "3"}).json()["items"][0]

    assert len(item["photos"]) == 7
    for photo in item["photos"]:
        response = client.get(photo["url"])
        assert response.status_code == 200
        assert response.headers["content-type"] == "image/jpeg"
        assert response.content.startswith(JPEG_MAGIC)


def test_unknown_photo_is_a_404_in_the_common_error_shape(client):
    response = client.get("/api/photos/MLS_Z-Z9-exterior.jpg")
    assert response.status_code == 404
    assert response.json() == {"error": "not_found", "message": "Not Found", "details": []}


@pytest.mark.parametrize(
    "name",
    [
        # Names Windows refuses to stat at all (OSError, WinError 123); Linux just finds nothing.
        "*", "a%3Fb", "a%3Cb", "a%22b", "a|b",
        # An ordinary name that is not there.
        "nope.jpg",
        # Traversal in every encoding a client could send; the listings JSON sits one level up.
        "..%2Fsample_listings.json", "..%5Csample_listings.json", "%2e%2e%2fsample_listings.json",
    ],
)
def test_unknown_or_illegal_photo_names_are_404_in_the_common_error_shape(sample_listings, name):
    app = create_app(listings=sample_listings, reference_date_provider=lambda: REFERENCE_DATE)
    response = TestClient(app, raise_server_exceptions=False).get(f"/api/photos/{name}")

    assert response.status_code == 404
    assert response.json() == {"error": "not_found", "message": "Not Found", "details": []}


def test_photo_lookup_failing_for_any_other_reason_is_still_a_server_error(sample_listings, monkeypatch):
    """Only the illegal-name errno (EINVAL) becomes a 404; a permissions problem is a bug to log."""
    import errno

    from starlette.staticfiles import StaticFiles

    async def denied(self, path, scope):
        raise OSError(errno.EACCES, "permission denied")

    monkeypatch.setattr(StaticFiles, "get_response", denied)
    app = create_app(listings=sample_listings, reference_date_provider=lambda: REFERENCE_DATE)
    response = TestClient(app, raise_server_exceptions=False).get("/api/photos/MLS_A-A1-exterior.jpg")

    assert response.status_code == 500
    assert response.json()["error"] == "internal_error"


def test_listing_without_photos_serializes_an_empty_list():
    client = TestClient(create_app(listings=[make_listing()], reference_date_provider=lambda: REFERENCE_DATE))
    assert client.get("/api/listings").json()["items"][0]["photos"] == []


def test_photo_file_names_are_url_encoded():
    listing = make_listing(photos=(Photo(file="front door.jpg", caption="Exterior"),))
    client = TestClient(create_app(listings=[listing], reference_date_provider=lambda: REFERENCE_DATE))
    assert client.get("/api/listings").json()["items"][0]["photos"][0]["url"] == "/api/photos/front%20door.jpg"


def _dataset_dir(tmp_path: Path) -> Path:
    record = {
        "id": "1", "source": "MLS_A", "address": "x", "city": "c", "state": "s", "zip": "z",
        "price": 1, "bedrooms": 1, "bathrooms": 1, "sqft": 1, "latitude": 0, "longitude": 0,
        "listedDate": "2026-01-01", "status": "active", "description": "d",
    }
    (tmp_path / "listings.json").write_text(json.dumps([record]))
    return tmp_path


def test_photo_manifest_and_directory_default_to_the_listings_folder(tmp_path: Path):
    directory = _dataset_dir(tmp_path)
    (directory / "photos.json").write_text(json.dumps({"MLS_A:1": [{"file": "one.jpg", "caption": "Exterior"}]}))
    (directory / "photos").mkdir()
    (directory / "photos" / "one.jpg").write_bytes(JPEG_MAGIC + b"local")

    client = TestClient(create_app(data_path=directory / "listings.json"))
    url = client.get("/api/listings").json()["items"][0]["photos"][0]["url"]

    assert url == "/api/photos/one.jpg"
    assert client.get(url).content == JPEG_MAGIC + b"local"


def test_photo_paths_can_be_overridden_by_environment(tmp_path: Path, monkeypatch):
    directory = _dataset_dir(tmp_path)
    (directory / "manifest-elsewhere.json").write_text(json.dumps({"MLS_A:1": [{"file": "two.jpg", "caption": "Exterior"}]}))
    (directory / "images").mkdir()
    (directory / "images" / "two.jpg").write_bytes(JPEG_MAGIC + b"env")
    monkeypatch.setenv("LISTINGS_DATA_PATH", str(directory / "listings.json"))
    monkeypatch.setenv("LISTINGS_PHOTOS_PATH", str(directory / "manifest-elsewhere.json"))
    monkeypatch.setenv("LISTINGS_PHOTOS_DIR", str(directory / "images"))

    client = TestClient(create_app())
    url = client.get("/api/listings").json()["items"][0]["photos"][0]["url"]

    assert url == "/api/photos/two.jpg"
    assert client.get(url).content == JPEG_MAGIC + b"env"


def test_manifest_entry_whose_file_is_missing_keeps_the_url_and_404s_the_photo(tmp_path: Path):
    directory = _dataset_dir(tmp_path)
    (directory / "photos.json").write_text(json.dumps({"MLS_A:1": [{"file": "gone.jpg", "caption": "Exterior"}]}))
    (directory / "photos").mkdir()

    client = TestClient(create_app(data_path=directory / "listings.json"))
    url = client.get("/api/listings").json()["items"][0]["photos"][0]["url"]
    assert url == "/api/photos/gone.jpg"
    assert client.get("/api/listings/MLS_A/1").json()["photos"] == [{"url": url, "caption": "Exterior"}]

    response = client.get(url)
    assert response.status_code == 404
    assert response.json() == {"error": "not_found", "message": "Not Found", "details": []}


def test_missing_default_photos_directory_still_starts_and_404s_photos(tmp_path: Path):
    directory = _dataset_dir(tmp_path)

    client = TestClient(create_app(data_path=directory / "listings.json"))

    assert client.get("/api/listings").json()["items"][0]["photos"] == []
    assert client.get("/api/photos/anything.jpg").json()["error"] == "not_found"


def test_configured_photos_directory_that_does_not_exist_fails_at_startup(tmp_path: Path, monkeypatch):
    directory = _dataset_dir(tmp_path)
    monkeypatch.setenv("LISTINGS_PHOTOS_DIR", str(directory / "no-such-dir"))

    with pytest.raises(RuntimeError):
        create_app(data_path=directory / "listings.json")


# --- GET /api/listings/{source}/{id} -----------------------------------------


def test_detail_returns_one_listing_scored_for_the_budget(client):
    response = client.get("/api/listings/MLS_A/A2", params={"targetBudget": "500000"})

    assert response.status_code == 200
    body = response.json()
    assert set(body) == ITEM_FIELDS | {"referenceDate", "targetBudget"}
    assert (body["key"], body["address"], body["city"]) == ("MLS_A:A2", "456 Oak Ave", "Springfield")
    assert round(body["relevanceScore"], 3) == 0.845
    assert body["scoreBreakdown"]["budget"] == pytest.approx(0.9)
    assert body["scoreBreakdown"]["recency"] == pytest.approx(1 - 51 / 180)
    assert len(body["photos"]) == 7
    assert body["photos"][0]["url"] == "/api/photos/MLS_A-A2-exterior.jpg"
    assert body["referenceDate"] == "2026-10-23"
    assert body["targetBudget"] == 500000.0
    assert isinstance(body["targetBudget"], float)


def test_detail_matches_the_same_listing_in_search_results(client):
    params = {"targetBudget": "500000", "city": "Springfield"}
    from_search = next(i for i in client.get("/api/listings", params=params).json()["items"] if i["key"] == "MLS_B:B8")
    detail = client.get("/api/listings/MLS_B/B8", params={"targetBudget": "500000"}).json()

    assert {k: v for k, v in detail.items() if k not in {"referenceDate", "targetBudget"}} == from_search


@pytest.mark.parametrize("params", [{}, {"targetBudget": "   "}])
def test_detail_without_a_budget_is_scored_on_recency_alone(client, params):
    body = client.get("/api/listings/MLS_A/A2", params=params).json()

    assert body["targetBudget"] is None
    assert body["scoreBreakdown"]["budget"] is None
    assert body["relevanceScore"] == body["scoreBreakdown"]["recency"] == pytest.approx(1 - 51 / 180)


def test_detail_uses_the_reference_date_provider():
    listing = make_listing(listed_date=date(2026, 1, 1))
    client = TestClient(create_app(listings=[listing], reference_date_provider=lambda: date(2026, 1, 1) + timedelta(days=90)))

    body = client.get("/api/listings/MLS_A/A1").json()

    assert body["referenceDate"] == "2026-04-01"
    assert body["scoreBreakdown"]["recency"] == pytest.approx(0.5)


def test_detail_identifies_the_listing_by_source_and_id():
    listings = [
        make_listing(id="42", source="MLS_A", address="Feed A house"),
        make_listing(id="42", source="MLS_B", address="Feed B house"),
    ]
    client = TestClient(create_app(listings=listings, reference_date_provider=lambda: REFERENCE_DATE))

    assert client.get("/api/listings/MLS_B/42").json()["address"] == "Feed B house"


@pytest.mark.parametrize("path", ["/api/listings/MLS_A/nope", "/api/listings/MLS_C/A2", "/api/listings/mls_a/A2"])
def test_detail_for_an_unknown_listing_is_a_404_in_the_common_error_shape(client, path):
    response = client.get(path)

    assert response.status_code == 404
    source, listing_id = path.rsplit("/", 2)[-2:]
    assert response.json() == {
        "error": "not_found",
        "message": f"Listing {source}:{listing_id} not found",
        "details": [],
    }


@pytest.mark.parametrize(
    "value,message",
    [
        ("abc", "targetBudget must be a number"),
        ("1e5", "targetBudget must be a number"),
        ("0", "targetBudget must be greater than 0"),
        ("-5", "targetBudget must be greater than 0"),
    ],
)
def test_detail_rejects_a_bad_budget_with_the_validation_envelope(client, value, message):
    response = client.get("/api/listings/MLS_A/A2", params={"targetBudget": value})

    assert response.status_code == 400
    assert response.json() == {
        "error": "validation_error",
        "message": "One or more query parameters are invalid.",
        "details": [{"field": "targetBudget", "message": message}],
    }


def test_detail_reports_the_same_budget_error_as_search(client):
    from_search = client.get("/api/listings", params={"targetBudget": "4_00_000"}).json()
    from_detail = client.get("/api/listings/MLS_A/A2", params={"targetBudget": "4_00_000"}).json()
    assert from_detail == from_search


def test_detail_validates_the_budget_before_looking_up_the_listing(client):
    assert client.get("/api/listings/MLS_A/nope", params={"targetBudget": "abc"}).status_code == 400


def test_detail_only_answers_get(client):
    response = client.post("/api/listings/MLS_A/A2")
    assert response.status_code == 405
    assert response.json()["error"] == "method_not_allowed"


SORT_MESSAGE = "sort must be one of: fit, price_asc, price_desc, newest, size_desc, price_per_sqft_asc"


def all_keys(client, **params):
    body = client.get("/api/listings", params={"pageSize": 100, **params}).json()
    return [item["key"] for item in body["items"]]


def sample_scenarios():
    fixture = json.loads((Path(__file__).resolve().parents[2] / "frontend" / "src" / "sortOrders.fixture.json").read_text(encoding="utf-8"))
    return fixture["scenarios"][:2]


@pytest.mark.parametrize("sort", ["fit", "price_asc", "price_desc", "newest", "size_desc", "price_per_sqft_asc"])
def test_every_sort_lists_all_twelve_homes_in_the_fixture_order(client, sort):
    without_budget, with_budget = sample_scenarios()
    assert all_keys(client, sort=sort) == without_budget["expected"][sort]
    assert all_keys(client, sort=sort, targetBudget="500000") == with_budget["expected"][sort]


def test_sorts_against_the_sample_data(client):
    body = client.get("/api/listings", params={"sort": "price_asc", "pageSize": 100}).json()
    prices = [item["price"] for item in body["items"]]
    assert prices == sorted(prices) and len(prices) == 12
    assert body["items"][0]["address"] == "789 Pine Rd" and body["items"][0]["price"] == 399000
    body = client.get("/api/listings", params={"sort": "price_per_sqft_asc", "pageSize": 100}).json()
    assert [item["address"] for item in body["items"][:3]] == ["300 Cedar Blvd", "42 Willow Way", "22 Birch Ln"]
    assert body["items"][0]["price"] / body["items"][0]["sqft"] == pytest.approx(259.375)
    body = client.get("/api/listings", params={"sort": "newest", "pageSize": 100}).json()
    dates = [item["listedDate"] for item in body["items"]]
    assert dates == sorted(dates, reverse=True)
    body = client.get("/api/listings", params={"sort": "size_desc", "pageSize": 100}).json()
    sizes = [item["sqft"] for item in body["items"]]
    assert sizes == sorted(sizes, reverse=True)


def test_omitted_blank_and_fit_give_todays_order(client):
    default = all_keys(client)
    assert all_keys(client, sort="fit") == default
    assert all_keys(client, sort="") == default
    assert all_keys(client, sort="  fit ") == default


def test_sort_is_echoed(client):
    assert client.get("/api/listings").json()["sort"] == "fit"
    assert client.get("/api/listings", params={"sort": "newest"}).json()["sort"] == "newest"
    assert client.get("/api/listings", params={"sort": " price_desc "}).json()["sort"] == "price_desc"


def test_the_fit_score_is_still_reported_under_every_sort(client):
    items = client.get("/api/listings", params={"sort": "price_desc", "targetBudget": "500000", "pageSize": 100}).json()["items"]
    assert all(item["scoreBreakdown"]["budget"] is not None and 0 <= item["relevanceScore"] <= 1 for item in items)


def test_page_two_with_a_sort_continues_page_one(client):
    first = all_keys(client, sort="price_desc", pageSize=5, page=1)
    second = all_keys(client, sort="price_desc", pageSize=5, page=2)
    assert first + second == all_keys(client, sort="price_desc")[:10]


def test_bad_sort_is_a_400_naming_sort_alongside_other_errors(client):
    response = client.get("/api/listings", params={"sort": "bogus", "page": "0"})
    assert response.status_code == 400
    details = response.json()["details"]
    assert {d["field"]: d["message"] for d in details} == {"page": "page must be 1 or greater", "sort": SORT_MESSAGE}
    assert len(details) == 2


def test_detail_endpoint_is_unchanged_by_sort(client):
    body = client.get("/api/listings/MLS_A/A2").json()
    assert "sort" not in body
