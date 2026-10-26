# Listing Search Service

A small full-stack property-listing search: a **Python + FastAPI** API over the sample
`sample_listings.json` (held in memory, no database) and a **React + TypeScript** UI that
filters listings, ranks them by relevance (budget closeness + recency), pages through the
results and opens a detail page per listing.

More detail: [API reference](docs/API.md) · [Assumptions and trade-offs](docs/DECISIONS.md) ·
[Testing](docs/TESTING.md) · [UI design](docs/DESIGN.md) · [Every file](docs/LAYOUT.md)

## Prerequisites

| Tool   | Version                         | Notes                                   |
| ------ | ------------------------------- | --------------------------------------- |
| Python | 3.11 or newer (built on 3.14.2) | `python --version`                      |
| Node   | 20 or newer (built on 24.13.0)  | `node --version`; npm 10+ comes with it |

No database, Docker, API keys or other services are needed.

## Run it

Two terminals. The UI dev server proxies `/api/*` to the API, so there is nothing to configure.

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

Try http://127.0.0.1:8000/api/listings?location=Springfield&targetBudget=500000
(interactive docs at http://127.0.0.1:8000/docs).

**Terminal 2: UI on http://localhost:5173**

```bash
cd frontend
npm ci
npm run dev
```

Open http://localhost:5173. Fill in the blanks of the sentence at the top ("Show me homes in
... around ... with ... bedrooms, priced from ... to ..., mentioning ...") and press **Find
homes**. Click a row to open that listing; **Back** returns to the same search and page. The
search lives in the URL, so it can be bookmarked and browser Back / Forward work.

## Test it

```bash
cd backend
pytest               # 612 tests
```

```bash
cd frontend
npm test             # 628 tests
npm run typecheck
npm run build
```

The edge cases (no matches, tied scores, invalid filter values, pagination
boundaries) each have named tests; [docs/TESTING.md](docs/TESTING.md) maps them and lists what
every suite covers.

## API at a glance

`GET /api/listings` — search. Full contract in [docs/API.md](docs/API.md).

| Parameter                   | Default | Rule                                                                  |
| --------------------------- | ------- | --------------------------------------------------------------------- |
| `minPrice`, `maxPrice`      | none    | plain decimal >= 0, inclusive; `minPrice` must not exceed `maxPrice`  |
| `minBedrooms`               | none    | whole number >= 0, inclusive                                          |
| `city`                      | none    | exact match after trimming, case-insensitive                          |
| `location`                  | none    | free text naming places (city, ZIP, county, ...); what the UI sends  |
| `keyword`                   | none    | case-insensitive substring of `description`                           |
| `targetBudget`              | none    | plain decimal > 0; used for scoring only, never filters               |
| `page`, `pageSize`          | 1, 10   | whole numbers >= 1; `pageSize` at most 100                            |
| `sort`                      | `fit`   | `fit`, `price_asc`, `price_desc`, `newest`, `size_desc`, `price_per_sqft_asc` |

Also: `GET /api/listings/{source}/{id}` (one listing), `GET /api/places` (location
suggestions) and `GET /api/photos/{file}`.

**Invalid input is handled deliberately.** Every error, whatever its status, has one shape:
`{ "error", "message", "details": [{ "field", "message" }] }`.

| Input                                      | Response                                                                 |
| ------------------------------------------ | ------------------------------------------------------------------------ |
| `minPrice` greater than `maxPrice`         | 400: "minPrice (600,000) must not be greater than maxPrice (500,000)"    |
| `pageSize` of 0 or less, or over 100       | 400 naming `pageSize` (rejected, never silently clamped)                 |
| Not a plain number (`abc`, `1e5`, `nan`)   | 400 naming the field                                                     |
| Several bad values at once                 | one 400 listing every problem                                            |
| A city with no matches                     | 200 with `items: []`, `total: 0`: a valid search with an empty answer. The UI says so ("No homes in Atlantis fit yet.") and offers to clear the location or reset the filters |
| A `page` past the last page                | 200 with `items: []` and the real `total` / `totalPages`, so a client can tell it walked off the end |
| A bug                                      | 500 `internal_error`; the exception is logged, never returned            |

## Scoring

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

These are rows of the 8 homes of the sample data after de-duplication (see [docs/DECISIONS.md](docs/DECISIONS.md)): A2, A5 and A1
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
[docs/API.md](docs/API.md)); only the order changes, and the Map always stays ranked by fit.

With no `targetBudget` the same data ranks A5 (09-04), A4 (09-03), A2 (09-02), A3 (09-01)
first: purely newest-first.

## Key trade-offs

The full list, with the reasoning behind each, is in [docs/DECISIONS.md](docs/DECISIONS.md).

- **In-memory data, loaded once at startup.** Bad data (an unparseable date, a duplicate
  `source` + `id`) stops the server at startup instead of producing a wrong result later.
- **Filter, score and sort the whole set, then paginate.** O(n log n) per request, fine for
  in-memory data, and page N is always the N-th slice of one ordered list. A large dataset
  would move filtering and ranking to an indexed store.
- **One result per home across feeds.** Four homes appear in both feeds, so the 12 sample
  records are 8 homes. Records match when they come from different feeds, their normalized
  addresses are equal and they are within 100 m. The newest record is shown, and the
  difference from the older one is shown as a price change. That is an inference: there is no
  price-update timestamp.
- **Validation lives in one place, the backend.** Query values are parsed as raw strings and
  checked against a strict decimal pattern, so all problems come back together in one 400.
  The UI shows each error next to its blank rather than repeating the rules.
- **`city` is an exact, case-insensitive match.** Feeds can contain minor inconsistencies,
  but a fuzzy match would hide which records were matched. The richer free-text `location`
  filter (city, ZIP, county, state) is what the UI uses.
- **Keyword search is a plain substring match**, so "pet" also matches "carpet".
- **Every record is kept.** A listing stays searchable whatever its status; there is no status
  filter because none was needed (it would be one more predicate in `filtering.py`).
- **The UI survives slow and failed requests.** A new search aborts the previous one and late
  answers are ignored; a rejected or failed search keeps the last good results on screen and
  says so.
- **No ESLint or formatter**, to keep the project small; types are checked with `tsc`.

## Project layout

```
backend/
  app/
    main.py          app factory, CORS, one error shape for every status
    routes.py        HTTP layer: raw query params -> validation -> search -> JSON
    validation.py    every query rule, all errors reported at once
    search.py        filter -> score -> order -> paginate, over homes
    filtering.py     one predicate per filter
    scoring.py       budget and recency formulas, weights, tie-breaks
    pagination.py    slice a ranked list into a page
    dedup.py         cross-feed grouping of records into homes
    location.py      the free-text `location` filter; places.py: its suggestions
    repository.py    load and check the listings, photo manifest and place table
  tests/             one test module per module above, plus test_api.py (HTTP contract)
frontend/src/
  App.tsx            routes and the search page
  api/               API client and types (mirror the API contract)
  hooks/             useListingSearch (request lifecycle, stale-response guard) and others
  components/        search sentence, results (cards, rows, map), pagination, empty / loading states
  pages/             the listing detail page
data/                sample_listings.json (source data), photos.json + photos/, places.json
docs/                API, trade-offs, testing, design, every file
```

Every file is described in [docs/LAYOUT.md](docs/LAYOUT.md).

