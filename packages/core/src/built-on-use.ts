/**
 * A generated stored schema (hub scripts/stored-shapes.ts), made the first
 * time something reads it. The generated files hold some 4,000 schemas;
 * made as their modules loaded, they cost every program that imports one of
 * them all of them: 15ms of the dashboard's load before it could hydrate.
 * A lazy schema (`z.lazy`) is a zod schema in every place one goes (a
 * field, a union's option, a column, `.parse`); a schema's combinators
 * (`.extend`, `.shape`, `.options`) are its made one's, through `.unwrap()`.
 * Made once: `.unwrap()` and the lazy schema read the same instance, the one
 * `declared` records.
 */
import { z } from "zod";

export const builtOnUse = <S extends z.ZodType>(
  make: () => S
): z.ZodLazy<S> => {
  let made: S | undefined;
  return z.lazy(() => {
    made ??= make();
    return made;
  });
};
