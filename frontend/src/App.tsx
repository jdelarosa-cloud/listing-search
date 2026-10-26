import { useEffect, useMemo, useRef, useState } from "react";
import { Link, NavigationType, Route, Routes, useLocation, useNavigationType, useSearchParams } from "react-router-dom";

import type { SearchFormValues, SearchRequest, SortOption } from "./api/types";
import { EmptyResults, type SearchWithOptions } from "./components/EmptyResults";
import { MapView, type YourLocation } from "./components/MapView";
import { Pagination } from "./components/Pagination";
import { ResultsHeader, type ResultShape } from "./components/ResultsHeader";
import { ResultsIndex } from "./components/ResultsIndex";
import { MapSkeleton, ResultsSkeleton } from "./components/ResultsSkeleton";
import { SearchSentence } from "./components/SearchSentence";
import { formatDate, normalizeMoney, parsePositiveBudget } from "./format";
import { useListingSearch, type ListingSearchState, type SearchError } from "./hooks/useListingSearch";
import { ListingDetail } from "./pages/ListingDetail";
import {
  DEFAULT_SORT,
  DEFAULT_VIEW,
  describeFieldError,
  EMPTY_FORM,
  filterKey,
  formFromRequest,
  isMapRequest,
  type LayoutMode,
  layoutFromSearchParams,
  listPageFromMap,
  mapRequest,
  orderListings,
  type FilterField,
  requestFromSearchParams,
  searchParamsFromRequest,
  type ViewMode,
  viewFromSearchParams,
} from "./searchState";

// A failed search leaves the previous results on screen (see useListingSearch);
// say so, or the user may think the stale rows answer their new search.
const PREVIOUS_RESULTS_NOTE = "The results below are from your previous search.";

interface SearchNavigationState {
  keepForm?: boolean;
  /** Only the layout changed: the homes on screen are the same, so the page does not search again. */
  relayout?: boolean;
}

function groupFieldErrors(error: SearchError | null): Partial<Record<keyof SearchFormValues, string[]>> {
  if (error?.kind !== "validation") return {};
  const grouped: Partial<Record<keyof SearchFormValues, string[]>> = {};
  for (const detail of error.details) {
    const field = detail.field as keyof SearchFormValues;
    (grouped[field] ??= []).push(detail.message);
  }
  return grouped;
}

export function App() {
  // Owned above the routes so the results outlive a visit to a listing: on the
  // way back they are on screen at once while the search re-runs, and a
  // rejected search reached with browser Back still has them to fall back on.
  // The view they were shown in is the URL's, so it comes back with the URL.
  const listingSearch = useListingSearch();
  const { data, dataRequest } = listingSearch;
  const resultsOnScreen = data && dataRequest ? { filters: filterKey(dataRequest), total: data.total } : null;

  return (
    <>
      <header className="site-header">
        <div className="container site-header__inner">
          <Link to="/" className="brand">
            fitfield
          </Link>
        </div>
      </header>
      <Routes>
        <Route path="/" element={<SearchPage listingSearch={listingSearch} />} />
        <Route path="/listing/:source/:id" element={<ListingDetail resultsOnScreen={resultsOnScreen} />} />
        <Route path="*" element={<NotFound />} />
      </Routes>
    </>
  );
}

/** The search a URL runs: its query string without `layout`, which only changes how the same homes are laid out. */
function searchKey(params: URLSearchParams): string {
  const search = new URLSearchParams(params);
  search.delete("layout");
  // "60k" and "60000" are the same search.
  for (const name of ["targetBudget", "minPrice", "maxPrice"]) {
    const value = search.get(name);
    if (value !== null) search.set(name, normalizeMoney(value));
  }
  search.sort();
  return search.toString();
}

function SearchPage({ listingSearch }: { listingSearch: ListingSearchState }) {
  const [searchParams, setSearchParams] = useSearchParams();
  const location = useLocation();
  const navigationType = useNavigationType();
  // `form` is what the user is typing. The hook remembers which request
  // produced the results on screen (`dataRequest`), and pagination re-uses
  // that, so page 2 keeps page 1's filters even if a later search was rejected.
  // The view on screen is always the URL's, so browser Back / Forward across a view change switches at once.
  const view = viewFromSearchParams(searchParams);
  const layout = layoutFromSearchParams(searchParams);
  const urlRequest = requestFromSearchParams(searchParams);
  const [form, setForm] = useState<SearchFormValues>(() => formFromRequest(requestFromSearchParams(searchParams)));
  const { status, data, dataRequest, error, search } = listingSearch;
  // The user's position is theirs, not the search's: a new search and a switch of view keep it, leaving the page
  // drops it, and it never goes into the URL, a request or storage.
  const [yourLocation, setYourLocation] = useState<YourLocation>({ status: "idle" });
  // The scores used the budget as the API parsed it; the same plain-decimal text converts identically here.
  const targetBudget = parsePositiveBudget((dataRequest ?? requestFromSearchParams(searchParams)).targetBudget);

  // The search this page last ran, as its URL without the layout (see searchKey). It is forgotten on unmount:
  // StrictMode's rehearsed unmount aborts the search in flight, and the effect run after it must search again.
  const searchedKey = useRef<string | null>(null);
  useEffect(
    () => () => {
      searchedKey.current = null;
    },
    [],
  );

  // Every navigation to this page runs the search in the URL; location.key
  // changes even for an identical URL, so pressing Search twice searches twice.
  // Paging keeps the typed form (it pages the results on screen); Back/Forward resyncs it.
  // A Grid / Rows switch only lays the same homes out again, so it does not search, and neither does browser
  // Back / Forward across one: an entry that differs from the search last run only in `layout` keeps the
  // results and the typed form as they are.
  useEffect(() => {
    const request = requestFromSearchParams(searchParams);
    const state = location.state as SearchNavigationState | null;
    const key = searchKey(searchParams);
    if (navigationType !== NavigationType.Pop && state?.relayout === true) return;
    if (navigationType === NavigationType.Pop && key === searchedKey.current) return;
    searchedKey.current = key;
    const keepForm = navigationType !== NavigationType.Pop && state?.keepForm === true;
    if (!keepForm) setForm(formFromRequest(request));
    // The URL keeps the List view's paging; the Map view asks for every match in one page.
    search(viewFromSearchParams(searchParams) === "map" ? mapRequest(request) : request);
  }, [location.key]);

  // The view stays through every search; `nextView` overrides it: the toggle's choice, or the List for the actions
  // that start over.
  function go(request: SearchRequest, state?: SearchNavigationState, nextView: ViewMode = view) {
    const params = searchParamsFromRequest(request, nextView, layout);
    // Re-running the search already in the URL replaces its history entry
    // instead of stacking a duplicate.
    // Compared canonically, so a shorthand URL ("60k") is the same search as its plain form ("60000").
    const replace = params.toString() === searchParamsFromRequest(requestFromSearchParams(searchParams), view, layout).toString();
    setSearchParams(params, { replace, state });
  }

  function handleSubmit() {
    // Any new submission starts from page 1.
    go({ ...form, page: 1, sort: urlRequest.sort });
  }

  // The sentence's × buttons and the empty-state buttons edit the search on
  // screen, so the form follows them, and like Search they start again from page 1.
  // They keep the view, except "Reset all filters" (`startOver`): like Clear, it drops the view the URL named and
  // the new search opens in the List.
  function searchWith(changes: Partial<SearchFormValues>, { startOver = false }: SearchWithOptions = {}) {
    const merged: SearchRequest = { ...(listRequest ?? { ...form, page: 1, sort: urlRequest.sort }), ...changes, page: 1 };
    setForm(formFromRequest(merged));
    go(merged, undefined, startOver ? DEFAULT_VIEW : undefined);
  }

  function clearFilter(field: FilterField) {
    searchWith({ [field]: "" });
  }

  // Clear starts over: no filters, the default page size and sort, and no explicit view (the List).
  function handleReset() {
    setForm(EMPTY_FORM);
    go({ ...EMPTY_FORM, page: 1, sort: DEFAULT_SORT }, undefined, DEFAULT_VIEW);
  }

  function handlePageChange(page: number) {
    if (listRequest) go({ ...listRequest, page }, { keepForm: true });
  }

  // Previous / Next sit under the results, so paging from there brings the reader back to the top of them.
  const resultsRef = useRef<HTMLElement>(null);
  function handlePageStep(page: number) {
    handlePageChange(page);
    const calm = typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    resultsRef.current?.scrollIntoView?.({ block: "start", behavior: calm ? "auto" : "smooth" });
  }

  // Switching view re-views the results on screen: same filters, the URL's List paging, the typed form untouched.
  function handleViewChange(next: ViewMode) {
    if (!listRequest || next === view) return;
    go(listRequest, { keepForm: true }, next);
  }

  // Another order is a re-view like paging: page 1 of the same filters, the typed form untouched.
  function handleSortChange(sort: SortOption) {
    if (listRequest) go({ ...listRequest, sort, page: 1 }, { keepForm: true });
  }

  // The same homes laid out another way: only the URL changes, nothing is fetched.
  function handleLayoutChange(next: LayoutMode) {
    if (next === layout) return;
    const params = new URLSearchParams(searchParams);
    if (next === "grid") params.delete("layout");
    else params.set("layout", next);
    setSearchParams(params, { state: { keepForm: true, relayout: true } satisfies SearchNavigationState });
  }

  // Like paging, this re-pages the results on screen and leaves the typed form
  // alone, except for its page size, which the next Search must keep.
  function handlePageSizeChange(pageSize: string) {
    setForm({ ...form, pageSize });
    if (listRequest) go({ ...listRequest, pageSize, page: 1 }, { keepForm: true });
  }

  const busy = status === "loading";
  const fieldErrors = groupFieldErrors(error);
  const dataIsMap = dataRequest !== null && isMapRequest(dataRequest);
  // The request that produced a Map response is not a List request (page size 100 is no List option),
  // so List paging comes from the URL, which Map view leaves as the user had it.
  const listRequest: SearchRequest | null =
    dataRequest && dataIsMap ? { ...dataRequest, page: urlRequest.page, pageSize: urlRequest.pageSize, sort: urlRequest.sort } : dataRequest;
  const linkSearch = listRequest ? searchParamsFromRequest(listRequest, view, layout).toString() : "";
  // Just after a switch, and for good if the new view's own request fails, the response on screen has the
  // other view's shape. The List cuts its page out of a Map response (the same ranked homes, so the rows are
  // exact), or gets null when that page lies past the homes the response holds. The Map plots a List page
  // only once its own request has failed, and says how many homes that is; while it loads, no homes are plotted.
  const listPage = view !== "list" || !data ? null : dataIsMap && listRequest ? listPageFromMap(data, listRequest) : data;
  const mapPlotsListPage = view === "map" && data !== null && !dataIsMap && !busy;
  // A new array only when the response on screen changes, so the map does not redraw its markers every render.
  const mapListings = useMemo(
    () => (data === null ? [] : dataIsMap ? data.items : mapPlotsListPage ? orderListings(data.items, DEFAULT_SORT) : []),
    [data, dataIsMap, mapPlotsListPage],
  );
  // A kept List page in fit order is a stretch of the fit ranking; in any other order its homes are numbered among
  // themselves, as the header's note claims no ranks for them either.
  const mapFirstRank = mapPlotsListPage && data.sort === DEFAULT_SORT ? (data.page - 1) * data.pageSize + 1 : 1;
  const resultShape: ResultShape = view === "list" ? (listPage ? "view" : "other") : dataIsMap ? "view" : mapPlotsListPage ? "previous" : "other";
  // The alert's note promises results below; on the one path with none to show, it is left out.
  const previousOnScreen = data !== null && !(view === "list" && listPage === null);

  return (
    <>
      <main>
        <section className="container sentence-section" aria-labelledby="sentence-kicker">
          <h1 id="sentence-kicker" className="kicker">
            Find a home that fits
          </h1>
          <SearchSentence
            values={form}
            errors={fieldErrors}
            errorsId="search-errors"
            onChange={setForm}
            onSubmit={handleSubmit}
            onReset={handleReset}
            onClear={clearFilter}
          />

          {error?.kind === "validation" && (
            <div className="alert alert--error" role="alert" id="search-errors">
              <p>Please fix the following and search again:</p>
              <ul>
                {error.details.map((detail) => (
                  <li key={`${detail.field}:${detail.message}`}>{describeFieldError(detail)}</li>
                ))}
              </ul>
              {previousOnScreen && <p className="alert__note">{PREVIOUS_RESULTS_NOTE}</p>}
            </div>
          )}

          {error?.kind === "request" && (
            <div className="alert alert--error" role="alert">
              <p>{error.message}</p>
              {previousOnScreen && <p className="alert__note">{PREVIOUS_RESULTS_NOTE}</p>}
            </div>
          )}
        </section>

        <section className="container results-area" aria-label="Results" aria-live="polite" aria-busy={busy} ref={resultsRef}>
          {busy && <p className="status">Loading listings…</p>}

          {busy && !data && (view === "map" ? <MapSkeleton /> : <ResultsSkeleton layout={layout} />)}

          {data && dataRequest && (
            <>
              <ResultsHeader
                result={listPage ?? data}
                pageSize={form.pageSize}
                onPageSizeChange={handlePageSizeChange}
                sort={urlRequest.sort}
                onSortChange={handleSortChange}
                view={view}
                resultShape={resultShape}
                onViewChange={handleViewChange}
                layout={layout}
                onLayoutChange={handleLayoutChange}
              />
              {data.total === 0 ? (
                <EmptyResults request={dataRequest} onSearch={searchWith} />
              ) : view === "map" ? (
                // Until the Map's own response lands it has nothing of its own to plot: a List page is never passed
                // off as every match.
                resultShape === "other" ? (
                  <MapSkeleton />
                ) : (
                  <MapView
                    listings={mapListings}
                    firstRank={mapFirstRank}
                    linkSearch={linkSearch}
                    referenceDate={data.referenceDate}
                    targetBudget={targetBudget}
                    busy={busy}
                    location={yourLocation}
                    onLocationChange={setYourLocation}
                  />
                )
              ) : !listPage ? (
                // The page lies past the homes the Map response holds, so there is nothing exact to show.
                !busy && (
                  <div className="empty-state">
                    {/* From page 2 on, page 1 is the way back; on page 1 the only remedy is asking again. */}
                    <h2>
                      {listRequest && listRequest.page > 1
                        ? `Page ${listRequest.page} could not be loaded.`
                        : "These homes could not be loaded in this order."}
                    </h2>
                    <div className="empty-state__actions">
                      <button type="button" className="button button--outline" onClick={() => handlePageChange(1)}>
                        {listRequest && listRequest.page > 1 ? "Go to page 1" : "Try again"}
                      </button>
                    </div>
                  </div>
                )
              ) : listPage.items.length === 0 ? (
                <div className="empty-state">
                  <h2>This page is past the last page of results.</h2>
                  <div className="empty-state__actions">
                    <button type="button" className="button button--outline" onClick={() => handlePageChange(1)}>
                      Go to page 1
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  <ResultsIndex
                    // A new search resets the cards (their photo carousels start at the first photo).
                    key={linkSearch}
                    listings={listPage.items}
                    layout={layout}
                    firstRank={(listPage.page - 1) * listPage.pageSize + 1}
                    referenceDate={listPage.referenceDate}
                    targetBudget={targetBudget}
                    linkSearch={linkSearch}
                    busy={busy}
                  />
                  <Pagination result={listPage} busy={busy} onPageChange={handlePageStep} />
                </>
              )}
            </>
          )}
        </section>
      </main>

      <footer className="container site-footer">
        <p>Listings from MLS_A and MLS_B{data && ` · fit measured from ${formatDate(data.referenceDate)} (today, UTC)`}</p>
      </footer>
    </>
  );
}

function NotFound() {
  return (
    <main className="container detail-page">
      <section className="empty-state">
        <h1>Page not found</h1>
        <p>
          <Link to="/">Start a new search</Link>
        </p>
      </section>
    </main>
  );
}
