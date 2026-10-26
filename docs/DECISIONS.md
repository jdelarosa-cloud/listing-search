# Assumptions and trade-offs

[Back to the README](../README.md)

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
  the Privacy note in [DESIGN.md](DESIGN.md)). Browsers only offer geolocation on a secure context (HTTPS
  or `localhost`); elsewhere, or without the API, the control says the browser could not find
  the location and stays disabled.
- **No ESLint / formatter configured**, to keep the project small; types are checked with
  `tsc` and tests run under Vitest.
