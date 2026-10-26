const LETTER_OR_DIGIT = /[\p{L}\p{N}]/u;

function isWordCharacter(character: string | undefined): boolean {
  return character !== undefined && LETTER_OR_DIGIT.test(character);
}

/**
 * Where the place being typed starts: just after the last `;`, `|` or whole word `or` (any case), or 0.
 * Mirrors the API's splitting rule. One pass, no backtracking, so any length of pasted text is safe.
 */
export function currentPlaceStart(value: string): number {
  let start = 0;
  for (let i = 0; i < value.length; i++) {
    const character = value[i];
    if (character === ";" || character === "|") {
      start = i + 1;
    } else if (
      (character === "o" || character === "O") &&
      (value[i + 1] === "r" || value[i + 1] === "R") &&
      !isWordCharacter(value[i - 1]) &&
      !isWordCharacter(value[i + 2])
    ) {
      start = i + 2;
      i += 1;
    }
  }
  return start;
}

/** The place being typed, trimmed: what is sent to /api/places. */
export function currentPlace(value: string): string {
  return value.slice(currentPlaceStart(value)).trim();
}

/** `value` with only the place being typed replaced by `pick`; earlier places and their separators stay. */
export function replaceCurrentPlace(value: string, pick: string): string {
  const start = currentPlaceStart(value);
  const tail = value.slice(start);
  const leading = tail.length - tail.trimStart().length;
  return value.slice(0, start + leading) + pick;
}
