"""FastAPI application factory.

`create_app()` lets tests inject their own listings and a fixed reference
date. The module-level `app` is what uvicorn runs: `uvicorn app.main:app`.
"""

from __future__ import annotations

import os
from collections.abc import Callable
from datetime import date, datetime, timezone
from pathlib import Path

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

from .models import Listing
from .repository import DEFAULT_DATA_PATH, load_listings
from .routes import router
from .validation import SearchValidationError


def today_utc() -> date:
    return datetime.now(timezone.utc).date()


# Every error the API emits, whatever its status, has this one shape:
#   {"error": <machine-readable code>, "message": <human-readable>, "details": [...]}
# `details` is a list of {"field", "message"} and is empty unless the problem
# is tied to specific inputs. Without these handlers FastAPI/Starlette would
# answer 404/405/422 with {"detail": ...} and a crash with plain text, so a
# client would need three different parsers.
def error_response(
    status_code: int,
    error: str,
    message: str,
    details: list[dict[str, str]] | None = None,
    headers: dict[str, str] | None = None,
) -> JSONResponse:
    return JSONResponse(
        status_code=status_code,
        content={"error": error, "message": message, "details": details or []},
        headers=headers,
    )


_HTTP_ERROR_CODES = {404: "not_found", 405: "method_not_allowed"}


async def validation_error_handler(request: Request, exc: Exception) -> JSONResponse:
    assert isinstance(exc, SearchValidationError)
    return error_response(
        400,
        "validation_error",
        "One or more query parameters are invalid.",
        [{"field": e.field, "message": e.message} for e in exc.errors],
    )


async def request_validation_error_handler(request: Request, exc: Exception) -> JSONResponse:
    """FastAPI's own parameter validation (not used by /api/listings, which
    takes raw strings, but any future typed route gets the same 400 shape)."""
    assert isinstance(exc, RequestValidationError)
    details = [{"field": str(e["loc"][-1]), "message": str(e["msg"])} for e in exc.errors()]
    return error_response(400, "validation_error", "One or more request values are invalid.", details)


async def http_exception_handler(request: Request, exc: Exception) -> JSONResponse:
    """Unknown path (404), wrong method (405), and anything else raised as HTTPException."""
    assert isinstance(exc, StarletteHTTPException)
    code = _HTTP_ERROR_CODES.get(exc.status_code, f"http_{exc.status_code}")
    message = str(exc.detail) if exc.detail else f"HTTP {exc.status_code}"
    return error_response(exc.status_code, code, message, headers=exc.headers)


async def unexpected_error_handler(request: Request, exc: Exception) -> JSONResponse:
    """A bug. Never echo the exception text: it is logged by the server, and the
    client only needs to know it was not their fault."""
    return error_response(500, "internal_error", "The server hit an unexpected error. Try again later.")


def create_app(
    listings: list[Listing] | None = None,
    reference_date_provider: Callable[[], date] | None = None,
    data_path: Path | None = None,
) -> FastAPI:
    app = FastAPI(title="Listing Search Service", version="1.0.0")

    if listings is None:
        path = data_path or Path(os.environ.get("LISTINGS_DATA_PATH", DEFAULT_DATA_PATH))
        listings = load_listings(path)
    app.state.listings = listings
    app.state.reference_date_provider = reference_date_provider or today_utc

    # Only needed when the frontend is served from a different origin than the
    # API (the Vite dev server proxies /api, so this is a convenience fallback).
    app.add_middleware(
        CORSMiddleware,
        allow_origins=["http://localhost:5173", "http://127.0.0.1:5173"],
        allow_methods=["GET"],
        allow_headers=["*"],
    )
    app.add_exception_handler(SearchValidationError, validation_error_handler)
    app.add_exception_handler(RequestValidationError, request_validation_error_handler)
    app.add_exception_handler(StarletteHTTPException, http_exception_handler)
    app.add_exception_handler(Exception, unexpected_error_handler)
    app.include_router(router)
    return app


app = create_app()
