/**
 * The design graph whole on the routine form, with the controls an agent
 * put on it (Component Story Format 3, live components): the Controls face
 * beside the stage at a desk's width, and, at a phone's, in the drawer at
 * half height.
 */

import { standHub } from "#lib/cawco/hub/hub-fixture.js";
import { ROUTINE_FORM_HUB } from "../../routines/routine-form-fixture";
import { ROUTINE_DIALS_GROUPED } from "./fixture";
import GraphBench from "./GraphBench.svelte";

export default {
  title: "Design graph/Bench",
  component: GraphBench,
  args: { dials: ROUTINE_DIALS_GROUPED, turned: { radius: 4 } },
  // A desk's width, the Controls face beside the stage; the canvas's 390 draws it in the phone's drawer.
  parameters: { viewport: 1440 },
  // The routine form stands on its states file's hub (routine-form-fixture.ts).
  async beforeEach() {
    await standHub({ http: ROUTINE_FORM_HUB });
  },
};

/** The Controls face open, the corner radius turned to 4 px. */
export const ControlsFace = { args: { face: "dials" } };

/** No controls on the drawing: the room holds its states, its map and its animation. */
export const NoControls = { args: { dials: [] } };

/** Two controls turned: the form drawn with them, each changed row's undo beside it. */
export const TwoTurned = {
  args: { face: "dials", turned: { radius: 4, fill: "#e8f1ee" } },
};

/** The form's props on the Controls face, written to the bench's copy of its states file. */
export const ItsProps = { args: { face: "dials", props: true } };

/** A second component on its way: the title is the components' menu. */
export const TwoComponents = {
  args: {
    also: ["apps/dashboard/src/lib/cawco/routines/RoutineRow.stories.ts"],
  },
};

/** The hub's link down: the drawing is not live. */
export const NotLive = { args: { stale: true } };

/** Two pins made in views the graph doesn't open on: Show the pin sets the graph to where each was made. */
export const PinsElsewhere = { args: { pins: true } };
