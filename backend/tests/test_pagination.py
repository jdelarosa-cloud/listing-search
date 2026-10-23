from __future__ import annotations

import pytest

from app.pagination import paginate

ITEMS = list(range(1, 13))  # 12 items


def test_first_page():
    page = paginate(ITEMS, page=1, page_size=5)
    assert page.items == [1, 2, 3, 4, 5]
    assert (page.total, page.page, page.page_size, page.total_pages) == (12, 1, 5, 3)


def test_last_page_is_partial():
    page = paginate(ITEMS, page=3, page_size=5)
    assert page.items == [11, 12]
    assert page.total_pages == 3


def test_exact_fit_has_no_extra_page():
    assert paginate(ITEMS, page=1, page_size=12).total_pages == 1
    assert paginate(ITEMS, page=1, page_size=6).total_pages == 2


def test_page_beyond_last_returns_empty_items_with_metadata():
    page = paginate(ITEMS, page=4, page_size=5)
    assert page.items == []
    assert (page.total, page.page, page.total_pages) == (12, 4, 3)


def test_empty_input():
    page = paginate([], page=1, page_size=10)
    assert page.items == []
    assert (page.total, page.total_pages) == (0, 0)


def test_page_size_of_one():
    assert paginate(ITEMS, page=12, page_size=1).items == [12]
    assert paginate(ITEMS, page=1, page_size=1).total_pages == 12


@pytest.mark.parametrize("page,page_size", [(0, 10), (1, 0), (-1, 5)])
def test_non_positive_values_are_programming_errors(page, page_size):
    with pytest.raises(ValueError):
        paginate(ITEMS, page=page, page_size=page_size)
