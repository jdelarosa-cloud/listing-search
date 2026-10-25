import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, NavigationType, Route, Routes, useLocation, useNavigationType, useSearchParams } from "react-router-dom";

import type { SearchFormValues, SearchRequest, SortOption } from "./api/types";
import { EmptyResults, type SearchWithOptions } from "./components/EmptyResults";
import { FitField } from "./components/FitField";
import { Pagination } from "./components/Pagination";
import { ResultsHeader, type ResultShape } from "./components/ResultsHeader";
import { ResultsIndex } from "./components/ResultsIndex";
import { ResultsSkeleton } from "./components/ResultsSkeleton";
import { SearchSentence } from "./components/SearchSentence";
import { formatDate, parsePositiveBudget } from "./format";
import { useListingSearch, type ListingSearchState, type SearchError } from "./hooks/useListingSearch";
import { ListingDetail } from "./pages/ListingDetail";
import {
  DEFAULT_SORT,
  defaultView,
  EMPTY_FORM,
  explicitViewFromSearchParams,
  fieldRequest,
  filterKey,
  formFromRequest,
  isFieldRequest,
  type LayoutMode,
  layoutFromSearchParams,
  listPageFromField,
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
  // The view they were shown in comes back with them.
  const listingSearch = useListingSearch();
  const renderedView = useRenderedView(listingSearch);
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
        <Route path="/" element={<SearchPage listingSearch={listingSearch} renderedView={renderedView} />} />
        <Route path="/listing/:source/:id" element={<ListingDetail resultsOnScreen={resultsOnScreen} />} />
        <Route path="*" element={<NotFound />} />
      </Routes>
    </>
  );
}

/** Which view the search page renders once there are results. */
interface RenderedView {
  shown: ViewMode;
  /** The Field on screen just replaced a List because a budget first appeared: it opens with the crosshair pulse. */
  pulseOnArrival: boolean;
  /** An explicit change (the Field | List toggle): it takes effect at once. */
  show: (next: ViewMode) => void;
}

/** The search page's last URL: the view it named, if any, and the view it implies. */
interface SearchPageUrl {
  explicit: ViewMode | null;
  view: ViewMode;
}

/** The search a URL runs: its query string without `layout`, which only changes how the same homes are laid out. */
function searchKey(params: URLSearchParams): string {
  const search = new URLSearchParams(params);
  search.delete("layout");
  search.sort();
  return search.toString();
}

function searchPageUrl(search: string): SearchPageUrl {
  const params = new URLSearchParams(search);
  return { explicit: explicitViewFromSearchParams(params), view: viewFromSearchParams(params) };
}

/**
 * One rule decides which view is rendered. An explicit change takes effect at once: the Field | List toggle, or
 * browser Back / Forward onto an entry that names a different view than the one left, or drops it. An implicit one
 * (the URL's view changed only because the budget-derived default did) waits for a successful response to the new
 * search, so while it loads, and if it fails, the screen keeps the view and results it has. The URL never carries a
 * view just to hold the screen. Kept next to the search, above the routes, so a listing's page and browser Back
 * return to the view that was on screen rather than re-deriving it from the URL.
 */
function useRenderedView({ data, dataRequest }: ListingSearchState): RenderedView {
  const location = useLocation();
  const navigationType = useNavigationType();
  const onSearchPage = location.pathname === "/";
  // Unused until the first response, which sets it (until then the search page shows the URL's view).
  const [shown, setShown] = useState<ViewMode>("list");
  const [pulseOnArrival, setPulseOnArrival] = useState(false);
  // The response the view was last synced to, and the request that produced it.
  const [synced, setSynced] = useState({ data, request: dataRequest });
  // The location last rendered, and the search page's last URL (a listing's page leaves it as it was).
  const [seenKey, setSeenKey] = useState(location.key);
  const [lastSearch, setLastSearch] = useState<SearchPageUrl>(() => searchPageUrl(onSearchPage ? location.search : ""));

  // Both adjustments run during render, before anything is painted (React's pattern for state that follows a
  // changed value); each guard is false once its state has caught up, so neither can loop.
  let searchUrl = lastSearch;
  let shownNow = shown;
  if (location.key !== seenKey) {
    setSeenKey(location.key);
    // The pulse belongs to the render the budget landed in: a Field drawn again later (after a listing's page,
    // say) does not pulse again.
    setPulseOnArrival(false);
    if (onSearchPage) {
      searchUrl = searchPageUrl(location.search);
      setLastSearch(searchUrl);
      if (navigationType === NavigationType.Pop && searchUrl.explicit !== lastSearch.explicit) {
        shownNow = searchUrl.view;
        setShown(shownNow);
      }
    }
  }
  if (data !== synced.data) {
    // A new successful response (`data` changes only on success): the view becomes the one the search page's URL
    // implies. The crosshair pulses only when it opens the Field over a List whose results had no budget.
    setSynced({ data, request: dataRequest });
    setPulseOnArrival(synced.request !== null && parsePositiveBudget(synced.request.targetBudget) === null && shownNow === "list" && searchUrl.view === "field");
    setShown(searchUrl.view);
  }

  const show = useCallback((next: ViewMode) => {
    setShown(next);
    setPulseOnArrival(false);
  }, []);
  return { shown, pulseOnArrival, show };
}

function SearchPage({ listingSearch, renderedView }: { listingSearch: ListingSearchState; renderedView: RenderedView }) {
  const [searchParams, setSearchParams] = useSearchParams();
  const location = useLocation();
  const navigationType = useNavigationType();
  // `form` is what the user is typing. The hook remembers which request
  // produced the results on screen (`dataRequest`), and pagination re-uses
  // that, so page 2 keeps page 1's filters even if a later search was rejected.
  const urlView = viewFromSearchParams(searchParams);
  const layout = layoutFromSearchParams(searchParams);
  const urlRequest = requestFromSearchParams(searchParams);
  const [form, setForm] = useState<SearchFormValues>(() => formFromRequest(requestFromSearchParams(searchParams)));
  const { status, data, dataRequest, error, search } = listingSearch;
  // The rendered view follows the rule in useRenderedView; before the first results there is only the URL's.
  const { shown, pulseOnArrival, show } = renderedView;
  const view: ViewMode = data === null ? urlView : shown;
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
    // The URL keeps the List view's paging; the Field view asks for every match in one page.
    search(viewFromSearchParams(searchParams) === "field" ? fieldRequest(request) : request);
  }, [location.key]);

  // The view the URL names stays through every search ("explicit wins"); without one the new search's own default applies,
  // so adding a budget opens the Field and clearing it returns to the List (once that search succeeds). `nextView`
  // overrides both: the toggle's choice, or the new search's default for the actions that start over.
  function go(request: SearchRequest, state?: SearchNavigationState, nextView?: ViewMode) {
    const resolved = nextView ?? explicitViewFromSearchParams(searchParams) ?? defaultView(request.targetBudget);
    const params = searchParamsFromRequest(request, resolved, layout);
    // Re-running the search already in the URL replaces its history entry
    // instead of stacking a duplicate.
    const replace = params.toString() === searchParams.toString();
    setSearchParams(params, { replace, state });
  }

  function handleSubmit() {
    // Any new submission starts from page 1.
    go({ ...form, page: 1, sort: urlRequest.sort });
  }

  // The sentence's × buttons and the empty-state buttons edit the search on
  // screen, so the form follows them, and like Search they start again from page 1.
  // They keep an explicit view, except "Reset all filters" (`startOver`): like Clear, it drops the view the URL
  // named and the new search opens in its own default.
  function searchWith(changes: Partial<SearchFormValues>, { startOver = false }: SearchWithOptions = {}) {
    const merged: SearchRequest = { ...(listRequest ?? { ...form, page: 1, sort: urlRequest.sort }), ...changes, page: 1 };
    setForm(formFromRequest(merged));
    go(merged, undefined, startOver ? defaultView(merged.targetBudget) : undefined);
  }

  // The Field's budget prompt is a re-filter, like the sentence's own blank it fills in.
  function setBudget(targetBudget: string) {
    searchWith({ targetBudget });
  }

  function clearFilter(field: FilterField) {
    searchWith({ [field]: "" });
  }

  // Clear starts over: no filters, the default page size and sort, and no explicit view (the List, the empty search's default).
  function handleReset() {
    const request: SearchRequest = { ...EMPTY_FORM, page: 1, sort: DEFAULT_SORT };
    setForm(EMPTY_FORM);
    go(request, undefined, defaultView(request.targetBudget));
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
    show(next);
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
  const dataIsField = dataRequest !== null && isFieldRequest(dataRequest);
  // The request that produced a Field response is not a List request (page size 100 is no List option),
  // so List paging comes from the URL, which Field view leaves as the user had it.
  const listRequest: SearchRequest | null =
    dataRequest && dataIsField ? { ...dataRequest, page: urlRequest.page, pageSize: urlRequest.pageSize, sort: urlRequest.sort } : dataRequest;
  const linkSearch = listRequest ? searchParamsFromRequest(listRequest, view, layout).toString() : "";
  // Just after a switch, and for good if the new view's own request fails, the response on screen has the
  // other view's shape. The List cuts its page out of a Field response (the same ranked homes, so the rows are
  // exact), or gets null when that page lies past the homes the response holds. The Field plots a List page
  // only once its own request has failed, and says how many homes that is; while it loads, the plot is empty.
  const listPage = view !== "list" || !data ? null : dataIsField && listRequest ? listPageFromField(data, listRequest) : data;
  const fieldPlotsListPage = view === "field" && data !== null && !dataIsField && !busy && targetBudget !== null;
  // A new array only when the response on screen changes, so the Field is not handed fresh listings every render.
  const fieldListings = useMemo(
    () => (data === null ? [] : dataIsField ? data.items : fieldPlotsListPage ? orderListings(data.items, DEFAULT_SORT) : []),
    [data, dataIsField, fieldPlotsListPage],
  );
  const resultShape: ResultShape =
    view === "list" ? (listPage ? "view" : "other") : dataIsField ? "view" : fieldPlotsListPage ? "previous" : "other";
  // The alert's note promises results below; on the one path with none to show, it is left out.
  // The Field without a budget shows its budget prompt, not homes, so there is nothing "below" to point at.
  const previousOnScreen = data !== null && !(view === "list" && listPage === null) && !(view === "field" && targetBudget === null);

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
                  <li key={`${detail.field}:${detail.message}`}>{detail.message}</li>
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

          {busy && !data && (view === "field" ? <FitField listings={[]} total={0} referenceDate="" budget={targetBudget} linkSearch="" busy onSetBudget={setBudget} /> : <ResultsSkeleton layout={layout} />)}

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
              ) : view === "field" ? (
                <FitField
                  listings={fieldListings}
                  total={data.total}
                  firstRank={fieldPlotsListPage ? (data.page - 1) * data.pageSize + 1 : null}
                  previousRanked={data.sort === DEFAULT_SORT}
                  referenceDate={data.referenceDate}
                  budget={targetBudget}
                  pulseOnMount={pulseOnArrival}
                  linkSearch={linkSearch}
                  busy={busy}
                  onSetBudget={setBudget}
                />
              ) : !listPage ? (
                // The page lies past the homes the Field response holds, so there is nothing exact to show.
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
