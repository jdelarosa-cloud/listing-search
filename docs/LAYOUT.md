# Project layout

[Back to the README](../README.md)

Every source file and what it holds.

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
docs/                           API reference, trade-offs, testing, UI design and this file
```
