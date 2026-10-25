from __future__ import annotations

import pytest

from app.validation import (
    DEFAULT_PAGE,
    DEFAULT_PAGE_SIZE,
    MAX_PAGE_SIZE,
    SORT_OPTIONS,
    SearchQuery,
    SearchValidationError,
    parse_search_query,
    parse_target_budget,
)


def errors_for(raw: dict[str, str | None]) -> dict[str, list[str]]:
    with pytest.raises(SearchValidationError) as excinfo:
        parse_search_query(raw)
    grouped: dict[str, list[str]] = {}
    for error in excinfo.value.errors:
        grouped.setdefault(error.field, []).append(error.message)
    return grouped


def test_empty_input_uses_defaults():
    assert parse_search_query({}) == SearchQuery(page=DEFAULT_PAGE, page_size=DEFAULT_PAGE_SIZE)


def test_blank_and_whitespace_values_mean_no_filter():
    query = parse_search_query({"minPrice": "", "maxPrice": "   ", "city": " ", "keyword": None, "page": ""})
    assert query == SearchQuery()


def test_parses_every_field():
    query = parse_search_query(
        {
            "minPrice": "100000",
            "maxPrice": "500000.50",
            "minBedrooms": "2",
            "city": "  Springfield ",
            "keyword": " Pets ",
            "targetBudget": "450000",
            "page": "2",
            "pageSize": "5",
        }
    )
    assert query == SearchQuery(
        min_price=100_000,
        max_price=500_000.5,
        min_bedrooms=2,
        city="Springfield",
        keyword="Pets",
        target_budget=450_000,
        page=2,
        page_size=5,
    )


@pytest.mark.parametrize("value", ["abc", "12abc", "nan", "inf", "-inf"])
def test_rejects_non_numeric_and_non_finite_prices(value):
    assert "minPrice" in errors_for({"minPrice": value})
    assert "maxPrice" in errors_for({"maxPrice": value})
    assert "targetBudget" in errors_for({"targetBudget": value})


@pytest.mark.parametrize(
    "value",
    ["4_00_000", "1e5", "1E5", "0x10", "1,000", "5 000", "$5", "١٢٣", "٥", "1_0", "+-5", "5.5.5", "."],
)
def test_rejects_numbers_that_float_would_accept_but_are_not_plain_decimals(value):
    # float() accepts underscores, exponents and non-ASCII digits; the API does not.
    assert errors_for({"minPrice": value}) == {"minPrice": ["minPrice must be a number"]}
    assert "targetBudget" in errors_for({"targetBudget": value})


@pytest.mark.parametrize(
    "value,expected",
    [("450000", 450000.0), ("12.5", 12.5), (".5", 0.5), ("5.", 5.0), ("+5", 5.0), ("-0", 0.0), ("  12.50  ", 12.5)],
)
def test_accepts_plain_decimals(value, expected):
    assert parse_search_query({"minPrice": value}).min_price == expected


def test_overflowing_decimal_is_rejected_as_non_finite():
    assert errors_for({"minPrice": "1" + "0" * 400}) == {"minPrice": ["minPrice must be a finite number"]}


@pytest.mark.parametrize("value", ["٣", "1_0", "0x3", "3.0", "3e0"])
def test_whole_numbers_must_be_plain_ascii_digits(value):
    # int() accepts underscores and non-ASCII digits; the API does not.
    assert errors_for({"minBedrooms": value}) == {"minBedrooms": ["minBedrooms must be a whole number"]}
    assert "page" in errors_for({"page": value})


@pytest.mark.parametrize("value,expected", [("3", 3), (" 3 ", 3), ("+3", 3), ("-0", 0), ("007", 7)])
def test_accepts_plain_whole_numbers(value, expected):
    assert parse_search_query({"minBedrooms": value}).min_bedrooms == expected


def test_rejects_negative_prices():
    assert errors_for({"minPrice": "-1"}) == {"minPrice": ["minPrice must be 0 or greater"]}
    assert errors_for({"maxPrice": "-0.5"}) == {"maxPrice": ["maxPrice must be 0 or greater"]}


def test_zero_price_is_allowed():
    assert parse_search_query({"minPrice": "0", "maxPrice": "0"}).min_price == 0


@pytest.mark.parametrize("value", ["2.5", "two", "-1", "1e2"])
def test_rejects_invalid_min_bedrooms(value):
    assert "minBedrooms" in errors_for({"minBedrooms": value})


def test_zero_bedrooms_is_allowed():
    assert parse_search_query({"minBedrooms": "0"}).min_bedrooms == 0


@pytest.mark.parametrize("value", ["0", "-100"])
def test_target_budget_must_be_positive(value):
    assert errors_for({"targetBudget": value}) == {"targetBudget": ["targetBudget must be greater than 0"]}


@pytest.mark.parametrize("value", ["0", "-1", "1.5", "abc"])
def test_rejects_invalid_page(value):
    assert "page" in errors_for({"page": value})


@pytest.mark.parametrize("value", ["0", "-1", "2.0", "abc", str(MAX_PAGE_SIZE + 1)])
def test_rejects_invalid_page_size(value):
    assert "pageSize" in errors_for({"pageSize": value})


def test_page_size_cap_is_inclusive():
    assert parse_search_query({"pageSize": str(MAX_PAGE_SIZE)}).page_size == MAX_PAGE_SIZE


def test_min_price_greater_than_max_price_is_rejected():
    assert errors_for({"minPrice": "500000", "maxPrice": "400000"}) == {
        "minPrice": ["minPrice (500,000) must not be greater than maxPrice (400,000)"]
    }


def test_equal_min_and_max_price_is_allowed():
    query = parse_search_query({"minPrice": "400000", "maxPrice": "400000"})
    assert (query.min_price, query.max_price) == (400_000, 400_000)


def test_all_problems_are_reported_together():
    grouped = errors_for({"minPrice": "abc", "minBedrooms": "-2", "pageSize": "0", "targetBudget": "0"})
    assert set(grouped) == {"minPrice", "minBedrooms", "pageSize", "targetBudget"}


@pytest.mark.parametrize("value,expected", [(None, None), ("", None), ("  ", None), (" 500000 ", 500_000.0), (".5", 0.5)])
def test_parse_target_budget_alone_accepts_what_search_accepts(value, expected):
    assert parse_target_budget(value) == expected


@pytest.mark.parametrize("value", ["abc", "1e5", "4_00_000", "0", "-1", "nan"])
def test_parse_target_budget_alone_rejects_what_search_rejects(value):
    with pytest.raises(SearchValidationError) as excinfo:
        parse_target_budget(value)
    assert [(e.field, e.message) for e in excinfo.value.errors] == [
        ("targetBudget", errors_for({"targetBudget": value})["targetBudget"][0])
    ]


class TestSort:
    MESSAGE = "sort must be one of: fit, price_asc, price_desc, newest, size_desc, price_per_sqft_asc"

    def test_defaults_to_fit(self):
        assert parse_search_query({}).sort == "fit"
        assert SearchQuery().sort == "fit"

    @pytest.mark.parametrize("value", SORT_OPTIONS)
    def test_accepts_each_option(self, value):
        assert parse_search_query({"sort": value}).sort == value

    @pytest.mark.parametrize("value", ["", "   ", None])
    def test_blank_means_fit(self, value):
        assert parse_search_query({"sort": value}).sort == "fit"

    def test_padding_is_trimmed(self):
        assert parse_search_query({"sort": "  price_asc "}).sort == "price_asc"

    @pytest.mark.parametrize("value", ["PRICE_ASC", "Fit", "bogus", "price", "price asc", "price_asc,newest"])
    def test_wrong_case_and_unknown_values_are_one_error(self, value):
        assert errors_for({"sort": value}) == {"sort": [self.MESSAGE]}

    def test_reported_with_every_other_error(self):
        grouped = errors_for({"sort": "bogus", "minPrice": "x", "page": "0"})
        assert grouped == {"minPrice": ["minPrice must be a number"], "page": ["page must be 1 or greater"], "sort": [self.MESSAGE]}
