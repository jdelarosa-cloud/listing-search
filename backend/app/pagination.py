"""Slice an already-ranked list into one page.

- total_pages = ceil(total / page_size); it is 0 when nothing matched.
- A page past the last one is not an error: it returns an empty items list
  with the same total / total_pages, so a client can tell it walked off the end.
"""

from __future__ import annotations

import math
from collections.abc import Sequence
from dataclasses import dataclass
from typing import Generic, TypeVar

T = TypeVar("T")


@dataclass(frozen=True)
class Page(Generic[T]):
    items: list[T]
    total: int
    page: int
    page_size: int
    total_pages: int


def paginate(items: Sequence[T], page: int, page_size: int) -> Page[T]:
    if page < 1 or page_size < 1:
        raise ValueError("page and page_size must be positive integers")
    total = len(items)
    total_pages = math.ceil(total / page_size)
    start = (page - 1) * page_size
    return Page(
        items=list(items[start : start + page_size]),
        total=total,
        page=page,
        page_size=page_size,
        total_pages=total_pages,
    )
