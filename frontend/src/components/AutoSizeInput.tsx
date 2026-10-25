import { useLayoutEffect, useRef, useState } from "react";
import type { FocusEvent, InputHTMLAttributes } from "react";

/** Slack for the caret, so the last typed character is never clipped. */
const CARET_SLACK_PX = 3;
const MAX_WIDTH_PX = 640;

interface AutoSizeInputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "placeholder"> {
  value: string;
  placeholder: string;
  /**
   * A nicer rendering of `value` ("$500,000" for "500000") shown while the
   * input is not focused. The input keeps the typed text, so what the URL,
   * the API and assistive technology see never changes.
   */
  display?: string;
}

/**
 * A text input as wide as what it shows (or its placeholder when empty). A
 * hidden mirror span with the same font measures the text; `field-sizing` is
 * not used because Firefox and Safari lack it. The CSS min-width / max-width
 * on `.blank__input` bound the result.
 */
export function AutoSizeInput({ value, placeholder, display, style, onFocus, onBlur, ...rest }: AutoSizeInputProps) {
  const mirror = useRef<HTMLSpanElement>(null);
  const [width, setWidth] = useState<number | null>(null);
  const [focused, setFocused] = useState(false);
  const overlay = !focused && value !== "" && display !== undefined && display !== value ? display : null;
  const text = overlay ?? (value === "" ? placeholder : value);

  useLayoutEffect(() => {
    const element = mirror.current;
    if (!element) return;
    const measure = () => {
      const measured = element.getBoundingClientRect().width;
      setWidth(Math.min(Math.ceil(measured) + CARET_SLACK_PX, MAX_WIDTH_PX));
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
    return () => {
      cancelled = true;
      observer?.disconnect();
    };
  }, [text]);

  return (
    <span className={overlay === null ? "blank__field" : "blank__field blank__field--display"}>
      <span className="blank__mirror" ref={mirror} aria-hidden="true">
        {text}
      </span>
      {overlay !== null && (
        <span className="blank__display" aria-hidden="true">
          {overlay}
        </span>
      )}
      <input
        {...rest}
        className="blank__input"
        value={value}
        placeholder={placeholder}
        style={width === null ? style : { ...style, width: `${width}px` }}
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
