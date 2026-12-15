/**
 * What happened in a session while the person was away, kept on its row as
 * they come back (hub return-recap.ts, core `RETURN_RECAP`): built by the
 * hub from its own records, never from a session's words, and no session is
 * woken for it until the person asks it to catch them up
 * ({@link ReturnRecap.woke}). Links and counts only.
 *
 * Each return's recap is a line of the session's transcript, where it
 * happened. Those the person has not put away are one card over the
 * composer, what they say together ({@link standingRecap}).
 */

/** A return's recap for one session, as its transcript line keeps it (JSON). */
export interface ReturnRecap {
  /** When they came back, ms epoch on the hub's clock. */
  back: number;
  /**
   * The commits its own shell made meanwhile whose subject git printed, oldest
   * first: the subject, and when, ms. Absent when it made none (and on a
   * recap kept before the hub read subjects).
   */
  commits?: { at: number; subject: string }[];
  /** Work the session started that landed meanwhile: the work's link, its commit, its headline, and when it landed, ms (absent on a recap kept before it was). */
  landed: {
    at?: number;
    commit: string | null;
    headline: string | null;
    work: string;
  }[];
  /** Tasks it plans or started work on whose stage moved meanwhile: the task's link, the stage it left first, the one it stands in, and when it moved there, ms (absent on a recap kept before it was). */
  moved: { at?: number; from: string; task: string; to: string }[];
  /** When they went away, ms epoch on the hub's clock. */
  since: number;
  /**
   * Set on the line while the recap stands over the composer: the card says
   * it there, so the transcript draws the line once the person put the card
   * away. The row's `seen_at` keeps it, never its JSON.
   */
  stands?: true;
  /** What of the session's waits on them now, Needs you's items and its open asks, each by its link. */
  waiting: string[];
  /**
   * The send that woke the session to catch the person up, once they asked
   * from its card (hub return-recap.ts `wake`): its uuid. Absent until then,
   * and a recap asks it once.
   */
  woke?: string;
  /** What the session did itself meanwhile: the turns it ended and the commits it made. Absent when it did neither. */
  worked?: { commits: number; turns: number };
}

/** A session's recaps the person has not put away, as its card over the composer says them. */
export interface StandingRecap {
  instanceId: string;
  /** The newest one's line on the session's row: what Catch me up and the card's Close name it by. */
  line: string;
  recap: ReturnRecap;
}

/** A task's moves across returns as one: from the stage it left first to the one it stands in; one back where it began is none. */
const movedOver = (recaps: readonly ReturnRecap[]): ReturnRecap["moved"] => {
  const runs = Map.groupBy(
    recaps.flatMap((recap) => recap.moved),
    (move) => move.task
  );
  return [...runs.values()].flatMap((run) => {
    const [first] = run;
    const last = run.at(-1);
    return first && last && first.from !== last.to
      ? [
          {
            task: first.task,
            from: first.from,
            to: last.to,
            ...(last.at === undefined ? {} : { at: last.at }),
          },
        ]
      : [];
  });
};

/**
 * What `recaps`, a session's from returns the person has not put away,
 * oldest first, say together: what waits on them as the newest found it,
 * and all that moved, landed and was done since the first. A return that
 * never opened the session leaves its recap standing, so the next one adds
 * to it. Null for none.
 */
export const standingRecap = (
  recaps: readonly ReturnRecap[]
): ReturnRecap | null => {
  const [first] = recaps;
  const last = recaps.at(-1);
  if (!(first && last)) {
    return null;
  }
  const turns = recaps.reduce((sum, one) => sum + (one.worked?.turns ?? 0), 0);
  const commits = recaps.reduce(
    (sum, one) => sum + (one.worked?.commits ?? 0),
    0
  );
  const subjects = recaps.flatMap((recap) => recap.commits ?? []);
  return {
    since: first.since,
    back: last.back,
    waiting: last.waiting,
    moved: movedOver(recaps),
    landed: recaps.flatMap((recap) => recap.landed),
    ...(subjects.length > 0 ? { commits: subjects } : {}),
    ...(turns + commits > 0 ? { worked: { turns, commits } } : {}),
    ...(last.woke ? { woke: last.woke } : {}),
  };
};
