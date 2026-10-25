import { useEffect, useState } from "react";
import { Link, NavigationType, Route, Routes, useLocation, useNavigationType, useSearchParams } from "react-router-dom";

import type { SearchFormValues, SearchRequest } from "./api/types";
import { EmptyResults } from "./components/EmptyResults";
import { Pagination } from "./components/Pagination";
import { ResultsHeader } from "./components/ResultsHeader";
import { ResultsIndex } from "./components/ResultsIndex";
import { ResultsSkeleton } from "./components/ResultsSkeleton";
import { SearchSentence } from "./components/SearchSentence";
import { formatDate } from "./format";
import { useListingSearch, type ListingSearchState, type SearchError } from "./hooks/useListingSearch";
import { ListingDetail } from "./pages/ListingDetail";
import { EMPTY_FORM, formFromRequest, type FilterField, requestFromSearchParams, searchParamsFromRequest } from "./searchState";

// A failed search leaves the previous results on screen (see useListingSearch);
// say so, or the user may think the stale rows answer their new search.
const PREVIOUS_RESULTS_NOTE = "The results below are from your previous search.";

interface SearchNavigationState {
  keepForm?: boolean;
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
  const listingSearch = useListingSearch();
  const { data, dataRequest } = listingSearch;
  const resultsOnScreen = data && dataRequest ? { search: searchParamsFromRequest(dataRequest).toString(), total: data.total } : null;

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

function SearchPage({ listingSearch }: { listingSearch: ListingSearchState }) {
  const [searchParams, setSearchParams] = useSearchParams();
  const location = useLocation();
  const navigationType = useNavigationType();
  // `form` is what the user is typing. The hook remembers which request
  // produced the results on screen (`dataRequest`), and pagination re-uses
  // that, so page 2 keeps page 1's filters even if a later search was rejected.
  const [form, setForm] = useState<SearchFormValues>(() => formFromRequest(requestFromSearchParams(searchParams)));
  const { status, data, dataRequest, error, search } = listingSearch;

  // Every navigation to this page runs the search in the URL; location.key
  // changes even for an identical URL, so pressing Search twice searches twice.
  // Paging keeps the typed form (it pages the results on screen); Back/Forward resyncs it.
  useEffect(() => {
    const request = requestFromSearchParams(searchParams);
    const keepForm =
      navigationType !== NavigationType.Pop && (location.state as SearchNavigationState | null)?.keepForm === true;
    if (!keepForm) setForm(formFromRequest(request));
    search(request);
  }, [location.key]);

  function go(request: SearchRequest, state?: SearchNavigationState) {
    const params = searchParamsFromRequest(request);
    // Re-running the search already in the URL replaces its history entry
    // instead of stacking a duplicate.
    const replace = params.toString() === searchParams.toString();
    setSearchParams(params, { replace, state });
  }

  function handleSubmit() {
    // Any new submission starts from page 1.
    go({ ...form, page: 1 });
  }

  // The sentence's × buttons and the empty-state buttons edit the search on
  // screen, so the form follows them, and like Search they start again from page 1.
  function searchWith(changes: Partial<SearchFormValues>) {
    const merged: SearchRequest = { ...(dataRequest ?? { ...form, page: 1 }), ...changes, page: 1 };
    setForm(formFromRequest(merged));
    go(merged);
  }

  function clearFilter(field: FilterField) {
    searchWith({ [field]: "" });
  }

  function handleReset() {
    setForm(EMPTY_FORM);
    go({ ...EMPTY_FORM, page: 1 });
  }

  function handlePageChange(page: number) {
    if (dataRequest) go({ ...dataRequest, page }, { keepForm: true });
  }

  // Like paging, this re-pages the results on screen and leaves the typed form
  // alone, except for its page size, which the next Search must keep.
  function handlePageSizeChange(pageSize: string) {
    setForm({ ...form, pageSize });
    if (dataRequest) go({ ...dataRequest, pageSize, page: 1 }, { keepForm: true });
  }

  const busy = status === "loading";
  const fieldErrors = groupFieldErrors(error);
  const linkSearch = dataRequest ? searchParamsFromRequest(dataRequest).toString() : "";
  // The scores used the budget as the API parsed it; the same plain-decimal text converts identically here.
  const targetBudget = dataRequest && dataRequest.targetBudget.trim() !== "" && Number.isFinite(Number(dataRequest.targetBudget)) ? Number(dataRequest.targetBudget) : null;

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
              {data && <p className="alert__note">{PREVIOUS_RESULTS_NOTE}</p>}
            </div>
          )}

          {error?.kind === "request" && (
            <div className="alert alert--error" role="alert">
              <p>{error.message}</p>
              {data && <p className="alert__note">{PREVIOUS_RESULTS_NOTE}</p>}
            </div>
          )}
        </section>

        <section className="container results-area" aria-label="Results" aria-live="polite" aria-busy={busy}>
          {busy && <p className="status">Loading listings…</p>}

          {busy && !data && <ResultsSkeleton />}

          {data && dataRequest && (
            <>
              <ResultsHeader result={data} pageSize={form.pageSize} onPageSizeChange={handlePageSizeChange}>
                <Pagination result={data} busy={busy} onPageChange={handlePageChange} />
              </ResultsHeader>
              {data.total === 0 ? (
                <EmptyResults request={dataRequest} onSearch={searchWith} />
              ) : data.items.length === 0 ? (
                <div className="empty-state">
                  <h2>This page is past the last page of results.</h2>
                  <div className="empty-state__actions">
                    <button type="button" className="button button--outline" onClick={() => handlePageChange(1)}>
                      Go to page 1
                    </button>
                  </div>
                </div>
              ) : (
                <ResultsIndex
                  // A new search resets the rows (their photo carousels start at the first photo).
                  key={linkSearch}
                  listings={data.items}
                  firstRank={(data.page - 1) * data.pageSize + 1}
                  referenceDate={data.referenceDate}
                  targetBudget={targetBudget}
                  linkSearch={linkSearch}
                  busy={busy}
                />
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
