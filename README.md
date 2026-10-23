# Listing Search Service

A small full-stack property-listing search: a **Python + FastAPI** API over the sample
`sample_listings.json` (held in memory, no database) and a **React + TypeScript** UI that
filters listings, ranks them by relevance (budget closeness + recency) and pages through
the results.

Contents

1. [Prerequisites](#1-prerequisites)
2. [Run it](#2-run-it)
3. [Test it](#3-test-it)
4. [API](#4-api)
5. [Scoring](#5-scoring)
6. [Assumptions and trade-offs](#6-assumptions-and-trade-offs)
8. [Project layout](#8-project-layout)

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

Try it: http://127.0.0.1:8000/api/listings?city=Springfield&targetBudget=500000
(interactive docs at http://127.0.0.1:8000/docs).

**Terminal 2: UI on http://localhost:5173**

```bash
cd frontend
npm ci
npm run dev
```

Open http://localhost:5173. The page loads all listings on start; enter filters and press
**Search**, or **Reset** to clear them.

## 3. Test it

Backend (139 tests: repository, validation, filtering, scoring, pagination, search
pipeline, HTTP contract):

```bash
cd backend
pytest
```

Frontend (21 tests: API client, rendering, filter submission, pagination, validation
error, network error, results kept through errors, no-results, loading, stale-response
guard, reset), plus type
checking and a production build:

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
| `city`         | string  | none    | trimmed; exact match, case-insensitive                           |
| `keyword`      | string  | none    | trimmed; case-insensitive substring of `description`             |
| `targetBudget` | number  | none    | plain decimal, > 0; used for scoring only, never filters         |
| `page`         | integer | `1`     | whole number >= 1                                                |
| `pageSize`     | integer | `10`    | whole number from 1 to **100** (the cap)                         |

Blank or whitespace-only values are treated as "not supplied" (no filter).

A **number** is a plain ASCII decimal: optional sign, digits, optional decimal point
(`450000`, `12.5`, `.5`, `-0`). Exponents (`1e5`), digit separators (`4_00_000`, `1,000`),
hex and non-ASCII digits are all rejected with a 400, even though Python's `float()` would
quietly accept several of them. An **integer** is the same without the decimal point.

**Pipeline:** filter the whole dataset, score **every** match, sort the whole matching set,
then slice the requested page. Page N is therefore always the N-th slice of one globally
ranked list.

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
      "relevanceScore": 0.845,
      "scoreBreakdown": { "budget": 0.9, "recency": 0.7166666666666667 }
    }
  ],
  "total": 4,
  "page": 1,
  "pageSize": 10,
  "totalPages": 1,
  "referenceDate": "2026-10-23"
}
```

- `key` is `source:id`. `id` is only unique within a feed, so `source` + `id` is the
  record identity (and the React row key).
- `relevanceScore` is **unrounded**; the UI rounds to 3 decimals for display.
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
    { "field": "minPrice", "message": "minPrice (500,000) must not be greater than maxPrice (100,000)" },
    { "field": "pageSize", "message": "pageSize must be 1 or greater" }
  ]
}
```

**Every error has that same shape**, whatever its status, so a client needs one parser:
`error` is a stable machine-readable code, `message` is for humans, and `details` is a
(possibly empty) list of `{ field, message }`.

| Status | `error`              | When                                                  |
| ------ | -------------------- | ----------------------------------------------------- |
| 400    | `validation_error`   | bad query parameters; `details` names each field      |
| 404    | `not_found`          | unknown path                                          |
| 405    | `method_not_allowed` | e.g. `POST /api/listings` (`Allow` header is set)     |
| 500    | `internal_error`     | a bug; the exception text is logged, never returned   |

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
  the returned `relevanceScore` is the raw value and the UI rounds to 3 decimals for display.

**Worked examples** (sample data, `referenceDate` 2026-10-23, `targetBudget=500000`)

| Listing     | Price    | Listed (age) | budget | recency | **score** |
| ----------- | -------- | ------------ | ------ | ------- | --------- |
| MLS_A:A2    | 525,000  | 09-02 (51 d) | 0.900  | 0.717   | **0.845** |
| MLS_A:A5    | 470,000  | 09-04 (49 d) | 0.880  | 0.728   | **0.834** |
| MLS_B:B8    | 527,500  | 08-30 (54 d) | 0.890  | 0.700   | **0.833** |
| MLS_A:A1    | 450,000  | 08-29 (55 d) | 0.800  | 0.694   | **0.768** |
| MLS_A:A4    | 610,000  | 09-03 (50 d) | 0.560  | 0.722   | **0.609** |

A2 beats B8 although B8 is slightly closer in price? No: A2 is $25k off (budget 0.90) and
B8 is $27.5k off (0.89), and A2 is 3 days newer, so it wins on both. A4 is the newest of
the five but 22 % over budget, so it lands last: budget dominates, recency separates
near-equals.

With no `targetBudget` the same data ranks A5 (09-04), A4 (09-03), A2 (09-02), A3 (09-01)
first: purely newest-first.

## 6. Assumptions and trade-offs

- **In-memory dataset, loaded once at startup.** The file is read via
  `LISTINGS_DATA_PATH` (defaults to `data/sample_listings.json`). Bad data (unparseable
  date, duplicate `source`+`id`) fails fast at startup instead of surfacing as a wrong
  search result later.
- **Every supplied record is kept.** Pending listings and the near-duplicate pairs across
  MLS_A / MLS_B are all returned. No status filter and no de-duplication, because no
  requirement asks for either; both are easy to add as another predicate in
  `filtering.py` if asked.
- **Validation lives in one place, the backend.** The UI uses plain text inputs and shows
  the API's messages next to the fields. That means every rule is tested once, at the API
  contract, and the UI can never disagree with the server. The cost: the browser does not
  stop you typing "abc" into a price box, you find out on Search.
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
- **City is an exact, case-insensitive match after trimming.** Feeds can contain minor
  inconsistencies; a fuzzy match would hide which records were actually matched, so it
  was left out until there is a concrete rule to implement.
- **Stale responses:** the UI aborts the previous request when a new one starts and ignores
  any late result from an older request (`useListingSearch`). Search stays enabled while
  loading for the same reason: a new search supersedes a slow one.
- **A failed search never discards results.** The hook keeps the last successful response
  (and the request that produced it) through a 400 or a network error, so a typo in one
  field does not blank the page; the error alert says the table is from the previous search,
  and Previous/Next page through *that* search, not the rejected one.
- **No ESLint / formatter configured**, to keep the project small; types are checked with
  `tsc` and tests run under Vitest.

## 8. Project layout

```
backend/
  app/
    main.py         app factory (create_app), CORS, 400 handler; `uvicorn app.main:app`
    routes.py       GET /api/listings: raw params -> validation -> search -> JSON
    validation.py   parse_search_query: defaults, limits, all errors at once
    filtering.py    one predicate per filter, applied together
    scoring.py      budget/recency formulas, weights, rank order
    pagination.py   slice a ranked list into a Page
    search.py       filter -> score -> rank -> paginate
    repository.py   load the JSON file; enforce source+id uniqueness
    models.py       Listing dataclass
  tests/            one test module per module above, plus test_api.py (HTTP contract)
  requirements.txt / requirements-dev.txt   pinned dependencies
frontend/
  src/
    App.tsx                     form state, submit / reset / page changes, error alerts
    hooks/useListingSearch.ts   request lifecycle, abort + stale-response guard, last good result
    api/listingsClient.ts       query-string building, fetch, error mapping
    api/types.ts                request/response types (mirror the API contract)
    components/SearchForm.tsx   labelled inputs, Search / Reset
    components/ResultsTable.tsx address, price, bedrooms, score (rounded here only)
    components/Pagination.tsx   count, "Page x of y", Previous / Next
  package.json / package-lock.json
data/sample_listings.json       the supplied dataset (unchanged)
```

