/**
 * CawCo's screen as it ships (Component Story Format 3, live components):
 * the real Shell mounted whole over the parts' fleet (fleet.ts), its top
 * bar, sidebar, pane and Caw's column, at a desk's width. The graph's View
 * draws it at each width and in either scheme.
 */

import { standHub } from "#lib/cawco/hub/hub-fixture.js";
import { partsHub } from "#lib/design-board/parts/fleet.js";
import { withTypeDial } from "../type-dial";
import ShellLive from "./shell-live.svelte";

export default {
  title: "App/Screen",
  component: ShellLive,
  // Every dial's value is the screen's prop default (shell-live.svelte):
  // the tokens' own sidebar room and the product's faces.
  // The body-size dial (type-dial.ts): the desk's body, 16 as the
  // product sets it, every role and row following its turn.
  args: { bodySize: 16 },
  decorators: [withTypeDial],
  parameters: { viewport: 1440 },
  // The parts' hub (fleet.ts): each read a part makes answered, every other read in flight.
  async beforeEach() {
    await standHub(partsHub);
  },
};

/** A conversation open, three more beside it as tabs. */
export const Conversation = {};

/** caw-landing's page open in its tab. */
export const ProjectPage = {
  args: { open: "project" },
  // The pane loads the project page on first need (PaneLeaf's `await
  // projectPage()`), holding the screen until it is in: loaded here first,
  // the screen stands drawn when its frame is read.
  async beforeEach() {
    await import("#lib/cawco/project/ProjectPage.svelte");
  },
};
