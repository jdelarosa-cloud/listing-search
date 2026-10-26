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

/** What can stand either side of Oregon's code ("" is an end of the text). */
const PIECE_EDGES = ["", ",", ";", "|"];

/** The index of the first non-space character from `index` on, or `value.length`. */
function skipSpaces(value: string, index: number): number {
  let i = index;
  while (i < value.length && value[i].trim() === "") i++;
  return i;
}

/** The letters `or` (any case) at `index`, not followed by a letter or digit. */
function isWordOr(value: string, index: number): boolean {
  return (
    (value[index] === "o" || value[index] === "O") &&
    (value[index + 1] === "r" || value[index + 1] === "R") &&
    !isWordCharacter(value[index + 2])
  );
}

/**
 * Whether the `or` at `index` is Oregon's state code rather than the separator word: the previous non-space character
 * is a comma, `;`, `|` or the start, and the next non-space text is the end, a comma, `;`, `|` or the word `or`
 * ("Springfield, OR", "Reston, OR, USA", "OR, USA", "Reston ; OR", "Portland, OR or Seattle, WA"). "or Reston",
 * "Reston, or Vienna" and a trailing "Reston or " still separate. Mirrors `_is_state_code_or` in
 * backend/app/location.py.
 */
function isStateCodeOr(value: string, index: number): boolean {
  if (!PIECE_EDGES.includes(neighbour(value, index - 1, -1))) return false;
  const after = skipSpaces(value, index + 2);
  return after === value.length || ",;|".includes(value[after]) || isWordOr(value, after);
}

/**
 * Where the place being typed starts: just after the last `;`, `|` or whole word `or` (any case), or 0. Oregon's
 * code is not a separator (`isStateCodeOr`). Mirrors the API's splitting rule (backend/app/location.py). One pass
 * with each run of spaces looked at no more than twice, no backtracking, so any length of pasted text is safe.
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
