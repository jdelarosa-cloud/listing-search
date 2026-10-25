import type { ReactNode } from "react";

import type { SearchResponse } from "../api/types";
import { formatNumber } from "../format";
import { FIELD_PAGE_SIZE, PAGE_SIZE_OPTIONS, type ViewMode } from "../searchState";

interface ResultsHeaderProps {
  result: SearchResponse;
  /**
   * The page size the user last asked for (the form's), not the one that
   * produced `result`: the select must show the new size while that page
   * loads and if it fails.
   */
  pageSize: string;
  onPageSizeChange: (pageSize: string) => void;
  view: ViewMode;
  /** False while a response shaped for the other view is still on screen: its paging text would be wrong. */
  dataMatchesView: boolean;
  onViewChange: (view: ViewMode) => void;
  /** The pagination controls, laid out alongside the page size (List view only). */
  children?: ReactNode;
}

/** "Showing 1–10 of 25 results"; "0 of 4 results on this page" past the last page. */
function describeRange(result: SearchResponse): string {
  if (result.total === 0) return "0 results";
  if (result.items.length === 0) return `0 of ${result.total} results on this page`;
  const first = (result.page - 1) * result.pageSize + 1;
  const last = first + result.items.length - 1;
  return `Showing ${first}–${last} of ${result.total} results`;
}

/** "4 homes fit · sorted by fit"; "No homes fit these filters". */
function describeResults(total: number): string {
  if (total === 0) return "No homes fit these filters";
  return `${formatNumber(total)} ${total === 1 ? "home fits" : "homes fit"} · sorted by fit`;
}

/** The Field view plots one page of up to 100; say so when more homes matched. */
function describeFieldRange(result: SearchResponse): string | null {
  const cap = Number(FIELD_PAGE_SIZE);
  return result.total > cap ? `Showing the top ${cap} of ${formatNumber(result.total)} homes` : null;
}

export function ResultsHeader({ result, pageSize, onPageSizeChange, view, dataMatchesView, onViewChange, children }: ResultsHeaderProps) {
  const fieldRange = view === "field" && dataMatchesView ? describeFieldRange(result) : null;
  return (
    <header className="results-header">
      <div className="results-header__summary">
        <h2 className="results-header__title">{describeResults(result.total)}</h2>
        {view === "list" && dataMatchesView && (
          <p className="results-header__range">
            {describeRange(result)} · Page {result.page} of {Math.max(result.totalPages, 1)}
          </p>
        )}
        {fieldRange && <p className="results-header__range">{fieldRange}</p>}
      </div>
      <div className="results-header__controls">
        <div className="view-toggle" role="group" aria-label="View">
          {(["field", "list"] as const).map((option) => (
            <button key={option} type="button" className="view-toggle__option" aria-pressed={view === option} onClick={() => onViewChange(option)}>
              {option === "field" ? "Field" : "List"}
            </button>
          ))}
        </div>
        {view === "list" && (
          <>
            <div className="page-size">
              <label htmlFor="pageSize">Per page</label>
              <select id="pageSize" name="pageSize" value={pageSize} onChange={(event) => onPageSizeChange(event.target.value)}>
                {PAGE_SIZE_OPTIONS.map((option) => (
                  <option key={option} value={option}>
                    {option}
                  </option>
                ))}
              </select>
            </div>
            {children}
          </>
        )}
      </div>
    </header>
  );
}
