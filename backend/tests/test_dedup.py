"""Cross-feed grouping: the match rule, newest-wins ordering and the price change."""

from __future__ import annotations

import random
from datetime import date

import pytest

from app.dedup import MATCH_RADIUS_METERS, distance_meters, group_homes, normalize_address, price_change

from .factories import make_listing

LAT, LON = 38.9, -77.2
# One degree of latitude is ~111.2 km, so this many degrees is roughly one metre.
METERS = 1 / 111_195


def at(meters: float) -> dict:
    return {"latitude": LAT + meters * METERS, "longitude": LON}


def home(**fields):
    fields.setdefault("latitude", LAT)
    fields.setdefault("longitude", LON)
    return make_listing(address="9 Same St", **fields)


@pytest.mark.parametrize(
    "a, b",
    [
        ("123 Main St, Apt 4B", "123 Main Street, Unit 4B"),
        ("456 Oak Ave", "456 Oak Avenue"),
        ("789 Pine Rd", "789 Pine Rd"),
        ("55 Elm Ct", "55 Elm Court"),
        ("1 Main St #4B", "1 Main St Apt 4B"),
        ("1 Main St #4B", "1 MAIN STREET, UNIT 4b"),
        ("12 N. Oak Dr", "12 North Oak Drive"),
    ],
)
def test_equivalent_addresses_normalize_equal(a, b):
    assert normalize_address(a) == normalize_address(b)


def test_the_four_sample_pairs_have_equal_keys(sample_listings):
    by_key = {l.key: l for l in sample_listings}
    for a, b in (("A1", "B7"), ("A2", "B8"), ("A3", "B9"), ("A5", "B11")):
        assert normalize_address(by_key[f"MLS_A:{a}"].address) == normalize_address(by_key[f"MLS_B:{b}"].address)


def test_unit_and_no_unit_differ():
    assert normalize_address("123 Main St") != normalize_address("123 Main St Apt 4B")


def test_different_house_numbers_differ():
    assert normalize_address("123 Main St") != normalize_address("125 Main St")


def test_normalized_unit_key():
    assert normalize_address("123 Main St, Apt 4B") == "123 main st # 4b"


def test_sample_data_has_eight_homes_with_the_expected_merges(sample_homes):
    assert len(sample_homes) == 8
    merged = [sorted(r.key for r in h.records) for h in sample_homes if h.also_listed]
    assert sorted(merged) == [
        ["MLS_A:A1", "MLS_B:B7"],
        ["MLS_A:A2", "MLS_B:B8"],
        ["MLS_A:A3", "MLS_B:B9"],
        ["MLS_A:A5", "MLS_B:B11"],
    ]


def test_the_newer_record_is_current_even_when_it_is_more_expensive(sample_homes):
    current = {h.listing.key: [r.key for r in h.also_listed] for h in sample_homes if h.also_listed}
    assert current == {
        "MLS_A:A1": ["MLS_B:B7"],
        "MLS_A:A2": ["MLS_B:B8"],
        "MLS_A:A3": ["MLS_B:B9"],
        "MLS_A:A5": ["MLS_B:B11"],  # A5 $470,000 is newer than B11 $465,000
    }


def test_reston_decoy_stays_separate(sample_homes):
    keys = {h.listing.key: h for h in sample_homes}
    assert keys["MLS_A:A4"].also_listed == () and keys["MLS_B:B10"].also_listed == ()


def test_sample_pair_distance_is_zero_and_decoy_is_far(sample_listings):
    by_key = {l.key: l for l in sample_listings}
    assert distance_meters(by_key["MLS_A:A1"], by_key["MLS_B:B7"]) == 0
    assert distance_meters(by_key["MLS_A:A4"], by_key["MLS_B:B10"]) > 500


def test_same_address_beyond_the_radius_stays_separate():
    a = home(id="1", source="MLS_A")
    b = home(id="2", source="MLS_B", **at(MATCH_RADIUS_METERS + 20))
    assert len(group_homes([a, b])) == 2


def test_same_address_just_inside_the_radius_merges():
    a = home(id="1", source="MLS_A")
    b = home(id="2", source="MLS_B", **at(MATCH_RADIUS_METERS - 20))
    assert len(group_homes([a, b])) == 1


def test_same_address_in_one_feed_never_merges():
    a = home(id="1", source="MLS_A")
    b = home(id="2", source="MLS_A")
    assert len(group_homes([a, b])) == 2


def test_different_zip_and_city_do_not_prevent_a_match():
    a = home(id="1", source="MLS_A", zip="22150", city="Springfield")
    b = home(id="2", source="MLS_B", zip="22151", city="Annandale")
    assert len(group_homes([a, b])) == 1


def test_three_feeds_make_one_home_newest_first():
    old = home(id="1", source="MLS_A", listed_date=date(2026, 8, 1))
    mid = home(id="1", source="MLS_B", listed_date=date(2026, 8, 10))
    new = home(id="1", source="MLS_C", listed_date=date(2026, 8, 20))
    (merged,) = group_homes([old, new, mid])
    assert merged.listing.key == "MLS_C:1"
    assert [r.key for r in merged.also_listed] == ["MLS_B:1", "MLS_A:1"]


def test_same_day_tie_prefers_lower_price_then_source_then_id():
    d = date(2026, 9, 1)
    a = home(id="1", source="MLS_A", listed_date=d, price=500_000)
    b = home(id="1", source="MLS_B", listed_date=d, price=490_000)
    assert group_homes([a, b])[0].listing.key == "MLS_B:1"
    b_same_price = home(id="1", source="MLS_B", listed_date=d, price=500_000)
    assert group_homes([a, b_same_price])[0].listing.key == "MLS_A:1"


def test_no_chaining_through_an_intermediate_record():
    x = home(id="x", source="MLS_A", **at(0))
    y = home(id="y", source="MLS_B", **at(80))
    z = home(id="z", source="MLS_C", **at(160))
    assert distance_meters(x, y) < MATCH_RADIUS_METERS and distance_meters(y, z) < MATCH_RADIUS_METERS
    assert distance_meters(x, z) > MATCH_RADIUS_METERS
    assert sorted(len(h.records) for h in group_homes([x, y, z])) == [1, 2]


def test_grouping_is_independent_of_input_order(sample_listings):
    expected = group_homes(sample_listings)
    rng = random.Random(7)
    for _ in range(10):
        shuffled = list(sample_listings)
        rng.shuffle(shuffled)
        assert group_homes(shuffled) == expected


def test_sample_price_changes(sample_homes):
    changes = {
        r.key: price_change(r, [o for o in h.records if o is not r]) for h in sample_homes for r in h.records
    }
    assert changes["MLS_A:A1"] == -2000
    assert changes["MLS_A:A2"] == -2500
    assert changes["MLS_A:A3"] == -500
    assert changes["MLS_A:A5"] == 5000
    for older in ("MLS_B:B7", "MLS_B:B8", "MLS_B:B9", "MLS_B:B11"):
        assert changes[older] is None
    assert changes["MLS_A:A4"] is None and changes["MLS_A:A6"] is None


def test_equal_prices_are_no_change():
    old = home(id="1", source="MLS_B", listed_date=date(2026, 8, 1), price=400_000)
    new = home(id="1", source="MLS_A", listed_date=date(2026, 8, 5), price=400_000)
    assert price_change(new, [old]) is None


def test_same_day_records_have_no_price_change():
    a = home(id="1", source="MLS_A", listed_date=date(2026, 8, 1), price=400_000)
    b = home(id="1", source="MLS_B", listed_date=date(2026, 8, 1), price=410_000)
    assert price_change(a, [b]) is None and price_change(b, [a]) is None


def test_price_change_is_against_the_most_recent_earlier_record():
    oldest = home(id="1", source="MLS_A", listed_date=date(2026, 8, 1), price=400_000)
    middle = home(id="1", source="MLS_B", listed_date=date(2026, 8, 10), price=420_000)
    newest = home(id="1", source="MLS_C", listed_date=date(2026, 8, 20), price=410_000)
    (merged,) = group_homes([oldest, middle, newest])
    assert price_change(merged.listing, merged.also_listed) == -10_000
