/**
 * The empties that fill a panel with a figure (ui/empty/EmptyFigure), each
 * an instrument whose working is what the empty means, drawn once by
 * scripts/empty-figures.ts: its drawing and its words.
 */
import machines from "./machines.svg?raw";
import review from "./review.svg?raw";
import sessions from "./sessions.svg?raw";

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
  /* An in-tray on a scale, its needle coming to rest on zero. */
  review: {
    svg: review,
    title: "No tasks in review",
    line: "Tasks land here once their checks pass.",
  },
  /* A strip-chart recorder, its chart feeding under a pen held at zero. */
  sessions: {
    svg: sessions,
    title: "No sessions running",
    line: "Your sessions will land here.",
    act: "New session",
  },
};
