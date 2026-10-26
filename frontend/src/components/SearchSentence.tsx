import type { FormEvent, ReactNode } from "react";

import type { SearchFormValues } from "../api/types";
import { formatMoneyText } from "../format";
import { describeFilter, type FilterField } from "../searchState";
import { AutoSizeInput } from "./AutoSizeInput";

interface SearchSentenceProps {
  values: SearchFormValues;
  errors: Partial<Record<keyof SearchFormValues, string[]>>;
  /** Id of the element listing the API's messages, so an invalid blank can point at it. */
  errorsId: string;
  onChange: (values: SearchFormValues) => void;
  onSubmit: () => void;
  onReset: () => void;
  /** Clears one filter and searches again from page 1. */
  onClear: (field: FilterField) => void;
}

interface BlankSpec {
  name: FilterField;
  label: string;
  placeholder: string;
  inputMode: "decimal" | "numeric" | "text";
  money?: boolean;
}

// Money blanks use the text keyboard: a phone's decimal keypad has no k, m, $ or comma for "60k".
const BLANKS: Record<FilterField, BlankSpec> = {
  city: { name: "city", label: "City", placeholder: "anywhere", inputMode: "text" },
  targetBudget: { name: "targetBudget", label: "Target budget (USD)", placeholder: "any budget", inputMode: "text", money: true },
  minBedrooms: { name: "minBedrooms", label: "Min bedrooms", placeholder: "any", inputMode: "numeric" },
  minPrice: { name: "minPrice", label: "Min price (USD)", placeholder: "no minimum", inputMode: "text", money: true },
  maxPrice: { name: "maxPrice", label: "Max price (USD)", placeholder: "no maximum", inputMode: "text", money: true },
  keyword: { name: "keyword", label: "Keyword in description", placeholder: "anything", inputMode: "text" },
};

/** The search, written as a sentence whose blanks are the filters. */
export function SearchSentence({ values, errors, errorsId, onChange, onSubmit, onReset, onClear }: SearchSentenceProps) {
  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    onSubmit();
  }

  function blank(name: FilterField): ReactNode {
    const spec = BLANKS[name];
    const value = values[name];
    const invalid = errors[name] !== undefined;
    const filled = value.trim() !== "";
    return (
      <span className="blank" data-invalid={invalid ? "true" : undefined}>
        <AutoSizeInput
          id={name}
          name={name}
          type="text"
          inputMode={spec.inputMode}
          aria-label={spec.label}
          aria-invalid={invalid ? true : undefined}
          aria-describedby={invalid ? errorsId : undefined}
          autoComplete="off"
          value={value}
          placeholder={spec.placeholder}
          display={spec.money ? formatMoneyText(value) : undefined}
          onChange={(event) => onChange({ ...values, [name]: event.target.value })}
        />
        {filled && (
          <button
            type="button"
            className="blank__clear"
            aria-label={`Remove filter: ${describeFilter(name, value)}`}
            onClick={() => {
              onClear(name);
              // The × unmounts with the filter; keep the user's place on its blank.
              document.getElementById(name)?.focus();
            }}
          >
            <span aria-hidden="true">×</span>
          </button>
        )}
      </span>
    );
  }

  return (
    <form className="sentence-form" onSubmit={handleSubmit} aria-label="Search listings" noValidate>
      <p className="sentence sentence--lead">
        Show me homes in {blank("city")} around {blank("targetBudget")} <span className="sentence__unit">with {blank("minBedrooms")}+ bedrooms.</span>
      </p>
      <p className="sentence sentence--minor">
        <em>Priced from</em> {blank("minPrice")} <em>to</em> {blank("maxPrice")}, <em>mentioning</em> {blank("keyword")}.
      </p>
      {/* Find homes stays enabled while a request is in flight: a new submission
          supersedes the old one (see useListingSearch), so the user is never
          stuck waiting on a slow request they no longer want. */}
      <div className="sentence-actions">
        <button type="submit" className="button button--primary">
          Find homes
        </button>
        <button type="button" className="text-button" onClick={onReset}>
          Clear
        </button>
      </div>
    </form>
  );
}
