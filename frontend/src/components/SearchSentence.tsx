import { useLayoutEffect, useState } from "react";
import type { FocusEvent, FormEvent, ReactNode } from "react";

import type { SearchFormValues } from "../api/types";
import { formatMoneyText } from "../format";
import { useFloatingPlacement } from "../hooks/useFloatingPlacement";
import { describeFilter, type FilterField } from "../searchState";
import { AutoSizeInput } from "./AutoSizeInput";
import { LocationBlank } from "./LocationBlank";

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
  inputMode: "numeric" | "decimal" | "text";
  money?: boolean;
}

// Money blanks open the number pad (decimal). It has no "$", "k" or "m", so the blank draws a "$"
// while focused and a tray of k / m buttons (MoneySuffixTray) sets the suffix instead.
const BLANKS: Record<FilterField, BlankSpec> = {
  location: { name: "location", label: "Location", placeholder: "anywhere", inputMode: "text" },
  targetBudget: { name: "targetBudget", label: "Target budget (USD)", placeholder: "any budget", inputMode: "decimal", money: true },
  minBedrooms: { name: "minBedrooms", label: "Min bedrooms", placeholder: "any", inputMode: "numeric" },
  minPrice: { name: "minPrice", label: "Min price (USD)", placeholder: "no minimum", inputMode: "decimal", money: true },
  maxPrice: { name: "maxPrice", label: "Max price (USD)", placeholder: "no maximum", inputMode: "decimal", money: true },
  keyword: { name: "keyword", label: "Keyword in description", placeholder: "anything", inputMode: "text" },
};

export type MoneySuffix = "k" | "m";

// Linear on purpose: each optional part is tied to the token after it (no overlapping \s* runs), so a long run of
// spaces cannot be split several ways and backtracked. Groups: the number with any "$" before it, the k / m suffix.
const MONEY_TEXT = /^(\s*(?:\$\s*)?(?:\d[\d,]*(?:\.\d*)?|\.\d+))(?:\s*([km]))?\s*$/i;

/** Typed money text split into its number part and k / m suffix, or null when it is not a plain number a suffix can scale. */
function parseScalableMoney(value: string): { base: string; suffix: MoneySuffix | null } | null {
  const match = MONEY_TEXT.exec(value);
  if (!match) return null;
  return { base: match[1].trimEnd(), suffix: match[2] ? (match[2].toLowerCase() as MoneySuffix) : null };
}

/**
 * Sets, switches or removes the k / m suffix of typed money text: "60" + k is
 * "60k", "60k" + m is "60m", "60k" + k is "60". A typed "$" is kept. Text that
 * is not a plain number is returned unchanged.
 */
export function withMoneySuffix(value: string, suffix: MoneySuffix): string {
  const parsed = parseScalableMoney(value);
  if (!parsed) return value;
  return parsed.base + (parsed.suffix === suffix ? "" : suffix);
}

interface MoneySuffixTrayProps {
  value: string;
  onPick: (value: string) => void;
}

/**
 * The k / m buttons under a focused money blank. Pressing them must not move
 * focus off the input, or the phone's number pad would close.
 */
function MoneySuffixTray({ value, onPick }: MoneySuffixTrayProps) {
  const { ref: tray, alignRight, style, side } = useFloatingPlacement<HTMLSpanElement>([value]);
  const scalable = parseScalableMoney(value);
  const current = scalable?.suffix ?? null;
  const canScale = scalable !== null;

  // If the value changes (Back / Forward) so the focused button becomes disabled, give focus back to the input.
  useLayoutEffect(() => {
    const element = tray.current;
    if (canScale || !element || !element.contains(document.activeElement)) return;
    element.parentElement?.querySelector("input")?.focus();
  }, [canScale]);

  const buttons: { suffix: MoneySuffix; name: string }[] = [
    { suffix: "k", name: "Thousands (k)" },
    { suffix: "m", name: "Millions (m)" },
  ];
  return (
    <span
      className={alignRight ? "blank__tray blank__tray--right" : "blank__tray"}
      style={style}
      data-side={side}
      ref={tray}
      onPointerDown={(event) => event.preventDefault()}
      onMouseDown={(event) => event.preventDefault()}
    >
      {buttons.map(({ suffix, name }) => (
        <button
          key={suffix}
          type="button"
          className="blank__suffix"
          aria-label={name}
          aria-pressed={current === suffix}
          disabled={!canScale}
          onClick={() => onPick(withMoneySuffix(value, suffix))}
        >
          {suffix}
        </button>
      ))}
    </span>
  );
}

/** The search, written as a sentence whose blanks are the filters. */
export function SearchSentence({ values, errors, errorsId, onChange, onSubmit, onReset, onClear }: SearchSentenceProps) {
  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    onSubmit();
  }

  const [trayFor, setTrayFor] = useState<FilterField | null>(null);

  function blank(name: FilterField): ReactNode {
    const spec = BLANKS[name];
    const value = values[name];
    const invalid = errors[name] !== undefined;
    const filled = value.trim() !== "";
    const inputProps = {
      id: name,
      name,
      type: "text",
      inputMode: spec.inputMode,
      "aria-label": spec.label,
      "aria-invalid": invalid ? (true as const) : undefined,
      "aria-describedby": invalid ? errorsId : undefined,
      autoComplete: "off",
      value,
      placeholder: spec.placeholder,
    };
    return (
      <span
        className="blank"
        data-invalid={invalid ? "true" : undefined}
        onFocus={spec.money ? () => setTrayFor(name) : undefined}
        onBlur={
          spec.money
            ? (event: FocusEvent<HTMLElement>) => {
                if (!event.currentTarget.contains(event.relatedTarget)) setTrayFor((open) => (open === name ? null : open));
              }
            : undefined
        }
      >
        {name === "location" ? (
          <LocationBlank {...inputProps} onChange={(next) => onChange({ ...values, [name]: next })} />
        ) : (
          <AutoSizeInput
            {...inputProps}
            display={spec.money ? formatMoneyText(value) : undefined}
            prefix={spec.money ? "$" : undefined}
            onChange={(event) => onChange({ ...values, [name]: event.target.value })}
          />
        )}
        {spec.money && trayFor === name && <MoneySuffixTray value={value} onPick={(next) => onChange({ ...values, [name]: next })} />}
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
        Show me homes in {blank("location")} around {blank("targetBudget")} <span className="sentence__unit">with {blank("minBedrooms")}+ bedrooms.</span>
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
