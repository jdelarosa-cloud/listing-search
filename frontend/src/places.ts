const LETTER_OR_DIGIT = /[\p{L}\p{N}]/u;

function isWordCharacter(character: string | undefined): boolean {
  return character !== undefined && LETTER_OR_DIGIT.test(character);
}

/** The nearest non-space character from `index` in direction `step`, or "" at an end. */
function neighbour(value: string, index: number, step: number): string {
  for (let i = index; i >= 0 && i < value.length; i += step) {
    if (value[i].trim() !== "") return value[i];
  }
  return "";
}

/**
 * Whether the `or` at `index` is Oregon's state code rather than the separator word: it follows a comma and ends the
 * place ("Springfield, OR", "Reston, OR, USA"). "Reston, or Vienna" and a trailing "Reston or " still separate.
 */
function isStateCodeOr(value: string, index: number): boolean {
  return neighbour(value, index - 1, -1) === "," && ["", ",", ";", "|"].includes(neighbour(value, index + 2, 1));
}

/**
 * Where the place being typed starts: just after the last `;`, `|` or whole word `or` (any case), or 0. Oregon's
 * code is not a separator: `, OR` at the end of a place, and a text that is only "or". Mirrors the API's splitting
 * rule (backend/app/location.py). One pass, no backtracking, so any length of pasted text is safe.
 */
export function currentPlaceStart(value: string): number {
  if (value.trim().toLowerCase() === "or") return 0;
  let start = 0;
  for (let i = 0; i < value.length; i++) {
    const character = value[i];
    if (character === ";" || character === "|") {
      start = i + 1;
    } else if (
      (character === "o" || character === "O") &&
      (value[i + 1] === "r" || value[i + 1] === "R") &&
      !isWordCharacter(value[i - 1]) &&
      !isWordCharacter(value[i + 2]) &&
      !isStateCodeOr(value, i)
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
