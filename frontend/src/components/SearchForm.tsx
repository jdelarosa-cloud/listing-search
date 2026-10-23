import type { FormEvent } from "react";

import type { SearchFormValues } from "../api/types";
import { PAGE_SIZE_OPTIONS } from "../searchState";

interface SearchFormProps {
  values: SearchFormValues;
  errors: Partial<Record<keyof SearchFormValues, string[]>>;
  onChange: (values: SearchFormValues) => void;
  onSubmit: () => void;
  onReset: () => void;
}

interface FieldSpec {
  name: keyof SearchFormValues;
  label: string;
  inputMode: "decimal" | "numeric" | "text";
  placeholder?: string;
}

const FIELDS: FieldSpec[] = [
  { name: "city", label: "City", inputMode: "text", placeholder: "e.g. Springfield" },
  { name: "targetBudget", label: "Target budget (USD)", inputMode: "decimal", placeholder: "e.g. 500000" },
  { name: "minPrice", label: "Min price (USD)", inputMode: "decimal", placeholder: "e.g. 400000" },
  { name: "maxPrice", label: "Max price (USD)", inputMode: "decimal", placeholder: "e.g. 600000" },
  { name: "minBedrooms", label: "Min bedrooms", inputMode: "numeric", placeholder: "e.g. 3" },
  { name: "keyword", label: "Keyword in description", inputMode: "text", placeholder: "e.g. pets" },
];

export function SearchForm({ values, errors, onChange, onSubmit, onReset }: SearchFormProps) {
  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    onSubmit();
  }

  function update(name: keyof SearchFormValues, value: string) {
    onChange({ ...values, [name]: value });
  }

  return (
    <form className="search-form" onSubmit={handleSubmit} aria-label="Search listings" noValidate>
      <div className="search-form__grid">
        {FIELDS.map((field) => {
          const fieldErrors = errors[field.name];
          const errorId = `${field.name}-error`;
          return (
            <div className="field" key={field.name}>
              <label htmlFor={field.name}>{field.label}</label>
              <input
                id={field.name}
                name={field.name}
                type="text"
                inputMode={field.inputMode}
                placeholder={field.placeholder}
                value={values[field.name]}
                onChange={(event) => update(field.name, event.target.value)}
                aria-invalid={fieldErrors ? true : undefined}
                aria-describedby={fieldErrors ? errorId : undefined}
                autoComplete="off"
              />
              {fieldErrors && (
                <p className="field__error" id={errorId}>
                  {fieldErrors.join(" ")}
                </p>
              )}
            </div>
          );
        })}

        <div className="field">
          <label htmlFor="pageSize">Results per page</label>
          <select id="pageSize" name="pageSize" value={values.pageSize} onChange={(event) => update("pageSize", event.target.value)}>
            {PAGE_SIZE_OPTIONS.map((option) => (
              <option key={option} value={option}>
                {option}
              </option>
            ))}
          </select>
        </div>

        {/* Search stays enabled while a request is in flight: a new submission
            supersedes the old one (see useListingSearch), so the user is never
            stuck waiting on a slow request they no longer want. */}
        <div className="search-form__actions">
          <button type="submit" className="button button--primary">
            Search
          </button>
          <button type="button" className="button button--secondary" onClick={onReset}>
            Reset
          </button>
        </div>
      </div>
    </form>
  );
}
