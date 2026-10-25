import { useEffect, useState } from "react";
import { Link, NavigationType, Route, Routes, useLocation, useNavigationType, useSearchParams } from "react-router-dom";

import type { SearchFormValues, SearchRequest } from "./api/types";
import { EmptyResults } from "./components/EmptyResults";
import { Hero } from "./components/Hero";
import { Pagination } from "./components/Pagination";
import { ResultsGrid } from "./components/ResultsGrid";
import { ResultsHeader } from "./components/ResultsHeader";
import { ResultsSkeleton } from "./components/ResultsSkeleton";
import { SearchForm } from "./components/SearchForm";
import { formatDate } from "./format";
import { useListingSearch, type ListingSearchState, type SearchError } from "./hooks/useListingSearch";
import { ListingDetail } from "./pages/ListingDetail";
import { EMPTY_FORM, formFromRequest, requestFromSearchParams, searchParamsFromRequest } from "./searchState";

// A failed search leaves the previous results on screen (see useListingSearch);
// say so, or the user may think the stale cards answer their new search.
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

  return (
    <>
      <header className="site-header">
        <div className="container site-header__inner">
          <Link to="/" className="brand">
            Listing Search
          </Link>
        </div>
      </header>
      <Routes>
        <Route path="/" element={<SearchPage listingSearch={listingSearch} />} />
        <Route path="/listing/:source/:id" element={<ListingDetail />} />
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

  // Chips and the empty-state buttons edit the search on screen, so the form
  // follows them, and like Search they start again from page 1.
  function searchWith(changes: Partial<SearchFormValues>) {
    const merged: SearchRequest = { ...(dataRequest ?? { ...form, page: 1 }), ...changes, page: 1 };
    setForm(formFromRequest(merged));
    go(merged);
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

  return (
    <main>
      <Hero />

      <div className="container search-panel">
        <SearchForm values={form} errors={fieldErrors} onChange={setForm} onSubmit={handleSubmit} onReset={handleReset} />
      </div>

      <section className="container results-area" aria-label="Results" aria-live="polite" aria-busy={busy}>
        {error?.kind === "validation" && (
          <div className="alert alert--error" role="alert">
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

        {busy && <p className="status">Loading listings…</p>}

        {busy && !data && <ResultsSkeleton />}

        {data && dataRequest && (
          <>
            <ResultsHeader result={data} request={dataRequest} pageSize={form.pageSize} onSearch={searchWith} onPageSizeChange={handlePageSizeChange}>
              <Pagination result={data} busy={busy} onPageChange={handlePageChange} />
            </ResultsHeader>
            {data.total === 0 ? (
              <EmptyResults request={dataRequest} onSearch={searchWith} />
            ) : data.items.length === 0 ? (
              <div className="empty-state">
                <p>This page is past the last page of results.</p>
                <div className="empty-state__actions">
                  <button type="button" className="button button--primary button--compact" onClick={() => handlePageChange(1)}>
                    Go to page 1
                  </button>
                </div>
              </div>
            ) : (
              // Keyed by the search so each new set of results plays the fade-up once.
              <ResultsGrid key={linkSearch} listings={data.items} linkSearch={linkSearch} busy={busy} />
            )}
            <p className="results__footnote">Recency is measured from {formatDate(data.referenceDate)} (today, UTC).</p>
          </>
        )}
      </section>
    </main>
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
