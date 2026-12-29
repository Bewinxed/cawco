/**
 * A change said by logical names (`ps-4`, `padding-inline: 4px 8px`) on an
 * element whose text runs another way than the chosen one's: it sets the
 * side that name is there. A right-to-left page holds left-to-right parts
 * (code, a phone number), and one class gives both their padding.
 */

import type { Flow } from "@cawco/core/flow";
import {
  longhandOf,
  TUNE_SIDES,
  type TuneProperty,
  type TuneSide,
} from "@cawco/core/stage-tune";
import { logicalNamesOf, physicalOf } from "./tune-cascade-names";

/** The longhand an element of flow `to` has where one of flow `from` has `longhand`, by the logical name both take it by; itself for one no logical name sets. */
export function turnedLonghand(longhand: string, from: Flow, to: Flow): string {
  const [name] = logicalNamesOf(longhand, from);
  return (name && physicalOf(name, to)) ?? longhand;
}

/** Side `side` of `property` as an element of flow `to` has it ({@link turnedLonghand}). */
export function turnedSide(
  property: TuneProperty,
  side: TuneSide,
  from: Flow,
  to: Flow
): TuneSide {
  const turned = turnedLonghand(longhandOf(property, side), from, to);
  return (
    (TUNE_SIDES[property] as readonly TuneSide[]).find(
      (each) => longhandOf(property, each) === turned
    ) ?? side
  );
}
