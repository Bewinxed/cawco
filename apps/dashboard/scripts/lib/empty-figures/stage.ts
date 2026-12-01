/**
 * How each empty-state figure is staged: a screen lying as a sheet, or a
 * window standing on its foot, framed by one camera with whatever stands
 * round it; and the same with the hub behind it, its cable pulled out of
 * the screen's port, for a screen the hub couldn't send. A figure names
 * its words for the screen reader and draws its content on the screen's
 * face.
 */
import type { Plan, Point3 } from "../../../../../vendor/anatomy/iso-kit.mjs";
import { boxCorners } from "../../../../../vendor/anatomy/iso-kit.mjs";
import { camera, figure } from "./draw";
import { type Face, parts } from "./parts";

export type Parts = ReturnType<typeof parts>;

/** A screen lying as a sheet: 104 across, 64 down, as the board is. */
const SHEET: Plan = { x: -35, y: -52, w: 64, d: 104, r: 3 };

/** A window standing: its back, its left edge, how wide, how tall over its foot, how thick. */
export interface Window {
  foot: number;
  h: number;
  left: number;
  t: number;
  w: number;
  x: number;
}
export const WINDOW: Window = {
  x: 0,
  left: 36,
  w: 72,
  h: 46,
  t: 3.6,
  foot: 1.4,
};

/** Everything round a screen the camera frames: the hub behind it, a laptop before it. */
interface Round {
  /** Points the camera must take in besides the screen. */
  points?: Point3[];
  /** Draws what stands round the screen, back (drawn first) and front (drawn last). */
  round?: (k: Parts) => { back?: string; front?: string };
}

/** A figure of one sheet: `draw` writes its content on the sheet's top. */
export function onSheet(
  label: string,
  draw: (k: Parts, face: Face) => string[],
  {
    plan = SHEET,
    top = 2.4,
    round,
    points = [],
  }: Round & { plan?: Plan; top?: number } = {}
) {
  const VIEW = camera([...boxCorners(plan, 0, top + 1.6), ...points], 32);
  const k = parts(VIEW.P);
  const { body, face } = k.sheet(plan, top);
  const around = round?.(k) ?? {};
  return figure(VIEW, label, [
    around.back ?? "",
    body,
    ...draw(k, face),
    around.front ?? "",
  ]);
}

/** A figure of one window: `draw` writes its content on the window's face. */
export function onWindow(
  label: string,
  draw: (k: Parts, face: Face) => string[],
  { pane = WINDOW, round, points = [] }: Round & { pane?: Window } = {}
) {
  const top = pane.foot + pane.h;
  const VIEW = camera(
    [
      [pane.x - 3, pane.left, 0],
      [pane.x + pane.t + 3, pane.left - pane.w, 0],
      [pane.x, pane.left, top],
      [pane.x + pane.t, pane.left - pane.w, top],
      ...points,
    ],
    32
  );
  const k = parts(VIEW.P);
  const p = k.pane(pane);
  const around = round?.(k) ?? {};
  return figure(VIEW, label, [
    around.back ?? "",
    p.body,
    ...draw(k, p.face),
    around.front ?? "",
  ]);
}

/** Where the hub stands behind a screen it can't reach, by the port on the screen's left side. */
function behind(port: Point3, [dx, dy]: [number, number]): Round {
  const hub: Plan = { x: port[0] + dx, y: port[1] + dy, w: 18, d: 30, r: 0.8 };
  return {
    points: [...boxCorners(hub, 0, 7), [port[0], port[1] + 14, 0]],
    round: (k) => {
      const cut = k.severed(hub, port);
      return { back: cut.behind, front: cut.front };
    },
  };
}

/** A sheet the hub couldn't send: the hub behind it, its cable pulled out of the sheet's port. */
export const cutSheet = (
  label: string,
  draw: (k: Parts, face: Face) => string[]
) =>
  onSheet(label, draw, {
    top: 3.2,
    ...behind([-8, SHEET.y + SHEET.d, 1.6], [-58, -6]),
  });

/** A window the hub couldn't send: the hub behind it, its cable pulled out of the window's port. */
export const cutWindow = (
  label: string,
  draw: (k: Parts, face: Face) => string[]
) =>
  onWindow(
    label,
    draw,
    behind([WINDOW.x + WINDOW.t / 2, WINDOW.left, WINDOW.foot + 8], [-31.8, 16])
  );

/** A laptop shut in front of a window, its sleep light breathing: the machine is away. */
export const laptopAway: Round = (() => {
  const plan: Plan = { x: 12, y: -6, w: 20, d: 30, r: 1.4 };
  return {
    points: boxCorners(plan, 0, 3),
    round: (k: Parts) => ({ front: k.closedLaptop(plan) }),
  };
})();
