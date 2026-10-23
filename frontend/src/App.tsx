import { useEffect, useState } from "react";

import type { SearchFormValues, SearchRequest } from "./api/types";
import { Pagination } from "./components/Pagination";
import { ResultsTable } from "./components/ResultsTable";
import { SearchForm } from "./components/SearchForm";
import { useListingSearch, type SearchError } from "./hooks/useListingSearch";

export const EMPTY_FORM: SearchFormValues = {
  minPrice: "",
  maxPrice: "",
  minBedrooms: "",
  city: "",
  keyword: "",
  targetBudget: "",
  pageSize: "10",
};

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
  // `form` is what the user is typing; `submitted` is the last search actually
  // sent, which pagination re-uses so page 2 keeps page 1's filters.
  const [form, setForm] = useState<SearchFormValues>(EMPTY_FORM);
  const [submitted, setSubmitted] = useState<SearchRequest | null>(null);
  const { status, data, error, search } = useListingSearch();

  function runSearch(request: SearchRequest) {
    setSubmitted(request);
    search(request);
  }

  // Show everything on first load so the page is never empty for no reason.
  useEffect(() => {
    runSearch({ ...EMPTY_FORM, page: 1 });
  }, []);

  function handleSubmit() {
    // Any new submission (changed filters or page size) starts from page 1.
    runSearch({ ...form, page: 1 });
  }

  function handleReset() {
    setForm(EMPTY_FORM);
    runSearch({ ...EMPTY_FORM, page: 1 });
  }

  function handlePageChange(page: number) {
    if (submitted) runSearch({ ...submitted, page });
  }

  const busy = status === "loading";
  const fieldErrors = groupFieldErrors(error);

  return (
    <main className="app">
      <header className="app__header">
        <h1>Listing Search</h1>
        <p>Filter listings, then rank them by how close they are to your budget and how recently they were listed.</p>
      </header>

      <SearchForm values={form} errors={fieldErrors} onChange={setForm} onSubmit={handleSubmit} onReset={handleReset} />

      <section className="results-area" aria-label="Results" aria-live="polite" aria-busy={busy}>
        {error?.kind === "validation" && (
          <div className="alert alert--error" role="alert">
            <p>Please fix the following and search again:</p>
            <ul>
              {error.details.map((detail) => (
                <li key={`${detail.field}:${detail.message}`}>{detail.message}</li>
              ))}
            </ul>
          </div>
        )}

        {error?.kind === "request" && (
          <div className="alert alert--error" role="alert">
            <p>{error.message}</p>
          </div>
        )}

        {busy && <p className="status">Loading listings…</p>}

        {data && (
          <>
            <Pagination result={data} busy={busy} onPageChange={handlePageChange} />
            {data.total === 0 ? (
              <p className="status">No listings match these filters. Try widening the price range or clearing the city.</p>
            ) : data.items.length === 0 ? (
              <p className="status">This page is past the last page of results. Go back to see listings.</p>
            ) : (
              <ResultsTable listings={data.items} />
            )}
            <p className="results__footnote">Recency is measured from {data.referenceDate} (today, UTC).</p>
          </>
        )}
      </section>
    </main>
  );
}
