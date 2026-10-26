import { useEffect, useId, useState } from "react";
import type { ChangeEvent, FocusEvent, InputHTMLAttributes, KeyboardEvent } from "react";

import type { PlaceSuggestion } from "../api/types";
import { useFloatingPlacement } from "../hooks/useFloatingPlacement";
import { usePlaceSuggestions } from "../hooks/usePlaceSuggestions";
import { currentPlace, replaceCurrentPlace } from "../places";
import { AutoSizeInput } from "./AutoSizeInput";

interface LocationBlankProps extends Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "onChange" | "placeholder"> {
  value: string;
  placeholder: string;
  onChange: (value: string) => void;
}

interface PlaceListboxProps {
  id: string;
  /** Re-places the box when these change (the typed text moves the blank's edges; the options change the box's height). */
  placementKey: string;
  options: PlaceSuggestion[];
  activeId: string | undefined;
  optionId: (index: number) => string;
  onPick: (option: PlaceSuggestion) => void;
}

/** The tallest the list gets before it scrolls (20rem); the room on its side may cap it lower. */
const LIST_MAX_HEIGHT_PX = 320;
const LIST_PLACEMENT = { avoidActions: false, maxHeight: LIST_MAX_HEIGHT_PX };

function homesText(count: number): string {
  return `${count} ${count === 1 ? "home" : "homes"}`;
}

/**
 * The suggestions under a focused Location blank. Like the k / m tray, pressing it must not move focus off the
 * input, so pointer and mouse down are prevented and a tap picks through the click.
 */
function PlaceListbox({ id, placementKey, options, activeId, optionId, onPick }: PlaceListboxProps) {
  const { ref, alignRight, style, side } = useFloatingPlacement<HTMLUListElement>([placementKey, options], LIST_PLACEMENT);
  useEffect(() => {
    if (activeId === undefined) return;
    // jsdom has no scrollIntoView; a browser keeps the highlighted option visible as the arrow keys move it.
    document.getElementById(activeId)?.scrollIntoView?.({ block: "nearest" });
  }, [activeId]);
  return (
    <ul
      id={id}
      role="listbox"
      aria-label="Place suggestions"
      className={alignRight ? "blank__listbox blank__listbox--right" : "blank__listbox"}
      style={style}
      data-side={side}
      ref={ref}
      onPointerDown={(event) => event.preventDefault()}
      onMouseDown={(event) => event.preventDefault()}
    >
      {options.map((option, index) => (
        <li
          key={`${option.kind}:${option.value}`}
          id={optionId(index)}
          role="option"
          aria-selected={optionId(index) === activeId}
          className="blank__option"
          onClick={() => onPick(option)}
        >
          <span className="blank__option-label">{option.label}</span>
          {option.detail !== undefined && <span className="blank__option-detail">{option.detail}</span>}
          <span className="blank__option-count">{homesText(option.count)}</span>
        </li>
      ))}
    </ul>
  );
}

/**
 * The Location input as a WAI-ARIA combobox with list autocomplete. Suggestions are for the place being typed (the
 * text after the last "or", ";" or "|"); picking one replaces only that place and does not search by itself.
 * Enter picks only a highlighted option, otherwise it submits the form as usual.
 */
export function LocationBlank({ value, placeholder, onChange, onFocus, onBlur, onKeyDown, ...rest }: LocationBlankProps) {
  const listId = useId();
  const [focused, setFocused] = useState(false);
  // Escape and picking close the list until the user types again or comes back to the blank.
  const [dismissed, setDismissed] = useState(false);
  const [highlight, setHighlight] = useState(-1);

  const place = currentPlace(value);
  const suggestions = usePlaceSuggestions(place, focused && !dismissed);
  const open = focused && !dismissed && place !== "" && suggestions.length > 0;
  const optionId = (index: number) => `${listId}-option-${index}`;
  const activeId = open && highlight >= 0 ? optionId(highlight) : undefined;

  useEffect(() => setHighlight(-1), [suggestions, place]);

  function pick(option: PlaceSuggestion) {
    onChange(replaceCurrentPlace(value, option.value));
    setDismissed(true);
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    onKeyDown?.(event);
    if (!open) return;
    const count = suggestions.length;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setHighlight((current) => (current + 1) % count);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setHighlight((current) => (current <= 0 ? count - 1 : current - 1));
    } else if (event.key === "Enter" && highlight >= 0 && highlight < count) {
      event.preventDefault();
      pick(suggestions[highlight]);
    } else if (event.key === "Escape") {
      event.preventDefault();
      setDismissed(true);
    }
  }

  return (
    <>
      <AutoSizeInput
        {...rest}
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-activedescendant={activeId}
        value={value}
        placeholder={placeholder}
        onChange={(event: ChangeEvent<HTMLInputElement>) => {
          setDismissed(false);
          onChange(event.target.value);
        }}
        onKeyDown={handleKeyDown}
        onFocus={(event: FocusEvent<HTMLInputElement>) => {
          setFocused(true);
          setDismissed(false);
          onFocus?.(event);
        }}
        onBlur={(event: FocusEvent<HTMLInputElement>) => {
          setFocused(false);
          onBlur?.(event);
        }}
      />
      {open && (
        <PlaceListbox
          id={listId}
          placementKey={value}
          options={suggestions}
          activeId={activeId}
          optionId={optionId}
          onPick={pick}
        />
      )}
    </>
  );
}
