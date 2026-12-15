/**
 * The return's recap where it happened in a session's transcript (Component
 * Story Format 3, the live component), drawn once its card over the
 * composer is put away (RecapCard.stories.ts): one quiet line and its
 * records under it, whole. Built as the transcript builds it (core
 * transcript-rules.ts `RETURN_RECAP` over the stored recap).
 */
import { BOTH, lineOf, WORKED } from "./recap-fixtures";
import ReturnRecapFrame from "./return-recap-frame.svelte";

export default {
  title: "Transcript/Return recap line",
  component: ReturnRecapFrame,
  args: { message: lineOf(BOTH) },
};

/** The night where I came back: what waited, landed and moved. */
export const Night = {};

/** It only worked: one line. */
export const OnlyWorked = { args: { message: lineOf(WORKED) } };
