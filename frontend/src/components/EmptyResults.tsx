import type { SearchFormValues, SearchRequest } from "../api/types";
import { FILTER_FIELDS } from "../searchState";

export interface SearchWithOptions {
  /** Start over: drop the view the URL names, so the new search opens in its own default view. */
  startOver?: boolean;
}

interface EmptyResultsProps {
  /** The search that matched nothing. */
  request: SearchRequest;
  onSearch: (changes: Partial<SearchFormValues>, options?: SearchWithOptions) => void;
}

const NO_FILTERS: Partial<SearchFormValues> = Object.fromEntries(FILTER_FIELDS.map((field) => [field, ""]));

/** No matches: offers to loosen only the filters that are actually set, or to reset them all and start over. */
export function EmptyResults({ request, onSearch }: EmptyResultsProps) {
  const isSet = (field: keyof SearchFormValues) => request[field].trim() !== "";
  const actions: Array<[string, Partial<SearchFormValues>, SearchWithOptions?]> = [];
  if (isSet("location")) actions.push(["Clear location", { location: "" }]);
  if (isSet("minPrice") || isSet("maxPrice")) actions.push(["Widen price range", { minPrice: "", maxPrice: "" }]);
  if (isSet("keyword")) actions.push(["Clear keyword", { keyword: "" }]);
  actions.push(["Reset all filters", NO_FILTERS, { startOver: true }]);

  return (
    <div className="empty-state">
      <h2>{request.location.trim() === "" ? "No homes fit yet." : `No homes in ${request.location.trim()} fit yet.`}</h2>
      <p>Nothing listed right now fits all of the filters, so try loosening one.</p>
      <div className="empty-state__actions">
        {actions.map(([label, changes, options]) => (
          <button key={label} type="button" className="button button--outline" onClick={() => onSearch(changes, options)}>
            {label}
          </button>
        ))}
      </div>
    </div>
  );
}
