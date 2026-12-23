// What house/any-key-said must refuse (expected.txt), and what it must let stand.
import { z } from "zod";

const anything = z.unknown();
const words = z.string();

export const refused = z.object({
  bare: z.unknown(),
  any: z.any(),
  nullable: z.unknown().nullable(),
  read: z.unknown().transform(String),
  named: anything,
  anything,
  inner: z.looseObject({ bare: z.unknown() }).optional(),
});
export const extended = z.object({ words }).extend({ bare: z.unknown() });

export const said = z.object({
  may: z.unknown().optional(),
  must: z.unknown().nonoptional(),
  stands: z.unknown().default(null),
  read: z.unknown().optional().transform(String),
  record: z.record(z.string(), z.unknown()),
  list: z.array(z.unknown()),
  named: anything.optional(),
  words,
});
export const partial = z.object({ bare: z.unknown() }).partial();
