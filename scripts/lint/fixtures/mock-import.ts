// What house/no-mock-import must refuse (expected.txt): each way a module names a mock file.
// @ts-expect-error No such file: git keeps no mock file.
import { card } from "../../../apps/dashboard/.cawco/ui-mocks/src/lib/card-frame.js";

export const later = () =>
  // @ts-expect-error No such file.
  import("../../../apps/dashboard/.cawco/ui-mocks/src/lib/late.stories.js");
export const picture = new URL(
  "../../../.cawco/ui-mocks/src/lib/shot.png",
  import.meta.url
);

// A path that is data stands: nothing is loaded by it.
export const folder = ".cawco/ui-mocks/src";
export const first = card;
