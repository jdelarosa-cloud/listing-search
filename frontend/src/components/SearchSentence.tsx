import { useLayoutEffect, useRef, useState } from "react";
import type { FocusEvent, FormEvent, ReactNode } from "react";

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
  inputMode: "numeric" | "decimal" | "text";
  money?: boolean;
}

// Money blanks open the number pad (decimal). It has no "$", "k" or "m", so the blank draws a "$"
// while focused and a tray of k / m buttons (MoneySuffixTray) sets the suffix instead.
const BLANKS: Record<FilterField, BlankSpec> = {
  city: { name: "city", label: "City", placeholder: "anywhere", inputMode: "text" },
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

const TRAY_EDGE_PX = 8;
/** The tray's 0.375rem margin from the blank (see .blank__tray). */
const TRAY_GAP_PX = 6;

/** "left" and "right" align the tray to that side of the blank; a number pins it that many px from the blank's left edge. */
type TrayPlacement = "left" | "right" | number;

interface MoneySuffixTrayProps {
  value: string;
  onPick: (value: string) => void;
}

/**
 * The k / m buttons under a focused money blank. Pressing them must not move
 * focus off the input, or the phone's number pad would close.
 */
function MoneySuffixTray({ value, onPick }: MoneySuffixTrayProps) {
  const tray = useRef<HTMLSpanElement>(null);
  const [placement, setPlacement] = useState<TrayPlacement>("left");
  const [side, setSide] = useState<"below" | "above">("below");
  const scalable = parseScalableMoney(value);
  const current = scalable?.suffix ?? null;
  const canScale = scalable !== null;

  // Horizontal: left-aligned to the blank if that fits the viewport, else right-aligned, else pinned to the viewport's
  // left margin. Vertical: below the blank unless that would cover the form's action row (the phone's decimal pad has no
  // return key, so "Find homes" is how it submits) or run past the visible viewport (the keyboard shrinks the visual
  // one), in which case above it. Re-evaluated when the blank is resized (the typed text changes its width and the
  // sentence's wrapping, after this effect has run), on window resize / rotation and as the visual viewport moves.
  useLayoutEffect(() => {
    const element = tray.current;
    const blank = element?.parentElement;
    if (!element || !blank) return;
    const place = () => {
      const viewport = document.documentElement.clientWidth || window.innerWidth;
      const blankRect = blank.getBoundingClientRect();
      const trayRect = element.getBoundingClientRect();
      const width = trayRect.width;
      if (blankRect.left + width <= viewport - TRAY_EDGE_PX) setPlacement("left");
      else if (blankRect.right - width >= TRAY_EDGE_PX) setPlacement("right");
      else setPlacement(TRAY_EDGE_PX - blankRect.left);

      const visual = window.visualViewport;
      let limit = visual ? visual.offsetTop + visual.height : window.innerHeight;
      const actions = blank.closest("form")?.querySelector(".sentence-actions")?.getBoundingClientRect();
      if (actions && (actions.width > 0 || actions.height > 0)) limit = Math.min(limit, actions.top);
      const trayBottomIfBelow = blankRect.bottom + TRAY_GAP_PX + trayRect.height;
      setSide(limit > 0 && trayBottomIfBelow > limit ? "above" : "below");
    };
    place();
    window.addEventListener("resize", place);
    const visual = window.visualViewport;
    visual?.addEventListener("resize", place);
    visual?.addEventListener("scroll", place);
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(place);
    observer?.observe(blank);
    return () => {
      window.removeEventListener("resize", place);
      visual?.removeEventListener("resize", place);
      visual?.removeEventListener("scroll", place);
      observer?.disconnect();
    };
  }, [value]);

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
      className={placement === "right" ? "blank__tray blank__tray--right" : "blank__tray"}
      style={typeof placement === "number" ? { left: `${placement}px` } : undefined}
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
          prefix={spec.money ? "$" : undefined}
          onChange={(event) => onChange({ ...values, [name]: event.target.value })}
        />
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
