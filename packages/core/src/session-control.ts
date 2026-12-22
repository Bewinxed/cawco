import { z } from "zod";

/** The tool a session takes charge of others with, hands them on and lets them go. */
export const ORCHESTRATE = "orchestrate";
/** The same as its approval names it: an MCP tool of CawCo's. */
export const ORCHESTRATE_TOOL = `mcp__cawco__${ORCHESTRATE}`;

const NamedSession = z.object({ id: z.string(), title: z.string() });

/** One session an approval names, and who directed it as it was asked: null for the person. */
const ControlTakenSchema = z.object({
  from: NamedSession.nullable(),
  id: z.string(),
  title: z.string(),
});
export type ControlTaken = z.infer<typeof ControlTakenSchema>;

/** What an approval of `orchestrate` carries: every session it takes charge of. */
export const ControlAskSchema = z.object({
  sessions: z.array(ControlTakenSchema).min(1),
});
