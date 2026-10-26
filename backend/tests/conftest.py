from __future__ import annotations

import pytest

from app.dedup import group_homes
from app.models import Home, Listing
from app.repository import DEFAULT_DATA_PATH, load_listings


@pytest.fixture(scope="session")
def sample_listings() -> list[Listing]:
    return load_listings(DEFAULT_DATA_PATH)


@pytest.fixture(scope="session")
def sample_homes(sample_listings: list[Listing]) -> list[Home]:
    return group_homes(sample_listings)
