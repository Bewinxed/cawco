/** What artifacts a session's question to the person is about (core asks.ts): the ones whose change takes it off his list (changing.ts). */
import type { AskedQuestion } from "@cawco/core/asks";
import { parseReference, referenceHandle } from "@cawco/core/references";

/** Each `cawco:` destination in written words. */
const DESTINATIONS = /\]\((cawco:[^()\s]+)\)/gu;

/** The kinds of reference that stand on an artifact: it, and what is on it. */
const ON_ARTIFACT: ReadonlySet<string> = new Set([
  "artifact",
  "change",
  "decision",
  "pin",
]);

/** Every text a value holds, at any depth. */
const textsIn = (value: unknown): string[] => {
  if (typeof value === "string") {
    return [value];
  }
  return typeof value === "object" && value !== null
    ? Object.values(value).flatMap(textsIn)
    : [];
};

/** The artifacts an asked question names, by their whole ids: in its words, by what it shows, the pin or elements it stands on, and the designs its block shows. */
export const askedAbout = (asked: AskedQuestion): Set<string> => {
  const linked = textsIn([asked.questions, asked.since, asked.waits])
    .flatMap((text) => [...text.matchAll(DESTINATIONS)])
    .flatMap(([, destination]) => {
      const named = parseReference(destination);
      return named && ON_ARTIFACT.has(named.kind)
        ? [referenceHandle(named.kind, named.id)]
        : [];
    });
  const shown = asked.questions
    .flatMap((question) => [
      question.shows,
      ...question.options.map((option) => option.shows),
    ])
    .flatMap((shows) => (shows && "artifact" in shows ? [shows.artifact] : []));
  return new Set([
    ...linked,
    ...shown,
    ...(asked.block?.shows ?? []),
    ...(asked.on ? [asked.on.artifact] : []),
    ...(asked.pin ? [asked.pin.artifact] : []),
  ]);
};
