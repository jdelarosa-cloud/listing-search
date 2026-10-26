# Testing

[Back to the README](../README.md)

```bash
cd backend
pytest               # 612 tests
```

```bash
cd frontend
npm test             # 628 tests
npm run typecheck    # tsc --noEmit
npm run build        # production build
```

## Edge cases

| Edge case                | Where it is tested (backend)                                                                                                   |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------ |
| No matches               | `test_api.py::test_city_with_no_matches_is_a_successful_empty_result`, `test_filtering.py::test_city_with_no_matches_returns_empty_list` |
| Tied scores              | `test_api.py::test_tied_scores_fall_back_to_documented_order`, `test_ordering.py::test_ties_fall_back_to_the_full_fit_order`   |
| Invalid filter values    | `test_validation.py` (every rule), `test_api.py::test_invalid_inputs_return_400_naming_the_field`, `test_api.py::test_multiple_invalid_inputs_are_all_reported`, `test_validation.py::test_min_price_greater_than_max_price_is_rejected` |
| Pagination boundaries    | `test_pagination.py` (last page partial, page past the end, page size of one), `test_api.py::test_pagination_first_last_and_beyond`, `test_search.py::test_page_beyond_the_end_is_empty_with_metadata` |

On the frontend, `App.test.tsx` drives the same cases through the real UI: the no-results
state, a 400 shown next to the blanks, a network error, and Previous / Next at the first and
last page.

## Backend (612 tests)

One test module per module in `backend/app/`, plus `test_api.py` and `test_api_dedup.py` for
the HTTP contract.

- **Repository:** loading, the `source` + `id` identity rule, the photo manifest (every listing
  has seven photos, exterior first, and every file the manifest names exists) and the
  gazetteer loader.
- **Cross-feed de-duplication:** address normalization, the match radius, newest-wins, price
  change, shuffled input.
- **Validation:** every rule, including `sort`, `location` and the places inputs.
- **Filtering.**
- **The `location` grammar:**
  - splitting; ZIP / state / country / county / region / city / street rules; qualifiers;
  - the 200-character and 10-place limits;
  - Oregon's `OR` (after a comma, `;` or `|`, before another `or`, at the start);
  - `Washington, DC` and `D.C.`; a state's name with another state's code read as a city only
    when the listings have that city in that state (`Washington, DC` is always the District);
  - known cities versus streets;
  - a stepped time guard that restarts small, so a backtracking regression fails fast.
- **`/api/places` suggestions:** ordering, kinds, counts equal to the matcher on the sample and
  synthetic data, a scaling test, one item per street, zero-count items dropped, limits.
- **Scoring.**
- **Sort orders and their tie-breaks,** including fractional prices whose price per sq ft only
  the exact quotient tells apart.
- **Pagination** and the **search pipeline.**
- **HTTP contract,** including the single-listing endpoint and photo serving: unknown, illegal
  and traversal photo names are all pinned to the 404 envelope, and any other photo lookup
  failure is left as a 500.

## Frontend (628 tests)

**Search page and URL**

- The sentence search, filter submission, pagination, browser Back, reset.
- Search state in the URL; `location` in the URL, with legacy `city=` links still read.
- Validation error, network error, results kept through errors, no-results, loading.
- Stale-response guards on both pages.
- The Map / List views (the List is the default for every search, `view=map` is written only
  when chosen, `view=field` is ignored) and the `view` and `layout` URL parameters.
- The Grid / Rows switch (browser Back / Forward across it does not search again).
- Clear and Reset all filters starting over without an explicit `view`.
- The Sort select, and the frontend ordering that mirrors the API's. It is checked against the
  same expected lists as the backend (`frontend/src/sortOrders.fixture.json`); price per sq ft
  is compared exactly, as BigInt fractions of the prices' doubles, with each home's keys worked
  out once.

**Inputs**

- The Location blank as a WAI-ARIA combobox: debounced request for the current place only,
  abort and stale answers, quiet failure, ArrowDown / ArrowUp / Enter / Escape / Tab,
  tap-to-pick without blurring, picking replacing only the current place, placement left /
  right / pinned, below by default and above only when it fits better, height capped to the
  room, through the shared `useFloatingPlacement` hook.
- The money blanks: the number pad, the "$" shown while typing and the k / m tray
  (`withMoneySuffix`); money shorthand (`60k`, `$1.2m`, exact digit-string arithmetic; a
  shorthand link re-run replaces its history entry); the friendly field-error wording.
- Budget text read with the API's plain-decimal rule (`1e5` and `0x10` are no budget).
- The `x` clear buttons and auto-sizing blanks.

**Results**

- Cards and compact rows; rank numbers across pages; the Per page select (6 / 12 / 24 / 48).
- The results header sentence; the actionable empty states.
- The percent fit badge and its bars; price per square foot.
- The "On MLS_A and MLS_B" line on the card, row, Map panel and detail page, with links to the
  other records.
- A price cut shown like a store deal (a red "$500 off · Price cut" badge and the old price
  struck through) on the card, row, Map list row (and its button's label), marker tooltip and
  popup, and detail page. A rise stays off all of them and is only noted on the detail page.
- Skeleton loading and the photo shimmer; photo fallback; repeated photos.
- The card carousel: arrows that do not navigate, swipe that does not open the listing, one
  image per card, no button inside a link; compact rows have a static thumbnail and no
  carousel buttons. The `useCarousel` / `useSwipe` hooks.

**Detail page**

- Row to detail and back; URL-encoded ids; the not-found page.
- Fields, photos, the score explanation from the server's budget, the screen-reader score
  breakdown, 404 and errors.
- The detail photo carousel: arrows, thumbnails, keyboard, swipe, live announcement, only the
  current slide exposed.
- The embedded location map and the mini fit field.

**The Map**

- With Leaflet mocked (`HomesMap.test.tsx`): one map per mount, removed on unmount; the
  OpenStreetMap tiles, attribution and origin-only referrer; one circle marker per home, the
  selected one drawn apart and old ones removed when the homes change; markup in an address
  shown as text; refitting only when the homes or the user change; the user's dot; popups
  with the distance; the popup closing when the selection clears.
- With a stand-in map that plots each home as a button (`App.test.tsx`): selection from the
  map or the panel; the row opening into its mini view (kept open through the nearest-first
  reorder and Forget) and closing again on a second click or Escape; rows by fit and nearest
  first; the location control located / declined / timed out / unsupported / never answering;
  an answer arriving after the search page was left is dropped; the position (or its first two
  decimals) never reaches a request, the URL, history or storage; the previous results are
  kept, in the new view, when the request after a Map / List switch fails.

**Helpers**

- API client for search and single listing.
- Formatting helpers, including the reason line and facts line.
- The mini fit field's geometry (placement, clamping, contours).
- Straight-line distances (haversine) and their "mi" formatting.
