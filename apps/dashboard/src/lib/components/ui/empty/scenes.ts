/**
 * The empties that fill a panel with a figure (EmptyFigure), each an
 * instrument whose working is what the empty means, drawn once by
 * scripts/empty-figures.ts: its drawing and its words, the one source of
 * both wherever the kit draws that empty (EmptyScene).
 */
import machines from "./figures/machines.svg?raw";
import review from "./figures/review.svg?raw";
import sessions from "./figures/sessions.svg?raw";

export type FigureScene = "machines" | "review" | "sessions";

interface Scene {
  /** Its one action's words; none where the empty fills itself. */
  act?: string;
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
  /* A review desk: a chute from a gauge onto an empty light table, a loupe
     and two stamps, its signal flag settling down as nothing waits; Caw
     beside the empty glass. */
  review: {
    svg: review,
    title: "No tasks in review",
    line: "Tasks land here once their checks pass.",
  },
  /* Caw's desk: a terminal with an empty conversation, its cursor blinking
     in the composer, and Caw asleep on his perch beside it. */
  sessions: {
    svg: sessions,
    title: "No sessions running",
    line: "Your sessions will land here.",
    act: "New session",
  },
};
