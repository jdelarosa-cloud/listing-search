import type { SearchFormValues, SearchRequest } from "../api/types";
import { FILTER_FIELDS } from "../searchState";

interface EmptyResultsProps {
  /** The search that matched nothing. */
  request: SearchRequest;
  onSearch: (changes: Partial<SearchFormValues>) => void;
}

const NO_FILTERS: Partial<SearchFormValues> = Object.fromEntries(FILTER_FIELDS.map((field) => [field, ""]));

/** No matches: offers to loosen only the filters that are actually set. */
export function EmptyResults({ request, onSearch }: EmptyResultsProps) {
  const isSet = (field: keyof SearchFormValues) => request[field].trim() !== "";
  const actions: Array<[string, Partial<SearchFormValues>]> = [];
  if (isSet("city")) actions.push(["Clear city", { city: "" }]);
  if (isSet("minPrice") || isSet("maxPrice")) actions.push(["Widen price range", { minPrice: "", maxPrice: "" }]);
  if (isSet("keyword")) actions.push(["Clear keyword", { keyword: "" }]);
  actions.push(["Reset all filters", NO_FILTERS]);

  return (
    <div className="empty-state">
      <h2>{request.city.trim() === "" ? "No homes fit yet." : `No homes in ${request.city.trim()} fit yet.`}</h2>
      <p>Nothing listed right now fits all of the filters, so try loosening one.</p>
      <div className="empty-state__actions">
        {actions.map(([label, changes]) => (
          <button key={label} type="button" className="button button--outline" onClick={() => onSearch(changes)}>
            {label}
          </button>
        ))}
      </div>
    </div>
  );
}
