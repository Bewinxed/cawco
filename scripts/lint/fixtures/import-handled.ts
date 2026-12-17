// What house/import-handled must refuse (expected.txt), and what it lets stand.
import("./fetch-alias");
const kept = import("./fetch-alias");
import("./fetch-alias").then((module) => module.viaImport);
Promise.all([import("./fetch-alias")]).finally(() => undefined);

export const awaited = async () => await import("./fetch-alias");
export const returned = () => import("./fetch-alias");
export const caught = () => {
  import("./fetch-alias").then(() => undefined).catch(() => undefined);
  import("./fetch-alias").then(
    () => undefined,
    () => undefined
  );
};
export const combined = async () =>
  await Promise.all([import("./fetch-alias"), import("./hub-path")]);
export { kept };
