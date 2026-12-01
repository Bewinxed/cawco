/**
 * The empties that fill a panel with a figure (EmptyFigure): its drawing
 * and its words, the one source of both wherever the kit draws that empty
 * (EmptyScene). Each figure shows CawCo's own objects, literally, in the
 * state its words say (scripts/empty-figures.ts, which draws them once),
 * never a machine standing in for the idea. Where a scene has Caw, it names
 * his status and the page draws the product's own flat Caw beside the
 * figure.
 */
import type { CawStatus } from "@cawco/core/project-conversation";
import machines from "./figures/machines.svg?raw";
import review from "./figures/review.svg?raw";
import sessions from "./figures/sessions.svg?raw";

export type FigureScene = "machines" | "review" | "sessions";

interface Scene {
  /** Its one action's words; none where the empty fills itself. */
  act?: string;
  /** Caw beside the figure, in this status; none where he has no part. */
  caw?: CawStatus;
  line: string;
  /** The figure, as the build draws it. */
  svg: string;
  title: string;
}

export const SCENES: Record<FigureScene, Scene> = {
  /* A tower, a server unit, a half-closed laptop and a mini desktop, none
     joined: every light dark but the laptop's sleep light, breathing. */
  machines: {
    svg: machines,
    title: "No machines have joined yet",
    line: "Install the daemon on a machine and it joins this hub over your tailnet.",
    act: "Add a machine",
  },
  /* The project's board: its four columns, tasks in ready, working and
     done, the review column empty, its stage mark breathing; Caw beside it,
     idle. */
  review: {
    svg: review,
    caw: "idle",
    title: "No tasks in review",
    line: "Tasks land here once their checks pass.",
  },
  /* Three session panes standing on the desk, every transcript dark, a
     cursor blinking in the front one's composer; Caw beside them, asleep. */
  sessions: {
    svg: sessions,
    caw: "sleeping",
    title: "No sessions running",
    line: "Your sessions will land here.",
    act: "New session",
  },
};
