import { useLayoutEffect, useRef, useState } from "react";
import type { FocusEvent, InputHTMLAttributes } from "react";

/** Slack for the caret, so the last typed character is never clipped. */
const CARET_SLACK_PX = 3;
const MAX_WIDTH_PX = 640;
/** Room kept for the focus ring (2 px offset + 2 px line) beyond the blank. */
const RING_ROOM_PX = 4;

/**
 * The width a blank may take: its measured text plus the caret slack, never
 * more than MAX_WIDTH_PX, and never more than `available` (the room the
 * sentence has left once the × and its gap are set aside). `available` is null
 * when the layout cannot be measured, and then only the fixed cap applies.
 */
export function clampBlankWidth(textWidth: number, available: number | null): number {
  const wanted = Math.min(Math.ceil(textWidth) + CARET_SLACK_PX, MAX_WIDTH_PX);
  if (available === null || available <= 0) return wanted;
  return Math.max(0, Math.min(wanted, Math.floor(available)));
}

interface AutoSizeInputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "placeholder"> {
  value: string;
  placeholder: string;
  /**
   * A nicer rendering of `value` ("$500,000" for "500000") shown while the
   * input is not focused. The input keeps the typed text, so what the URL,
   * the API and assistive technology see never changes.
   */
  display?: string;
  /**
   * A static sign ("$") drawn before the typed text while the input is focused.
   * It is not part of the value, is hidden from assistive technology, and is
   * skipped when the typed text already starts with it. While focused and empty
   * it replaces the placeholder, so the blank reads "$|".
   */
  prefix?: string;
}

/**
 * Room for the blank inside its sentence: the sentence's width less the × and
 * its gap, and less the rest of any no-wrap phrase the blank sits in ("with …+
 * bedrooms."), since that text cannot move to the next line without it.
 */
function availableWidth(mirror: HTMLElement): number | null {
  const sentence = mirror.closest(".sentence");
  if (!sentence || sentence.clientWidth <= 0) return null;
  const blank = mirror.closest(".blank");
  const clear = blank?.querySelector(".blank__clear");
  let reserved = 0;
  if (clear) {
    reserved = clear.getBoundingClientRect().width + (parseFloat(getComputedStyle(clear).marginLeft) || 0);
  }
  const unit = mirror.closest(".sentence__unit");
  if (unit && blank) {
    reserved += Math.max(0, unit.getBoundingClientRect().width - blank.getBoundingClientRect().width);
  }
  return sentence.clientWidth - reserved - RING_ROOM_PX;
}

/**
 * A text input as wide as what it shows (or its placeholder when empty). A
 * hidden mirror span with the same font measures the text; `field-sizing` is
 * not used because Firefox and Safari lack it. The CSS min-width / max-width
 * on `.blank__input` bound the result.
 */
export function AutoSizeInput({ value, placeholder, display, prefix, style, onFocus, onBlur, ...rest }: AutoSizeInputProps) {
  const mirror = useRef<HTMLSpanElement>(null);
  const [width, setWidth] = useState<number | null>(null);
  const displayMirror = useRef<HTMLSpanElement>(null);
  const [focused, setFocused] = useState(false);
  const shownDisplay = value !== "" && display !== undefined && display !== value ? display : null;
  const overlay = focused ? null : shownDisplay;
  const drawnPrefix = focused && prefix && !value.startsWith(prefix) ? prefix : "";
  const hidePlaceholder = focused && !!prefix && value === "";
  // A blank with a value always measures with its prefix, focused or not, so focusing never moves the × even when the
  // text has no formatted overlay. The placeholder stays in the measured text even while hidden, so focusing an empty blank never resizes it.
  const measuredPrefix = prefix && value !== "" && !value.startsWith(prefix) ? prefix : "";
  const text = value === "" ? placeholder : measuredPrefix + value;
  const prefixRef = useRef<HTMLSpanElement>(null);
  const [prefixWidth, setPrefixWidth] = useState(0);

  useLayoutEffect(() => {
    const element = mirror.current;
    if (!element) return;
    const measure = () => {
      // The raw text and the formatted text are both measured and the wider one
      // wins in both states, so focusing or blurring never moves the ×.
      const measured = Math.max(element.getBoundingClientRect().width, displayMirror.current?.getBoundingClientRect().width ?? 0);
      setWidth(clampBlankWidth(measured, availableWidth(element)));
      setPrefixWidth(prefixRef.current?.getBoundingClientRect().width ?? 0);
    };
    measure();
    // Web fonts arrive after first paint and change every glyph width; a media
    // query can change the font size. Both resize the mirror.
    let cancelled = false;
    document.fonts?.ready.then(() => {
      if (!cancelled) measure();
    });
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    observer?.observe(element);
    if (displayMirror.current) observer?.observe(displayMirror.current);
    // A narrower or wider sentence changes how much room the blank has.
    const sentence = element.closest(".sentence");
    if (sentence) observer?.observe(sentence);
    return () => {
      cancelled = true;
      observer?.disconnect();
    };
  }, [text, shownDisplay, drawnPrefix]);

  return (
    <span className={overlay === null ? "blank__field" : "blank__field blank__field--display"}>
      <span className="blank__mirror" ref={mirror} aria-hidden="true">
        {text}
      </span>
      {shownDisplay !== null && (
        <span className="blank__mirror blank__mirror--display" ref={displayMirror} aria-hidden="true">
          {shownDisplay}
        </span>
      )}
      {overlay !== null && (
        <span className="blank__display" aria-hidden="true">
          {overlay}
        </span>
      )}
      {drawnPrefix !== "" && (
        <span className="blank__prefix" ref={prefixRef} aria-hidden="true">
          {drawnPrefix}
        </span>
      )}
      <input
        {...rest}
        className="blank__input"
        value={value}
        placeholder={hidePlaceholder ? "" : placeholder}
        style={{ ...style, ...(width === null ? null : { width: `${width}px` }), ...(drawnPrefix === "" ? null : { paddingLeft: `${prefixWidth}px` }) }}
        onFocus={(event: FocusEvent<HTMLInputElement>) => {
          setFocused(true);
          onFocus?.(event);
        }}
        onBlur={(event: FocusEvent<HTMLInputElement>) => {
          setFocused(false);
          onBlur?.(event);
        }}
      />
    </span>
  );
}
