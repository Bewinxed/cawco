/** The product's own module: it provides one of planted-context.ts's contexts, and reads the rest. */
import {
  PLANTED_KEY,
  plantedKeyed,
  plantedRead,
  provideShared,
  standIn,
} from "./planted-context";

export function readsContexts(): string[] {
  provideShared("product");
  return [
    String(PLANTED_KEY.description),
    plantedKeyed() ?? "",
    plantedRead(),
    standIn() ?? "",
  ];
}
