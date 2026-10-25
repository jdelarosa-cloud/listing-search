import type { SearchResponse, SortOption } from "../api/types";
import { describePreviousHomes, formatNumber } from "../format";
import { describeSort, FIELD_PAGE_SIZE, PAGE_SIZE_OPTIONS, SORT_OPTIONS, type LayoutMode, type ViewMode } from "../searchState";

export type ResultShape = "view" | "other" | "previous";

interface ResultsHeaderProps {
  result: SearchResponse;
  /**
   * The page size the user last asked for (the form's), not the one that
   * produced `result`: the select must show the new size while that page
   * loads and if it fails.
   */
  pageSize: string;
  onPageSizeChange: (pageSize: string) => void;
  /** The order the user last asked for (the URL's), shown by the Sort select while that page loads and if it fails. */
  sort: SortOption;
  onSortChange: (sort: SortOption) => void;
  view: ViewMode;
  /**
   * How `result` relates to the view: "view" when it is shaped for it; "other" while a response shaped for the
   * other view is still on screen (its paging text would be wrong, so none shows); "previous" when the Field
   * plots the List page kept from the previous search because its own request failed.
   */
  resultShape: ResultShape;
  onViewChange: (view: ViewMode) => void;
  layout: LayoutMode;
  onLayoutChange: (layout: LayoutMode) => void;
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
function describeResults(total: number, sort: SortOption): string {
  if (total === 0) return "No homes fit these filters";
  return `${formatNumber(total)} ${total === 1 ? "home fits" : "homes fit"} · ${describeSort(sort)}`;
}

/** The Field view plots one page of up to 100; say so when more homes matched. */
function describeFieldRange(result: SearchResponse): string | null {
  const cap = Number(FIELD_PAGE_SIZE);
  return result.total > cap ? `Showing the top ${cap} of ${formatNumber(result.total)} homes` : null;
}

/**
 * Two rows: what is on screen and which view (Field | List), then, in List mode only, a quieter toolbar for how
 * it is laid out and ordered. Paging lives below the results (see App), where the reader finishes a page.
 */
export function ResultsHeader({ result, pageSize, onPageSizeChange, sort, onSortChange, view, resultShape, onViewChange, layout, onLayoutChange }: ResultsHeaderProps) {
  const fieldRange =
    view !== "field" || resultShape === "other"
      ? null
      : resultShape === "previous"
        ? describePreviousHomes(result.items.length, (result.page - 1) * result.pageSize + 1, result.total, result.sort === "fit")
        : describeFieldRange(result);
  return (
    <header className="results-header">
      <div className="results-header__top">
        <div className="results-header__summary">
          <h2 className="results-header__title">{describeResults(result.total, view === "field" ? "fit" : result.sort)}</h2>
          {view === "list" && resultShape === "view" && (
            <p className="results-header__range">
              {describeRange(result)} · Page {result.page} of {Math.max(result.totalPages, 1)}
            </p>
          )}
          {fieldRange && <p className="results-header__range">{fieldRange}</p>}
        </div>
        <div className="view-toggle" role="group" aria-label="View">
          {(["field", "list"] as const).map((option) => (
            <button key={option} type="button" className="view-toggle__option" aria-pressed={view === option} onClick={() => onViewChange(option)}>
              {option === "field" ? "Field" : "List"}
            </button>
          ))}
        </div>
      </div>
      {view === "list" && (
        <div className="results-toolbar">
          <div className="view-toggle view-toggle--small" role="group" aria-label="Layout">
            {(["grid", "rows"] as const).map((option) => (
              <button key={option} type="button" className="view-toggle__option" aria-pressed={layout === option} onClick={() => onLayoutChange(option)}>
                {option === "grid" ? "Grid" : "Rows"}
              </button>
            ))}
          </div>
          <div className="results-toolbar__selects">
            <div className="select-field">
              <label htmlFor="sort">Sort</label>
              <select id="sort" name="sort" value={sort} onChange={(event) => onSortChange(event.target.value as SortOption)}>
                {SORT_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="select-field">
              <label htmlFor="pageSize">Per page</label>
              <select id="pageSize" name="pageSize" value={pageSize} onChange={(event) => onPageSizeChange(event.target.value)}>
                {PAGE_SIZE_OPTIONS.map((option) => (
                  <option key={option} value={option}>
                    {option}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>
      )}
    </header>
  );
}
