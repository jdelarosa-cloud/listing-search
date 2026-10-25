import type { ReactNode } from "react";

import type { SearchFormValues, SearchRequest, SearchResponse } from "../api/types";
import { formatMoneyText, plural } from "../format";
import { FILTER_FIELDS, PAGE_SIZE_OPTIONS } from "../searchState";

type FilterField = (typeof FILTER_FIELDS)[number];

const CHIP_LABELS: Array<[FilterField, (value: string) => string]> = [
  ["city", (value) => value],
  ["targetBudget", (value) => `Near ${formatMoneyText(value)}`],
  ["minPrice", (value) => `From ${formatMoneyText(value)}`],
  ["maxPrice", (value) => `Up to ${formatMoneyText(value)}`],
  ["minBedrooms", (value) => `${value}+ beds`],
  ["keyword", (value) => `“${value}”`],
];

interface ResultsHeaderProps {
  result: SearchResponse;
  /** The request that produced `result`: the header describes what is on screen, not what is typed. */
  request: SearchRequest;
  /**
   * The page size the user last asked for (the form's), not `request.pageSize`:
   * the select must show the new size while that page loads and if it fails.
   */
  pageSize: string;
  onSearch: (changes: Partial<SearchFormValues>) => void;
  onPageSizeChange: (pageSize: string) => void;
  /** The pagination controls, laid out alongside the page size. */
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

/** "4 homes in Springfield near $500,000"; "No homes in Nowhere". */
function describeResults(total: number, request: SearchRequest): string {
  const city = request.city.trim();
  const budget = request.targetBudget.trim();
  let sentence = total === 0 ? "No homes" : plural(total, "home", "homes");
  if (city !== "") sentence += ` in ${city}`;
  if (budget !== "") sentence += ` near ${formatMoneyText(budget)}`;
  return sentence;
}

export function ResultsHeader({ result, request, pageSize, onSearch, onPageSizeChange, children }: ResultsHeaderProps) {
  const chips = CHIP_LABELS.flatMap(([field, label]) => {
    const value = request[field].trim();
    return value === "" ? [] : [{ field, label: label(value) }];
  });

  return (
    <header className="results-header">
      <div className="results-header__summary">
        <h2 className="results-header__title">{describeResults(result.total, request)}</h2>
        <p className="results-header__range">
          {describeRange(result)} · Page {result.page} of {Math.max(result.totalPages, 1)}
        </p>
      </div>
      <div className="results-header__tools">
        {chips.length > 0 && (
          <ul className="filter-chips" aria-label="Active filters">
            {chips.map((chip) => (
              <li key={chip.field}>
                <button type="button" className="filter-chip" aria-label={`Remove filter: ${chip.label}`} onClick={() => onSearch({ [chip.field]: "" })}>
                  {chip.label}
                  <span className="filter-chip__remove" aria-hidden="true">
                    ×
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
        <div className="results-header__controls">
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
        </div>
      </div>
    </header>
  );
}
