from __future__ import annotations

import pytest

from app.models import Listing
from app.repository import DEFAULT_DATA_PATH, load_listings


@pytest.fixture(scope="session")
def sample_listings() -> list[Listing]:
    return load_listings(DEFAULT_DATA_PATH)
