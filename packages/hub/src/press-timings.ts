import { Elysia, status, t } from "elysia";

/** Where the dashboard says how a press was answered, on its own origin (dashboard lib/platform/press-timing.ts). */
const PRESS_TIMINGS_PATH = "/api/press-timings";

/** Short words: a moment's name, a fact. */
const word = t.String({ maxLength: 40 });

/**
 * One press's timing, written to the journal as one line (`press timing:`),
 * so a phone's next "it feels slow" comes with its numbers. It holds times
 * and the kind of press alone: no words of any session, no id.
 */
export const pressTimingsRoutes = () =>
  new Elysia().post(
    PRESS_TIMINGS_PATH,
    {
      body: t.Object({
        press: t.Union([t.Literal("sidebar"), t.Literal("conversation")]),
        facts: t.Record(word, word, { maxProperties: 8 }),
        at: t.Record(word, t.Number(), { maxProperties: 40 }),
        gaps: t.Array(t.Tuple([t.Number(), t.Number()]), { maxItems: 16 }),
        version: t.String({ minLength: 1, maxLength: 80 }),
        userAgent: t.String({ maxLength: 400 }),
      }),
    },
    ({ body }) => {
      console.info(`press timing: ${JSON.stringify(body)}`);
      return status(204);
    }
  );
