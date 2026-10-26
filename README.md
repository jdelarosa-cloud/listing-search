# Listing Search Service

A small full-stack property-listing search: a **Python + FastAPI** API over the sample
`sample_listings.json` (held in memory, no database) and a **React + TypeScript** UI that
filters listings, ranks them by relevance (budget closeness + recency), pages through
the results as an index of rows, and opens a detail page per listing.

Contents

1. [Prerequisites](#1-prerequisites)
2. [Run it](#2-run-it)
3. [Test it](#3-test-it)
4. [API](#4-api)
5. [Scoring](#5-scoring)
6. [Assumptions and trade-offs](#6-assumptions-and-trade-offs)
8. [Project layout](#8-project-layout)
10. [Design](#10-design)

---

## 1. Prerequisites

| Tool   | Version                         | Notes                                   |
| ------ | ------------------------------- | --------------------------------------- |
| Python | 3.11 or newer (built on 3.14.2) | `python --version`                      |
| Node   | 20 or newer (built on 24.13.0)  | `node --version`; npm 10+ comes with it |

No database, Docker, API keys or other services are needed.

## 2. Run it

Two terminals: one for the API, one for the UI. The UI dev server proxies
`/api/*` to the API, so there is nothing to configure.

**Terminal 1: API on http://127.0.0.1:8000**

Windows (PowerShell):

```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements-dev.txt
uvicorn app.main:app --reload --host 127.0.0.1 --port 8000
```

macOS / Linux:

```bash
cd backend
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements-dev.txt
uvicorn app.main:app --reload --host 127.0.0.1 --port 8000
```

Try it: http://127.0.0.1:8000/api/listings?location=Springfield&targetBudget=500000
and http://127.0.0.1:8000/api/listings/MLS_A/A2?targetBudget=500000
(interactive docs at http://127.0.0.1:8000/docs).

**Terminal 2: UI on http://localhost:5173**

```bash
cd frontend
npm ci
npm run dev
```

Open http://localhost:5173. The page loads all listings on start; fill in the blanks of the
sentence at the top ("Show me homes in ... around ... with ... bedrooms") and press **Find
homes** (or Enter), click the `x` after a filled blank to drop that filter, or **Clear** to
reset them and start over in the List. Click a row to open that listing's page (`/listing/<source>/<id>`); **Back to
your N homes** returns to the same search and page. The
search lives in the URL (`/?location=Springfield&targetBudget=500000&page=2`), so a search can
be bookmarked or shared and browser Back/Forward move between searches.

## 3. Test it

Backend (612 tests: repository, cross-feed de-duplication (address normalization, the match radius, newest-wins, price change, shuffled input), identity rule and photo manifest (every listing has seven photos, exterior first, and every file the manifest names exists), validation (including `sort`, `location` and the places inputs), filtering, the `location` grammar (splitting, ZIP / state / country / county / region / city / street rules, qualifiers, the 200-character and 10-place limits, Oregon's `OR` (after a comma, `;` or `|`, before another `or`, at the start), `Washington, DC` and `D.C.`, a state's name with another state's code read as a city only when the listings have that city in that state (`Washington, DC` is always the District), known cities versus streets, a stepped time guard that restarts small so a backtracking regression fails fast) and the gazetteer loader, the `/api/places` suggestions (ordering, kinds, counts equal to the matcher on the sample and synthetic data, a scaling test, one item per street, zero-count items dropped, limits),
scoring, the sort orders and their tie-breaks (including fractional prices whose price per sq ft only the exact quotient tells apart), pagination, search pipeline, HTTP contract including the single-listing endpoint
and photo serving, with unknown, illegal and traversal photo names all pinned to the 404
envelope and any other photo lookup failure left as a 500):

```bash
cd backend
pytest
```

Frontend (628 tests: the "On MLS_A and MLS_B" line on the card, row, Map panel and detail page, with links to the other records, a price cut shown like a store deal (a red "$500 off · Price cut" badge and the old price struck through) on the card, row, Map list row (and its button's label), marker tooltip and popup and detail page, while a rise stays off all of them and is only noted on the detail page, the Location blank as a WAI-ARIA combobox (debounced request for the current place only, abort and stale answers, quiet failure, ArrowDown / ArrowUp / Enter / Escape / Tab, tap-to-pick without blurring, picking replacing only the current place, placement left / right / pinned, below by default and above only when it fits better, height capped to the room, through the shared `useFloatingPlacement` hook), `location` in the URL with legacy `city=` links read, the money blanks' number pad, the "$" shown while typing and the k / m tray (`withMoneySuffix`), money shorthand (`60k`, `$1.2m`, exact digit-string arithmetic; a shorthand link re-run replaces its history entry) and the friendly field-error wording, the Sort select and the frontend ordering that mirrors the API's (checked against the same expected lists as the backend, `frontend/src/sortOrders.fixture.json`; price per sq ft compared exactly, as BigInt fractions of the prices' doubles, with each home's keys worked out once), budget text read with the API's plain-decimal rule (`1e5` and `0x10` are no budget), the mini fit field's geometry (placement, clamping, contours), the Map / List views (the List the default for every search, `view=map` written only when chosen, `view=field` ignored) and the `view` and `layout` URL parameters, straight-line distances (haversine) and their "mi" formatting, the Grid / Rows switch (browser Back / Forward across it does not search again), Clear and Reset all filters starting over without an explicit `view`, API client for search and single listing, search state in the URL,
formatting helpers (including the reason line and facts line), cards and compact rows, the sentence search, filter submission, pagination, browser Back, validation error,
network error, results kept through errors, no-results, loading, stale-response guards on
both pages, reset, photo fallback, repeated photos, row to detail and back, URL-encoded
ids, the not-found page, the embedded location map, detail page fields / photos / score explanation from the server's
budget / screen-reader score breakdown / 404 / errors, the percent fit badge and its bars,
the results header sentence, the `x` clear buttons, auto-sizing blanks, rank numbers across
pages, the Per page select (6 / 12 / 24 / 48), skeleton loading and the
photo shimmer, price per square foot, the actionable empty states, the detail photo
carousel (arrows, thumbnails, keyboard, swipe, live announcement, only the current slide
exposed), the card carousel (arrows that do not navigate, swipe that does not open the
listing, one image per card, no button inside a link; compact rows have a static thumbnail and no carousel buttons) and the `useCarousel` / `useSwipe`
hooks), the Map (with Leaflet mocked in `HomesMap.test.tsx`: one map per mount, removed on unmount, the OpenStreetMap tiles, attribution and origin-only referrer, one circle marker per home with the selected one drawn apart and the old ones removed when the homes change, markup in an address shown as text, refitting only when the homes or the user change, the user's dot, popups with the distance, the popup closing when the selection clears; in `App.test.tsx` the map is a stand-in that plots each home as a button: selection from the map or the panel, the row opening into its mini view (kept open through the nearest-first reorder and Forget) and closing again on a second click or Escape, rows by fit and nearest first, the location control located / declined / timed out / unsupported / never answering, an answer after the search page was left dropped, the position (or its first two decimals) never reaching a request, the URL, history or storage, and the previous results kept, in the new view, when the request after a Map / List switch fails) and the detail page's mini field, plus type checking and a production build:

```bash
cd frontend
npm test
npm run typecheck
npm run build
```

## 4. API

### `GET /api/listings`

| Parameter      | Type    | Default | Rule                                                             |
| -------------- | ------- | ------- | ---------------------------------------------------------------- |
| `minPrice`     | number  | none    | plain decimal, >= 0; inclusive (`price >= minPrice`)             |
| `maxPrice`     | number  | none    | plain decimal, >= 0; inclusive; must be >= `minPrice` when both given |
| `minBedrooms`  | integer | none    | whole number >= 0; inclusive                                     |
| `location`     | string  | none    | free text naming places (see below); at most 200 characters and 10 places |
| `city`         | string  | none    | trimmed; exact match, case-insensitive (kept for compatibility; `location` is the richer filter) |
| `keyword`      | string  | none    | trimmed; case-insensitive substring of `description`             |
| `targetBudget` | number  | none    | plain decimal, > 0; used for scoring only, never filters         |
| `page`         | integer | `1`     | whole number >= 1                                                |
| `pageSize`     | integer | `10`    | whole number from 1 to **100** (the cap)                         |
| `sort`         | string  | `fit`   | trimmed, exact lowercase match of one of the values in the table below; blank means `fit` |

Blank or whitespace-only values are treated as "not supplied" (no filter).

A **number** is a plain ASCII decimal: optional sign, digits, optional decimal point
(`450000`, `12.5`, `.5`, `-0`). Exponents (`1e5`), digit separators (`4_00_000`, `1,000`),
hex and non-ASCII digits are all rejected with a 400, even though Python's `float()` would
quietly accept several of them. An **integer** is the same without the decimal point.

The API's rule is the contract. The web app is the human-input layer: its money blanks (budget,
min price, max price) also accept `450k`, `1.2m`, `$450,000` and `450,000`, and send the exact
plain decimal (`450000`, `1200000`) in the URL and the request; a link carrying such a value is
read the same way. Anything else is sent as typed and rejected by the API.

**Pipeline:** group the records into homes (once, at startup; see section 6), filter the homes,
score **every** match, sort the whole matching set, then slice the requested page. `total`,
`totalPages` and the pages count **homes**, not records: the sample data's 12 records are 8
homes. Page N is therefore always the N-th slice of one globally
ordered list (by fit, or by the requested `sort`).

**Sorting.** The order is chosen by `sort`; the fit score is computed and returned for every
home whatever the order. Every order is total and deterministic: ties are broken by the full
fit order, i.e. the score rounded to 9 places (descending), newer first, source, id.

| `sort`               | Order                                                              | Ties broken by          |
| -------------------- | ------------------------------------------------------------------ | ----------------------- |
| `fit` (default)      | fit score descending                                               | newer, source, id       |
| `price_asc`          | price ascending                                                    | the `fit` order         |
| `price_desc`         | price descending                                                   | the `fit` order         |
| `newest`             | listed date descending                                             | the `fit` order (score, source, id) |
| `size_desc`          | sqft descending                                                    | the `fit` order         |
| `price_per_sqft_asc` | price / sqft ascending (the exact quotient, not a rounded one); homes with `sqft <= 0` after all others | the `fit` order |

**Success (200)**

```json
{
  "items": [
    {
      "key": "MLS_A:A2",
      "id": "A2",
      "source": "MLS_A",
      "address": "456 Oak Ave",
      "city": "Springfield",
      "state": "VA",
      "zip": "22150",
      "price": 525000.0,
      "bedrooms": 3,
      "bathrooms": 2.0,
      "sqft": 1450,
      "latitude": 38.7791,
      "longitude": -77.1901,
      "listedDate": "2026-09-02",
      "status": "active",
      "description": "Updated kitchen, fenced yard, close to schools.",
      "photos": [
        { "url": "/api/photos/MLS_A-A2-exterior.jpg", "caption": "Exterior" },
        { "url": "/api/photos/MLS_A-A2-living-room.jpg", "caption": "Living room" }
        // ... five more: seven photos per listing
      ],
      "relevanceScore": 0.845,
      "scoreBreakdown": { "budget": 0.9, "recency": 0.7166666666666667 },
      "alsoListed": [
        { "key": "MLS_B:B8", "source": "MLS_B", "id": "B8", "price": 527500.0, "listedDate": "2026-08-30" }
      ],
      "priceChange": -2500.0
    }
  ],
  "total": 2,
  "page": 1,
  "pageSize": 10,
  "totalPages": 1,
  "sort": "fit",
  "referenceDate": "2026-10-23"
}
```

- `sort` is the order the items are in: the value that was used (`"fit"` when omitted or blank).
  The single-listing response has no `sort`.
- `key` is `source:id`. `id` is only unique within a feed, so `source` + `id` is the
  record identity (and the React key of each result card). Both parts are non-empty and
  contain neither `/` nor `:`: a `/` could not be routed as `/api/listings/{source}/{id}`
  and a `:` would let two identities collide on one `key`. A dataset that breaks this rule
  is rejected at startup (`InvalidListingIdentityError`), like a duplicate identity is.
- `photos` lists the listing's photos in manifest order (seven per listing, a house tour that always starts with the `"Exterior"`), each
  with a `url` the API serves (see `GET /api/photos/{file}` below) and a `caption`. A listing
  with no photos has `"photos": []`.
- `alsoListed` lists the home's **other** records from the other feeds, newest first
  (`key`, `source`, `id`, `price`, `listedDate`); `[]` for a home on one feed. `priceChange` is
  this record's price minus the price of the most recent record listed strictly before it
  (negative is a cut, positive an increase); `null` when there is no earlier record, the
  other record went live the same day, or the prices are equal. A search item is the home's
  current (newest) record. See "Cross-feed de-duplication" in section 6.
- `relevanceScore` is **unrounded**; the UI shows it as a whole percent (see Scoring).
- `totalPages = ceil(total / pageSize)`, so it is `0` when nothing matches.
- A valid filter that matches nothing is a **200 with `items: []`, `total: 0`**, not an error.
- A `page` past the last page is also a 200 with `items: []` but the real `total` and
  `totalPages`, so a client can tell it walked off the end. The UI disables **Next** on
  the last page, so it never requests one.
- `referenceDate` is the UTC date recency was measured from (see Scoring).

**Validation failure (400)**: every problem is reported at once, each naming its field.

```json
{
  "error": "validation_error",
  "message": "One or more query parameters are invalid.",
  "details": [
    { "field": "sort", "message": "sort must be one of: fit, price_asc, price_desc, newest, size_desc, price_per_sqft_asc" },
    { "field": "pageSize", "message": "pageSize must be 1 or greater" },
    { "field": "minPrice", "message": "minPrice (500,000) must not be greater than maxPrice (100,000)" }
  ]
}
```

An unknown `sort` (including a wrong-case one such as `PRICE_ASC`) is a 400 naming `sort`.

**Every error has that same shape**, whatever its status, so a client needs one parser:
`error` is a stable machine-readable code, `message` is for humans, and `details` is a
(possibly empty) list of `{ field, message }`.

| Status | `error`              | When                                                  |
| ------ | -------------------- | ----------------------------------------------------- |
| 400    | `validation_error`   | bad query parameters; `details` names each field      |
| 404    | `not_found`          | unknown path, unknown listing, or unknown photo file  |
| 405    | `method_not_allowed` | e.g. `POST /api/listings` (`Allow` header is set)     |
| 500    | `internal_error`     | a bug; the exception text is logged, never returned   |

### `location`

Free text that the server interprets. A listing is kept when **any** place named matches it; when
`city` is also given, both must hold. Unrecognised text is not an error, it matches nothing (the
page shows "No homes fit these filters").

- **Several places**: separated by the whole word `or` (any case), `;` or `|`. `Orlando` and
  `Oregon` are not split. Commas: `Reston, VA` (a place followed by a state or a US alias) is one
  qualified place, otherwise commas separate places (`Reston, Vienna`, `20190, 22180`).
  Oregon's code: an `or` is the state code `OR`, not a separator, when the previous non-space
  character is a comma, `;`, `|` or the start of the text and the next non-space text is the
  end, a comma, `;`, `|` or another word `or`. So `Springfield, OR`, `Reston, OR, USA`, `OR`
  alone, `OR, USA`, `Reston ; OR` and `Portland, OR or Seattle, WA` (Portland in Oregon, or
  Seattle in Washington) all name Oregon (0 homes in the sample), while `or Reston`,
  `Reston, or Vienna` and a trailing `Reston or ` (still typing) are separators. The web app's
  "place being typed" uses the same rule (checked against one shared fixture,
  `frontend/src/placeSplits.fixture.json`).
  A state's full name followed by another code is read in one of three ways. `Washington, DC`
  (also `Washington, D.C.`) is always the District of Columbia, never the state of Washington.
  `Virginia, MN` is the city when a listing is in a city of that name in that state (the
  listings' city / state pairs, built once at startup). Otherwise it is the two states: the
  sample has no city named Virginia, so `Virginia, MD` and `Virginia, MD, DC` find every
  Virginia home. `Washington` alone is always the state; `VA, MD` and `Virginia, Maryland` stay
  two states.
  A full address with its city, `22 Birch Ln, Reston, VA`, is read as separate places by the comma
  rule: the street `22 Birch Ln` and `Reston, VA`, so it returns that street's homes plus all of
  Reston. `Reston VA` without a comma is one unknown phrase (no city has that name and no address
  contains those words in a row), so it matches nothing.
- **Each place is matched by the first rule that recognises it**:
  1. **ZIP**: `20190`, `20190-1234` (first five digits) or a three-digit ZIP prefix (`201`).
  2. **State**: a USPS code or full name for the 50 states, DC and Puerto Rico (`VA`, `virginia`).
     DC may also be written `D.C.`; no other dotted code is accepted (`V.A.` matches nothing).
  3. **Country**: `US`, `U.S.`, `USA`, `U.S.A.`, `United States`, `United States of America`,
     `America` match every listing. The data has no country field and is all US; other
     countries are not recognised and match nothing.
  4. **County or region** from `data/places.json` (`Fairfax County`, `Prince William County`,
     `Northern Virginia` also written `NoVA` or `N. Virginia`), matched by ZIP.
  5. **City**: equal to the listing's city, case-insensitively. A name that is a known city (the
     listings' cities, built once at startup), county or region goes no further: `Fairfax` finds
     Fairfax, not "100 Fairfax Dr" in Arlington.
  6. **Street / address**: the place's words must appear as a contiguous run of words in the
     address, with street-type abbreviations expanded on both sides (St / Street, Ave / Avenue,
     Rd / Road, Dr / Drive, Ct / Court, Ln / Lane, Blvd / Boulevard, Pl / Place, Cir / Circle,
     Ter / Terrace, Pkwy / Parkway, Hwy / Highway). `Main St` finds "123 Main St, Apt 4B" and
     "123 Main Street, Unit 4B"; `Elm` finds "55 Elm Ct" and "55 Elm Court". Text that starts with
     a house number or ends with a street-type word goes straight to this rule (`Fairfax Dr`,
     `Reston Pkwy` are streets); other text that is not a known place is tried as a street too.
- **Qualifiers** must also hold: `Springfield, VA` is city and state, `Reston, MD` matches
  nothing, `Fairfax County, VA` is county and state.
- **Limits**: more than 200 characters gives 400 `location must be at most 200 characters`; more
  than 10 places gives 400 `location can name at most 10 places`. The length is checked before
  any parsing and parsing is linear-time.

Examples: `location=20190`, `location=Reston, VA`, `location=NoVA`, `location=Reston or Vienna`,
`location=Main St; 22030`.

### `GET /api/places`

Suggestions for the place being typed (the web app sends only the text after the last `or`, `;`
or `|`, Oregon's `OR` aside). Query: `q` (trimmed, at most 100 characters, blank returns no items) and `limit`
(1 to 20, default 8); invalid values give the usual 400 envelope.

```json
{"items": [{"label": "20190", "value": "20190", "kind": "zip", "detail": "Reston, VA", "count": 2}]}
```

Candidates are built once at startup from the listings (every record, so a zip that only one
feed uses is still suggested) and the gazetteer: cities (`Reston, VA`),
ZIPs (detail is the city), states present (full name), counties (`Fairfax County, VA`), regions
and streets (`Main St`; detail is its city, or "N cities" when several cities have a street of
that name, because the grammar has no "street in this city" form, so one item stands for the
street everywhere). `q` matches a label that starts with it, or one of
its words that starts with it, or a label's state code (`va`, which also lists every ZIP,
city and street in Virginia after the state itself). `count` is the number of homes
that searching `value` returns (the same matcher as `location`; a home counts once when any of
its records matches), so it always equals the search `total` for that value. Street labels are
compared on normalised words (`Ct` = `Court`), so `Elm Ct` and `Elm Court` give one suggestion,
and it counts the merged home once. Candidates with a count of 0 are dropped. Order: label-prefix
matches first (a state whose own code was typed counts), then
word-prefix matches, within each by kind (city, zip, county, region, state, street), then label;
at most `limit`.

### `GET /api/listings/{source}/{id}`

One listing by its identity (`source` + `id`, both case-sensitive), scored exactly as it
would be in a search.

| Parameter      | Type   | Default | Rule                                                        |
| -------------- | ------ | ------- | ----------------------------------------------------------- |
| `targetBudget` | number | none    | same rule and same error messages as in `GET /api/listings` |

Any of the 12 records can be fetched, including the older record of a merged home (`MLS_B/B9`
returns B9's own data, lists A3 in `alsoListed` and has `priceChange: null`; `MLS_A/A3` lists
B9 and has `priceChange: -500`). A current record's response equals its search item.

**Success (200)**: the same object as one search item, plus the `referenceDate` it was
scored on and the `targetBudget` it was scored against (the parsed number, so the UI
explains the budget score from what the server actually used, not from the raw URL text).
`GET /api/listings/MLS_A/A2?targetBudget=500000`:

```json
{
  "key": "MLS_A:A2",
  "id": "A2",
  "source": "MLS_A",
  "address": "456 Oak Ave",
  "...": "every other field of a search item, photos included",
  "relevanceScore": 0.845,
  "scoreBreakdown": { "budget": 0.9, "recency": 0.7166666666666667 },
  "alsoListed": [{ "key": "MLS_B:B8", "source": "MLS_B", "id": "B8", "price": 527500.0, "listedDate": "2026-08-30" }],
  "priceChange": -2500.0,
  "referenceDate": "2026-10-23",
  "targetBudget": 500000.0
}
```

Without `targetBudget` the score is recency only, `scoreBreakdown.budget` is `null` as in
a search, and `targetBudget` is `null`.

**Unknown listing (404)**: `GET /api/listings/MLS_A/nope`

```json
{ "error": "not_found", "message": "Listing MLS_A:nope not found", "details": [] }
```

**Bad `targetBudget` (400)**: the validation envelope, e.g.
`{"error": "validation_error", "message": "One or more query parameters are invalid.",
"details": [{"field": "targetBudget", "message": "targetBudget must be a number"}]}`.
`targetBudget` is checked before the listing is looked up.

### `GET /api/photos/{file}`

Serves any file in the photos directory by name (`data/photos` by default, `LISTINGS_PHOTOS_DIR`
to override). The manifest only decides which URLs appear in a listing's `photos`; it is not an
allow-list for this route. A name that is unknown, or that the file system rejects, is a 404
in the common error envelope.

## 5. Scoring

```
score = 0.7 * budget_score + 0.3 * recency_score        (all three values in [0, 1])
```

| Component       | Formula                                                              | Unit                    |
| --------------- | -------------------------------------------------------------------- | ----------------------- |
| `budget_score`  | `max(0, 1 - (|price - targetBudget| / targetBudget) / 0.5)`          | fraction of the budget  |
| `recency_score` | `max(0, 1 - days_old / 180)`, `days_old = referenceDate - listedDate` | days                    |

**Rationale**

- Both components are linear, bounded and easy to reason about: 1.0 is "exactly on budget" /
  "listed today"; 0 is "50 % or more away from the budget" / "180 days or older". A linear
  ramp is the simplest shape that still orders listings sensibly; the two cut-offs are the
  only tuning knobs (`BUDGET_TOLERANCE`, `RECENCY_WINDOW_DAYS` in `backend/app/scoring.py`).
- Budget closeness gets the larger weight (0.7) because it is the user's explicit input;
  recency (0.3) is a secondary nudge so that, between similarly priced homes, the fresher
  one wins.
- Budget distance is **symmetric**: $50k under is as "far" as $50k over. `targetBudget`
  means "the price I actually want", not a ceiling. `maxPrice` is the ceiling, and it is a
  hard filter.
- **`targetBudget` omitted:** there is nothing to compare prices against, so
  `score = recency_score` and `scoreBreakdown.budget` is `null`. Results are then simply
  newest-first.
- **Reference date:** "today" in UTC, read once per request and returned as
  `referenceDate`. It is injected (`create_app(reference_date_provider=...)`) so tests pin
  it to 2026-10-23 and stay deterministic.
- **Future `listedDate`:** treated as "listed today" (`days_old` is floored at 0) so a
  bad feed date gets the maximum recency rather than an impossible score above 1.
- **Ordering:** by `score` descending, then `listedDate` descending (newer first), then
  `source` ascending, then `id` ascending. The last two make ties fully deterministic.
- **What counts as a tie:** totals are compared at 9 decimal places (`SCORE_PRECISION`)
  when ranking. Two listings whose scores are mathematically equal can still differ by one
  bit of float noise (`0.7 * b1 + 0.3 * r1` vs `0.7 * b2 + 0.3 * r2`), and without this the
  noise, not the newer-first rule, would decide their order. Only the sort key is rounded;
  the returned `relevanceScore` is the raw value. The UI shows a whole percent; the exact
  value, to 3 decimals, is in the badge tooltip and the accessible text.

**Worked examples** (sample data, `referenceDate` 2026-10-23, `targetBudget=500000`)

| Listing     | Price    | Listed (age) | budget | recency | **score** |
| ----------- | -------- | ------------ | ------ | ------- | --------- |
| MLS_A:A2    | 525,000  | 09-02 (51 d) | 0.900  | 0.717   | **0.845** |
| MLS_A:A5    | 470,000  | 09-04 (49 d) | 0.880  | 0.728   | **0.834** |
| MLS_A:A1    | 450,000  | 08-29 (55 d) | 0.800  | 0.694   | **0.768** |
| MLS_A:A7    | 540,000  | 07-28 (87 d) | 0.840  | 0.517   | **0.743** |
| MLS_A:A4    | 610,000  | 09-03 (50 d) | 0.560  | 0.722   | **0.609** |

These are rows of the 8 homes of the sample data after de-duplication (section 6): A2, A5 and A1
are each the newer of two records, and scoring uses that record's own price and listed date, so a
home's score matches its detail page. Before de-duplication the older feed's MLS_B:B8 ($527,500,
08-30) ranked separately at 0.833, right behind A5.

The live app measures recency from today's UTC date, so its percentages drift down from this
pinned table by roughly one point every six days (0.3 / 180 per day).

A2 is $25k off (budget 0.90) and A5 is $30k off (0.88), and A5 is 2 days newer; A2 still wins
because the budget weight is larger. A4 is the second-newest of the five but 22 % over budget, so it
lands last: budget dominates, recency separates near-equals. A7 is close to budget but 87 days
old, so its recency drags it below A1.

Fit is still computed and returned for every home under every `sort` (see the sorting table in
section 4); only the order changes, and the Map always stays ranked by fit.

With no `targetBudget` the same data ranks A5 (09-04), A4 (09-03), A2 (09-02), A3 (09-01)
first: purely newest-first.

## 6. Assumptions and trade-offs

- **In-memory dataset, loaded once at startup.** The file is read via
  `LISTINGS_DATA_PATH` (defaults to `data/sample_listings.json`). Bad data (unparseable
  date, duplicate `source`+`id`) fails fast at startup instead of surfacing as a wrong
  search result later.
- **Photos come from a manifest, not from the listings file.** `data/photos.json` maps
  `source:id` to `[{file, caption}]`; the files live in `data/photos/` and are served at
  `/api/photos/`. Both default to the folder the listings file is in and can be moved with
  `LISTINGS_PHOTOS_PATH` (manifest) and `LISTINGS_PHOTOS_DIR` (directory). A listing with no
  manifest entry simply has no photos; a manifest entry for a listing that does not exist
  fails fast at startup (the manifest and the dataset have drifted apart). A missing
  *default* manifest or directory means "no photos"; an explicitly configured path that does
  not exist fails at startup. A photo file that is missing on disk is not checked: its URL
  404s and the UI shows a placeholder with the address initials.
- **Every supplied record is kept.** Pending listings and both records of a duplicated home
  stay loaded and reachable at their detail routes. There is no status filter, because no
  requirement asks for one; it is easy to add as another predicate in `filtering.py`.
- **Cross-feed de-duplication: one result per home.** Four homes appear in both feeds
  (123 Main St Apt 4B, 456 Oak Ave, 789 Pine Rd, 55 Elm Ct). Every record stays loaded and
  reachable at its detail route, but search groups the records into homes once at startup
  (`backend/app/dedup.py`) and filters, scores, orders and paginates homes, so `total`
  counts homes (8 in the sample data, not 12).
  - *Match rule.* Two records are the same home when they come from **different feeds**, their
    addresses are equal after normalization (case, punctuation, street-type words such as
    `Street`/`St`, directions, and unit words `Apt`/`Unit`/`Suite`/`#` all mapped to one form;
    a unit and no unit do not match), and their coordinates are within **100 m**. Records of
    one feed are never merged (within a feed `id` is the identity). Grouping is deterministic
    whatever the input order, and a record joins a group only if it is within the radius of
    **every** member (no chaining).
  - *Deliberately not compared.* Zip, city and state: these can differ between
    feeds, and the sample data shows it (A2 says 22150, B8 says 22151). Price, beds and
    description are not compared either. Proximity alone is never enough: A4 (22 Birch Ln) and
    B10 (100 Maple Dr) are both in Reston, ~600 m apart, and stay two homes.
  - *Newest record wins; price change.* A home's records are its listing history. The most
    recently listed record is the current listing (ties: lower price, then source, then id): its
    price, photos, description and `listedDate` are what the result shows, and recency is scored
    from its date. The difference from the previous record is `priceChange` (A1 -$2,000,
    A2 -$2,500, A3 -$500, A5 +$5,000). **This is an inference:** `listedDate` is when a feed
    went live, not when a price changed, and there is no price-update timestamp. Newest-wins
    is chosen over lowest-price-wins because the newer record is the latest information; the
    lowest price would show Elm Ct at $465,000, a price the seller appears to have raised. The
    current record is always one real record, never a blend, so a card and its detail page agree.
    The UI shows a cut the way a store marks a deal: a red "$2,000 off · Price cut" badge and the
    old price struck through after the new one, in the List (cards and rows), the Map (its list
    rows, marker tooltips and popups) and on the detail page. A rise is left off the List and the
    Map (it is not a reason to look at a home) and only noted on the detail page ("Up $5,000 from
    $465,000").
  - *Filters.* Numeric filters (`minPrice`, `maxPrice`, `minBedrooms`) use the **current**
    record, since that is the price the user sees: Elm Ct is now $470,000, so `maxPrice=468000`
    drops it even though B11 listed it at $465,000. Text filters (`city`, `location`,
    `keyword`) pass when **any** record of the home passes, each filter on its own, because the
    feeds describe the same home differently (`keyword=renovated` is only in B8's text,
    `location=22151` only matches B8's zip).
  - *Out of scope.* Merging records within one feed (a relist); fuzzy matching (typos,
    reordered words) or matching on coordinates alone; composite records (first-listed date,
    days on market across feeds); a real price-history source; merging photos, descriptions or
    status, or resolving a status conflict.
- **Validation lives in one place, the backend.** The UI uses plain text inputs and shows
  the API's messages next to the blanks. That means every rule is tested once, at the API
  contract, and the UI can never disagree with the server. The cost: the browser does not
  stop you typing "abc" into a price box, you find out on Find homes.
- **Query parameters are parsed as raw strings** rather than letting FastAPI/pydantic coerce
  them, so that *all* problems come back together in one 400 with a stable shape. Each
  value is matched against a strict decimal regex before conversion, so the many things
  `float()` and `int()` accept but a user never means ("nan", "inf", "1e5", "4_00_000",
  Arabic-Indic digits) are rejected deliberately rather than silently coerced.
- **One error shape for every status.** FastAPI's own 404/405/422 bodies (`{"detail": ...}`)
  and the plain-text 500 are replaced by handlers in `main.py` that emit the same
  `{error, message, details}` envelope as validation failures. The 500 handler never echoes
  the exception, so a bug cannot leak internals to the client.
- **Filter, score and sort the whole set, then paginate.** O(n log n) per request, which is
  trivially fine for an in-memory dataset and keeps the ranking globally consistent. With a
  large dataset, filtering and ranking would move to a store with an index.
- **`pageSize` is capped at 100 and rejected (not clamped) above that**, so a client never
  silently gets a different page size than it asked for.
- **Keyword search is a plain substring match**, so "pet" also matches "carpet". Word-level
  or stemmed matching was not asked for.
- **`location` is free text interpreted on the server; `city` is unchanged.** `city` stays an
  exact, case-insensitive city match so the documented contract and existing callers do not
  change; the web app now sends `location` and still reads old `city=` links.
- **The county and region table (`data/places.json`) is sample-area only and approximate.** It
  covers Fairfax County, Prince William County and Northern Virginia, matched through the ZIPs of
  the sample data. Independent cities such as Fairfax and Manassas are listed with the county a
  buyer would name. A ZIP prefix is exactly three digits. There is no country field: the US
  aliases match every listing and no other country is recognised. A missing `places.json` means
  no counties or regions; a malformed one stops the server at startup with the file named.
- **City is an exact, case-insensitive match after trimming.** Feeds can contain minor
  inconsistencies; a fuzzy match would hide which records were actually matched, so it
  was left out until there is a concrete rule to implement.
- **Stale responses:** the UI aborts the previous request when a new one starts and ignores
  any late result from an older request (`useListingSearch`). Find homes stays enabled while
  loading for the same reason: a new search supersedes a slow one.
- **A failed search never discards results.** The hook keeps the last successful response
  (and the request that produced it) through a 400 or a network error, so a typo in one
  field does not blank the page; the error alert says the rows are from the previous search,
  and Previous/Next page through *that* search, not the rejected one. The rows link to
  their detail pages with the query string of that search too, so a listing opened after a
  rejected search is still scored against the budget of the results on screen.
- **The search lives in the URL.** Every search, page change and Clear writes the query
  string, and the page runs whatever search the URL describes (on load, on the back link
  from a listing, on browser Back/Forward; a Back / Forward step that only changes `layout` is the
  search already on screen, so it neither searches nor rewrites the typed form). The detail page carries the same query string,
  uses its `targetBudget` for the score, and its back link is `/?<same query>`. The results
  are kept above the routes, so they are on screen again at once while the search re-runs.
- **Map tiles come from OpenStreetMap's public tile server** (`tile.openstreetmap.org`, with the
  "© OpenStreetMap contributors" attribution on the map), used here as a demo under its tile
  usage policy. That policy is for light use; a deployment would use its own tile provider
  (or a commercial one) by changing the one URL in `HomesMap.tsx`. No API key is involved.
- **The user's location is asked for only on request and stays in the browser.** "Use my
  location" calls the browser's geolocation API when clicked, never before; the position is
  held in React state on the search page, so a new search and a switch of view keep it and
  leaving the page drops it. It is never written to the URL, a request or storage, and
  distances are worked out in the browser. Once located, though, the map refits around the
  user, so the tiles it then fetches show the tile server roughly which area they are in (see
  the Privacy note in section 10). Browsers only offer geolocation on a secure context (HTTPS
  or `localhost`); elsewhere, or without the API, the control says the browser could not find
  the location and stays disabled.
- **No ESLint / formatter configured**, to keep the project small; types are checked with
  `tsc` and tests run under Vitest.

## 8. Project layout

```
backend/
  app/
    main.py         app factory (create_app), CORS, error handlers, /api/photos static mount;
                    `uvicorn app.main:app`
    routes.py       GET /api/listings, GET /api/listings/{source}/{id} and GET /api/places: raw params ->
                    validation -> search / lookup -> JSON (photo URLs built here)
    location.py     the `location` grammar: splitting into places, state / country tables, matcher
    places.py       /api/places candidates (built at startup, with counts) and ranking
    validation.py   parse_search_query (defaults, limits, all errors at once) and
                    parse_target_budget (the single targetBudget value for the detail route)
    dedup.py        cross-feed grouping of records into homes, address normalization, price change
    filtering.py    one predicate per filter, applied together (on homes; numeric on the current record, text on any)
    scoring.py      budget/recency formulas, weights, rank order, `order(items, sort)`
    pagination.py   slice a ranked list into a Page
    search.py       filter -> score -> order -> paginate, over homes
    repository.py   load the JSON file, the photo manifest and the places.json gazetteer; enforce the source+id identity rule and uniqueness
                    and that every manifest key names a listing
    models.py       Listing, Photo and Home dataclasses
  tests/            one test module per module above, plus test_api.py (HTTP contract)
  requirements.txt / requirements-dev.txt   pinned dependencies
frontend/
  index.html                    Google Fonts link (Instrument Serif, Geist, Geist Mono)
  src/
    main.tsx                    BrowserRouter around App
    App.tsx                     routes (/ and /listing/:source/:id); the search page: URL <->
                                form state, submit / reset / page changes, view and layout
                                switches, error alerts
    App.test.tsx                the search page and routing, driven through the real App
    searchState.ts              search <-> page-URL query string (filters, paging, `view`,
                                `layout`), the List as every search's default view, form
                                defaults, the Map request (page 1, 100 per page)
    searchState.test.ts
    fitGeometry.ts              the scoring model as pure geometry: price and age to x / y,
                                clamping, 80 / 60 / 40 % contours
    fitGeometry.test.ts
    geo.ts                      straight-line distance in miles (haversine) and "3.2 mi"
    geo.test.ts
    format.ts                   price, price per sq ft, score as a percent or to 3 decimals
                                (rounded here only), typed money, the reason and facts lines,
                                dates, alt text, initials, detail and map URLs
    format.test.ts
    setupTests.ts               jest-dom matchers, cleanup, window.scrollTo stub
    hooks/useListingSearch.ts   request lifecycle, abort + stale-response guard, last good result
    hooks/useListingDetail.ts   one listing: fetch, abort, not-found / error states
    hooks/useFloatingPlacement.ts  where a box under a blank sits (left / right / pinned, below / above); shared by the k / m tray and the place suggestions
    hooks/usePlaceSuggestions.ts   150 ms debounced, abortable /api/places lookup for the place being typed
    places.ts                   the place being typed (text after the last or / ; / |) and replacing it
    components/LocationBlank.tsx  the Location input as a WAI-ARIA combobox with its suggestions list
    api/listingsClient.ts       query-string building, fetch, error mapping (searchListings,
                                getListing)
    api/listingsClient.test.ts
    api/types.ts                request/response types (mirror the API contract)
    pages/ListingDetail.tsx     the detail page: back link, photo carousel, facts, description,
                                location, why it fits
    pages/ListingDetail.test.tsx
    components/SearchSentence.tsx  the search as a sentence: blanks, x clear buttons, Find homes / Clear
    components/AutoSizeInput.tsx  an input sized by a hidden mirror span; the "$500,000" display overlay
    components/ResultsHeader.tsx  "2 homes fit · sorted by fit" (or by the chosen sort) with the range and page,
                                and the Map | List toggle; in List a toolbar row below with
                                Grid | Rows, Sort and Per page; in Map the "top 100 of N" note
    components/MapView.tsx      the Map view: the map beside (under, on a phone) a panel of the
                                same homes, the selection, "Use my location" and the distances
    components/HomesMap.tsx     the Leaflet map (the only module that imports Leaflet):
                                OpenStreetMap tiles, a circle marker, tooltip and popup per home,
                                the "You are here" dot, refitting and panning
    components/HomesMap.test.tsx  HomesMap against a mocked Leaflet
    components/MapRow.tsx       one home in the Map's panel: rank, thumbnail, address and place,
                                price, fit badge, distance; the header toggle and a closed row's "Open home" link
    components/MapRowDetails.tsx  the open row's mini view: carousel, facts, fit and reason, status,
                                listed date and (once located) distance, description, "Open home" pill
    components/FitBackdrop.tsx  the SVG axes, fit zones and crosshair of the detail page's mini field
    components/MiniFitField.tsx one home on the fit field, on the detail page (no interaction)
    components/ResultsSkeleton.tsx  six shimmering placeholders (cards or rows), or one box the
                                size of the map, before the first results
    components/ResultsIndex.tsx the ranked homes as a card grid or compact rows, dimmed while a search loads
    components/EmptyResults.tsx no-match state with Clear location / Widen price range /
                                Clear keyword / Reset all filters
    components/ListingCard.tsx  one home as a grid card: carousel photo with rank, address and
                                place, price and fit, facts, reason line
    components/ListingRow.tsx   one home as a compact row: rank, static thumbnail, address and
                                place, facts, price, fit badge, reason line
    components/FitBadge.tsx     the fit percent badge and the score bar (ScoreBar)
    components/ListingPhoto.tsx photo that shimmers until loaded, initials fallback; pending /
                                sold ribbon
    components/PhotoCarousel.tsx detail-page carousel: sliding stage, arrows, thumbnails, keyboard, swipe
    components/CardCarousel.tsx  the photo area of a result card: one photo, hover arrows, dots, swipe
    hooks/useCarousel.ts        useCarousel (index, wraps, clamps) and useSwipe (pointer swipe)
    components/LocationMap.tsx  OpenStreetMap embed iframe, shimmer until loaded, coordinates and
                                "Open larger map" link
    components/FactsStrip.tsx   beds, baths, sqft, price / sq ft, status, listed date, source + id
    components/WhyItFits.tsx    budget and recency as percents with bars, in plain English
    components/Pagination.tsx   Previous / Next under the results, hidden on a single page
    styles.css                  palette and type variables, layout, motion
  package.json / package-lock.json
data/sample_listings.json       the supplied dataset (unchanged)
data/places.json                county / region gazetteer (sample area only)
data/photos.json                photo manifest: source:id -> [{file, caption}]
data/photos/                    84 JPEGs, seven per listing (exterior, then rooms)
```

## 10. Design

The identity is deliberately plain paper and ink, with one hot signal colour: restraint and
exact spacing rather than effects. The working name is **fitfield** (it appears only in the
header, the page title and this README); the score is called **"fit"** everywhere in the UI
("84% fit"), while the API keeps `relevanceScore`.

- **Errors in the page's words**: a rejected search names the blanks as the page does ("Budget",
  "Min price", "Max price", "Per page"), never the API's parameter names (`targetBudget`), and a money
  blank that is not a number is told what is accepted ("like 450000, $450,000 or 450k"). The API's own
  messages are unchanged.
- **Palette** (CSS variables at the top of `styles.css`; no other colours, no gradients, no
  shadows): paper `#F2F2EE` page, surface `#FFFFFF` for hovered rows and panels, ink `#14161A`
  for text, borders and primary buttons, ink-muted `#5A5C61` for secondary text, hairline
  `#D6D6CF` for dividers and photo placeholders, **signal** `#FF5A36` and **cobalt** `#2D5BFF`
  for fills and large marks only, and their `-ink` variants (`#C2330F`, `#2347E0`) for text:
  signal-ink marks "over budget" and validation errors, cobalt-ink marks "under budget" and
  the sentence's filled blanks. Measured contrast (WCAG relative luminance): ink on paper
  16.1:1, ink on surface 18.1:1, muted on paper 6.0:1 / on surface 6.7:1, signal-ink on paper
  5.0:1 / on surface 5.6:1, cobalt-ink on paper 6.1:1 / on surface 6.9:1, paper on ink
  16.1:1; every text pairing is at least 4.5:1. Ink on signal (hovered primary button) is
  5.8:1.
- **Type**: Instrument Serif (regular and italic) for the search sentence, row addresses,
  rank numbers, page titles and addresses; Geist (400, 500) for UI text, buttons and prices;
  Geist Mono (400, 500) for data: fit percentages, facts, reasons, counters, the footer. All
  three load from Google Fonts in `index.html`, with system serif / sans / monospace
  fallbacks.
- **Shape**: drawn, not floating. 1 px ink or hairline borders instead of shadows, a 6 px
  radius on rows, photos and panels, pills for buttons and small controls. Focus ring on
  every interactive element: 2 px ink outline with a 2 px offset (inside the button instead,
  on the buttons that sit over photos).
- **Location blank**: the first blank is a free-text Location (`location` in the URL and the request;
  an old `city=` link is read into it, and only `location` is written). It is a WAI-ARIA
  combobox (`role="combobox"`, `aria-autocomplete="list"`, `aria-expanded`, `aria-controls`,
  `aria-activedescendant`, a `role="listbox"` of `role="option"`). While focused, 150 ms after
  typing stops it asks `/api/places` for the place being typed (the text after the last `or`,
  `;` or `|`, Oregon's `OR` aside), aborting any request in flight and ignoring stale answers; a failed request shows
  nothing. Each option shows the label, its detail in muted mono and "N homes". ArrowDown / ArrowUp
  move the highlight (wrapping), Enter picks the highlighted option (and does not submit; with
  none highlighted it submits), Escape closes the list, Tab moves on without picking; a tap
  picks without blurring the input. Picking replaces only the place being typed, keeps focus,
  and does not search by itself. The list floats under the blank with the same horizontal placement logic
  as the k / m tray (`useFloatingPlacement`): left or right aligned inside the viewport, the
  list opens below by default (it may cover "Find homes"; Escape closes it), above only when it
  does not fit below within the visual viewport but fits above, else on the roomier side, and its
  max height is capped to the room on that side (at most 20rem) so it scrolls instead of leaving
  the viewport. The highlighted option is scrolled into view. Only the k / m tray avoids the
  action row. At most 8 options.
- **Search sentence**: the search is a sentence with editable blanks: "Show me homes in
  [anywhere] around [any budget] with [any]+ bedrooms. *Priced from* [no minimum] *to* [no
  maximum], *mentioning* [anything]." Each blank is a real `<input>`, an underlined italic word
  (cobalt-ink when filled, muted placeholder when empty) that **sizes itself to its
  content**: a hidden mirror span with the same font measures the text and sets the input's
  width (`AutoSizeInput`), re-measured when fonts finish loading and when the font size
  changes at a breakpoint; `field-sizing` is not used because Firefox and Safari lack it.
  Accessible names stay the plain labels (`Location`, `Target budget (USD)`, ...) via
  `aria-label`. Money blanks show "$500,000" while not focused (an overlay; the input keeps
  the typed `500000`). Money blanks open the phone's number pad (`inputmode="decimal"`); while one has focus a static, `aria-hidden` "$" is drawn before the digits (not part of the value) and a small tray under it offers **k** and **m** buttons ("Thousands (k)" / "Millions (m)", `aria-pressed`) that set, switch or remove the suffix without taking focus from the input, so the pad stays up ("60" + k searches for 60000); the tray opens above the blank instead when below would cover the search button or the keyboard. A filled blank has a small `x` button, `Remove filter: <label>`, that
  clears it and searches again from page 1; these replace the old chips. Enter in any blank
  or "Find homes" submits; "Clear" resets everything and starts over: no filters, the default page
  size and sort, and no explicit `view`, so it lands on `/` and the List. A blank the API rejects gets
  `aria-invalid` and a wavy signal-ink underline, and the messages are listed under the
  sentence in a `role="alert"` box that also says the rows below are from the previous
  search.
- **Results as cards or rows**: List mode has a **Grid | Rows** switch in the toolbar under the
  results title (a smaller segmented control like Map | List; the choice is `layout=rows` in the URL, Grid is the
  default and unwritten, and switching it is a re-view: the typed form and page stay and no
  request is made, nor when browser Back / Forward steps across a switch). The **grid** shows three columns from 1024 px, two from 640 px, one below
  (16 px gaps, 20 from 1024 px): each card has a 4:3 photo with the card carousel, the rank
  ("01"; page 2 of 12 starts at "13") in Instrument Serif on a small paper pill top-left and
  the Pending / Sold pill top-right, then the address in serif 20 px with the stretched link,
  the place in muted Geist, price and "84% fit" with its bar on one line, facts in mono ("3
  bd · 2 ba · 1,450 sq ft · $362/sq ft") and a one-line reason ("$25k over · listed 53 days
  ago": signal-ink when over budget, cobalt-ink when under, ink when exact or without a
  budget; "listed today" for 0 days). Cards are white with a 1 px hairline border, a 6 px
  radius and no shadow; hover turns the border ink. **Rows** are compact: rank, a 96 x 72
  static thumbnail (a link, no carousel), address with the place inline, facts, price, fit and
  reason on one line from 1024 px (about 84 px a row, so about nine homes under the results
  header on a 900 px screen), the reason under the facts from 768 px, and two stacked lines
  below that. Hairlines separate rows, an ink rule sits above the first and a hovered row turns
  surface white. Days are counted from the response's `referenceDate`. Per page offers 6 / 12
  / 24 / 48 (default 12, so the 3- and 2-column grids fill evenly; the API's own default stays
  10 and the page sends its size explicitly).
- **Default view**: every search opens in the List (the grid), budget or not. `view=map` is
  written to the URL only when the Map is chosen, and it survives later searches: the
  sentence's `x` and the empty state's Clear location / Widen price range / Clear keyword keep it;
  **Clear** and the empty state's **Reset all filters** start over, so they drop it and the new
  search opens in the List. The view on screen is always the URL's: the Map | List toggle takes
  effect at once, and so does browser Back / Forward onto a search with a different `view`; a
  listing's page and browser Back return to the view that was on screen, because it is in the
  URL they return to. `view=field` from an old link is read as no view (the List). The Map |
  List toggle is always shown, and switching is a re-view: same filters, the URL's List paging,
  the typed form untouched.
- **The Map** (`view=map`): every home the response holds, plotted on a real, pannable
  OpenStreetMap map (Leaflet, in `HomesMap.tsx`, the one module that imports it), beside a
  panel listing the same homes.
  - **Markers** are circles: signal fill with an ink hairline; the selected home is ink, larger
    and drawn on top. Hovering shows its rank and address ("01 · 456 Oak Ave"); clicking selects
    it and opens a popup with the address, place, price, fit and (once located) the distance,
    and an **Open home →** link to the listing. Leaflet's default marker icon is never used (its
    PNGs do not survive Vite's bundling), so there are no image markers at all.
  - The map **fits** all the homes (and the user, once located) with padding when it first
    draws and whenever the set of homes or the user's position changes, never on a selection, so
    picking a home keeps the user's own pan and zoom; a selection pans only when its marker is
    outside the view. The map container is focusable and keeps Leaflet's own keyboard panning
    and zooming; tiles carry the "© OpenStreetMap contributors" attribution. If Leaflet cannot
    draw, a hairline box says "Map could not be drawn" and the panel still works.
  - The **panel** starts with "Use my location", then "By fit" (or "Nearest first") over the
    homes as dense rows: rank, a small thumbnail, address and place, price, the fit badge and,
    once located, "3.2 mi". Each row is a button that selects its home on the map and opens
    it in place into a **mini view**, one at a time (`aria-expanded` / `aria-controls`): the
    photo carousel, the facts line, the fit badge and reason line, Status / Listed (and "From
    you" once located), a three-line description and an **Open home →** pill to the listing with
    the search kept. Clicking the open row's header again, or Escape inside it (focus returns to
    the header), closes it and clears the selection, which also closes the marker's popup.
    Selecting a marker opens its row; the opened row scrolls into view (instantly under
    `prefers-reduced-motion`). A closed row keeps its own small **Open home →** link, so the
    keyboard path to a listing never needs the map.
  - **Use my location** asks the browser only when clicked, for a coarse fix (no high accuracy,
    up to a minute old, 10 s timeout). While it waits the line reads "Finding you…" and the
    button stays enabled: some browsers never answer a dismissed permission prompt (the timeout
    only starts once access is granted), so another click asks again, and only the latest
    click's answer counts (none after Forget). Located, a cobalt **You are here** dot (its ring
    pulses, and holds still under reduced motion) joins the map, the map refits to include it,
    every row and popup shows the straight-line distance in miles (one decimal; under a tenth
    of a mile reads "0.1 mi"), the rows reorder nearest first and "Distances from your
    location" shows with a **Forget** button that undoes all of it. Declined reads "Location
    access was declined. Allow it in the browser to see distances."; a timeout or no fix reads
    "Your browser could not find your location.", which is also shown, with the button
    disabled, when the browser has no geolocation or the page is not a secure context. The map
    stays usable in every state. The position lives only in the search page's React state (see
    section 6).
  - The Map requests `page=1&pageSize=100` (the API's cap), ranked by fit, in one call; the URL
    keeps the List's `page` and `pageSize`, so switching back restores them, and over 100
    matches the header says "Showing the top 100 of N homes". The Map needs no budget: without
    one each home's fit is the API's recency-only score. If the Map's request fails right after
    a switch from the List, it plots the List page kept from the previous search and the header
    says how many and which ("Showing the 2 homes from your previous search, ranked 7–8 of 8");
    while its own request is still loading, nothing is plotted.
  - **Layout**: from 768 px the map is on the left (about 60 %) and the panel on the right,
    together `min(70vh, 760px)` tall, the panel scrolling on its own; on a phone the map is on
    top (55vh, at least 320 px) and the panel below it.
- **Mini fit field** (the detail page's "Why it fits"): this home plotted by price against the
  budget and by days listed, on a drawing whose geometry **is** the scoring model in
  `backend/app/scoring.py`, so the picture cannot disagree with the numbers:
  - **x** is price relative to the target budget, Δ = (price − budget) / budget, from −50 % to
    +50 % (the budget tolerance; beyond it the budget score is 0, so such a home sits on the
    edge with an outward arrow). The centre line is your budget.
  - **y** is days since listed, 0 at the top to 180 at the bottom (the recency window; older
    homes sit on the bottom edge). Days come from the response's `referenceDate`.
  - The **crosshair** is the target, (0, 0): priced at the budget, listed today.
  - **Fit zones** are the dashed contours where fit = 80 %, 60 % and 40 %. Since
    fit = 0.7·max(0, 1 − |Δ|/0.5) + 0.3·max(0, 1 − days/180) = 1 − 1.4·|Δ| − days/600 inside the
    window, the contour for fit *c* is the V `days = 600·(1 − c) − 840·|Δ|`, clipped to the
    plot (80 %: apex at 120 days, reaching the top at |Δ| = 14.3 %). A home inside a zone has
    at least that fit.
  - Without a budget only its age is drawn. Text pairings on the white plot, measured:
    ink-muted 6.7:1, cobalt-ink 6.9:1, signal-ink 5.6:1.
- **Results header, paging and footer**: the header is two rows. The first is "2 homes fit ·
  sorted by fit" (or "No homes fit these filters") with the range and page in small mono, and
  the Map | List toggle at the right; the Map keeps to that one row. In List a second row, under a hairline, holds the
  smaller Grid | Rows toggle on the left and the Sort and Per page selects (small mono labels,
  each select as wide as its chosen option) on the right. **Previous / Next** sit centred under
  the results, with arrows, only when there is more than one page; paging scrolls back to the
  top of the results, and a button with nowhere to go is a light outline rather than a filled
  pill. The footer reads "Listings from MLS_A and MLS_B · fit
  measured from Oct 25, 2026 (today, UTC)"; the date part appears once a response has.
- **Detail page**: "Back to your 2 homes" (or "Back to results" when the search on screen is
  not the one the link goes back to), the address as a large serif title, price in Geist, a
  mono facts strip with hairline cells, the photo carousel and map in hairline frames, and a
  "Why it fits" panel with the same fit badge and budget / recency bars.
- **Privacy note**: every page loads its fonts from fonts.googleapis.com, which sees the
  visitor's IP address and, through the stylesheet request, the page origin. Opening a
  listing also makes the browser fetch the map from openstreetmap.org, which sees the IP
  address and the listing's coordinates (they are in the embed URL) but no referrer
  (`referrerpolicy="no-referrer"`). Offline, or if openstreetmap.org is unreachable, the
  frame shows the browser's own error page instead of a map; the coordinates and the "Open
  larger map" link under it are plain text and always remain. The search page's Map fetches
  its tiles from tile.openstreetmap.org, which sees the IP address, the page's origin and which
  tiles were drawn, so the area being looked at. Once the user asks to be located the map
  refits to include them, so the tiles it then fetches show that server roughly which area
  they are in; the position itself is never sent anywhere.
- **Location map**: the detail page embeds OpenStreetMap's own embed page in a sandboxed,
  lazy-loaded `<iframe>` (street-level bounding box, marker on the listing; drag to pan,
  scroll or buttons to zoom). No library or API key on this page, and no tile-usage policy of
  our own to honour (the search page's Map is the one place Leaflet is used). The frame
  shimmers until the iframe loads, then fades in.
- **Photo carousels**: the detail page shows one large 4:3 (3:2 from 768 px) stage that slides
  between the listing's seven photos, with 44 px paper-filled arrows, a mono caption and
  "3 of 7" pill, a thumbnail strip that scrolls inside itself, ArrowLeft / ArrowRight / Home /
  End on the focused carousel, swipe, and a polite live announcement; the current photo and
  its neighbours load eagerly and slides beyond them are marked lazy, but the thumbnail strip
  uses the same full-size images, so the detail page fetches all seven photos (about 1.4 MB
  for A2) while each card fetches one. Result cards render only the current photo (so a page of
  12 cards requests 12 images; compact rows load one static thumbnail each), with 32 px arrows that appear on hover or focus (always
  visible on touch screens), seven dots and swipe. The card is an `<article>` whose address
  link is stretched over it and an empty, non-focusable link overlays the photo (so
  middle-click, the context menu and the URL preview work there too), and no button sits
  inside an `<a>`. The slide animation is off under `prefers-reduced-motion`.
- **Motion**: the carousel slide, the loading shimmer and the "You are here" ring, all off
  under `prefers-reduced-motion`; a selected marker's row scrolls into view smoothly, or
  instantly under that preference. Leaflet's own pan and zoom animations are left as Leaflet
  draws them.
- **Skeleton loading**: until the first results arrive, six placeholders in the shape of the
  chosen layout (cards or rows), or in the Map one hairline box the size of the map, with a slow
  left-to-right shimmer; a later search dims the homes on screen (the Map's panel) to 55 % instead. Photos shimmer the same way until loaded, then fade in over 200 ms.
