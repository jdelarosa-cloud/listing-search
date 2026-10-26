"""Test data builders."""

from __future__ import annotations

from datetime import date
from typing import Any

from app.models import Listing

REFERENCE_DATE = date(2026, 10, 23)


def make_listing(**overrides: Any) -> Listing:
    fields: dict[str, Any] = dict(
        id="A1",
        source="MLS_A",
        city="Springfield",
        state="VA",
        zip="22150",
        price=500_000.0,
        bedrooms=3,
        bathrooms=2.0,
        sqft=1500,
        latitude=0.0,
        longitude=0.0,
        listed_date=REFERENCE_DATE,
        status="active",
        description="A nice home",
    )
    fields.update(overrides)
    # Distinct per (source, id) so unrelated test listings never de-duplicate into one home;
    # tests that want a merge set address and coordinates explicitly.
    fields.setdefault("address", f"{fields['id']} {fields['source']} Test St")
    return Listing(**fields)
