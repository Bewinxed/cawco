/** A place in code the stage made of its modules, asked of the stage: what an error's stack names, back in the module's own code. */
import {
  type CodePlace,
  codePlaceOf,
  PLACE_PARAM,
} from "@cawco/core/code-place";

/**
 * The place at `line` and `column`, both from 1, of the code the stage
 * answers for at `at`; null where it knows of none. Waited on where it is
 * asked: an error is said whole as it is thrown, and only one that names
 * such code asks.
 */
export function askedPlace(
  at: URL,
  line: number,
  column: number
): CodePlace | null {
  const url = new URL(at);
  url.searchParams.set(PLACE_PARAM, `${line}:${column}`);
  const asked = new XMLHttpRequest();
  asked.open("GET", url, false);
  try {
    asked.send();
    const place = codePlaceOf(asked.responseText);
    // Its address as its file's: Vite's stamps are no part of a place.
    return place && { ...place, path: place.path.split("?")[0] ?? place.path };
  } catch {
    return null;
  }
}
