/**
 * An element of a server's page placed by its `class` text alone, which is
 * written alike at several places of the project's templates (agent
 * served-stamp.ts, core stage-tune `TUNE_PLACES_ATTRIBUTE`): the page can't
 * say which drew it, so each place is traced as the element's own, and
 * their offers joined (plan section 2, the owner's decision 1).
 *
 * - A change at a scope that every place writes is `places`: each place's
 *   source, edited as he picks, with one line saying why Tune can't pick.
 * - A change any place can't write, and every Remove (a deletion at one of
 *   them is a guess at which line drew the element), is the agent's, its
 *   brief naming every place.
 * - Where no place traces at all, the first's refusal stands.
 */

import {
  stampKey,
  type TuneAsk,
  type TuneScope,
  type TuneTraced,
  type TuneTracedWinner,
} from "@cawco/core/stage-tune";
import { tuneWords as words } from "@cawco/core/words/tune";

type ChangeOffer = TuneTracedWinner["offers"]["change"]["line"];
type RemoveOffer = NonNullable<TuneTracedWinner["offers"]["remove"]["line"]>;

/** Where a host's brief takes the page's words on a write it can't prove (trace.ts `WHY_ON_PAGE`). */
const WHY_ON_PAGE = "{why}";

/** A brief traced at one place, said of every place: why, and where else the class is written alike. */
const briefFor = (brief: string, why: string, places: string[]): string =>
  `${brief.replaceAll(WHY_ON_PAGE, why)}\n${words.writtenAlikeAt(places)}`;

/** One scope's change, joined across the places' traces of one winner. */
function changeAcross(
  offers: ChangeOffer[],
  whole: boolean,
  why: string,
  places: string[]
): ChangeOffer {
  const [first] = offers as [ChangeOffer, ...ChangeOffer[]];
  if (whole && offers.every((one) => one.kind === "write")) {
    return {
      kind: "places",
      sources: offers.flatMap((one) => one.sources),
      why,
      brief: briefFor(first.brief, why, places),
    };
  }
  const [drawn] = first.sources;
  return {
    kind: "agent",
    sources: drawn ? [{ ...drawn, plan: "" }] : [],
    why,
    brief: briefFor(first.brief, why, places),
  };
}

/** One scope's Remove, the agent's, its brief naming every place; none where no place's trace offers one. */
function removeAcross(
  offers: (RemoveOffer | null)[],
  why: string,
  places: string[]
): RemoveOffer | null {
  const first = offers.find((one) => one !== null);
  if (!first) {
    return null;
  }
  const [drawn] = first.sources;
  return {
    kind: "agent",
    sources: drawn ? [{ ...drawn, plan: "" }] : [],
    why,
    brief: briefFor(first.brief, why, places),
  };
}

/** The trace of `ask`, by `trace` at its one place, or at each of its places, joined. */
export async function tracedAtPlaces(
  ask: TuneAsk,
  trace: (one: TuneAsk) => Promise<TuneTraced>
): Promise<TuneTraced> {
  const places = ask.places ?? [];
  if (places.length < 2) {
    return await trace(ask);
  }
  const each = await Promise.all(
    places.map((stamp) =>
      trace({ ...ask, stamp, places: [] }).then(
        (traced) => ({ traced }),
        (error: unknown) => ({ error })
      )
    )
  );
  const done = each.flatMap((one) => ("traced" in one ? [one.traced] : []));
  const [first] = done;
  if (!first) {
    throw (each[0] as { error: unknown }).error;
  }
  const whole = done.length === places.length;
  const said = places.map((one) => stampKey(one));
  const why = words.writtenAlike(ask.classes.join(" "), places.length);
  return {
    ...first,
    winners: first.winners.map((winner, at) => {
      const across = done.map((one) => one.winners[at] ?? winner);
      const change = (scope: TuneScope) =>
        changeAcross(
          across.map((one) => one.offers.change[scope]),
          whole,
          why,
          said
        );
      const remove = (scope: TuneScope) =>
        removeAcross(
          across.map((one) => one.offers.remove[scope]),
          why,
          said
        );
      return {
        ...winner,
        offers: {
          change: { line: change("line"), every: change("every") },
          remove: { line: remove("line"), every: remove("every") },
        },
      };
    }),
  };
}
