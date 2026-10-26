# API reference

[Back to the README](../README.md)

## `GET /api/listings`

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

**Pipeline:** group the records into homes (once, at startup; see [de-duplication](DECISIONS.md)), filter the homes,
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
  current (newest) record. See "Cross-feed de-duplication" in [DECISIONS.md](DECISIONS.md).
- `relevanceScore` is **unrounded**; the UI shows it as a whole percent (see [Scoring](../README.md#scoring)).
- `totalPages = ceil(total / pageSize)`, so it is `0` when nothing matches.
- A valid filter that matches nothing is a **200 with `items: []`, `total: 0`**, not an error.
- A `page` past the last page is also a 200 with `items: []` but the real `total` and
  `totalPages`, so a client can tell it walked off the end. The UI disables **Next** on
  the last page, so it never requests one.
- `referenceDate` is the UTC date recency was measured from (see [Scoring](../README.md#scoring)).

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

## `location`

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

## `GET /api/places`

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

## `GET /api/listings/{source}/{id}`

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

## `GET /api/photos/{file}`

Serves any file in the photos directory by name (`data/photos` by default, `LISTINGS_PHOTOS_DIR`
to override). The manifest only decides which URLs appear in a listing's `photos`; it is not an
allow-list for this route. A name that is unknown, or that the file system rejects, is a 404
in the common error envelope.
