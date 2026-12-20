/**
 * Tune whole, to use (Component Story Format 3, live components): the
 * design graph's room with Tune on its mode's switch, the Where code goes
 * card on its stage at its refused pick, the overlay's marks on the
 * element chosen, and the Controls face beside it (TuneScreen). Every
 * state is a place to start from: a click on a tile or Retry change
 * chooses it, a grip or a field moves it live on every element its scope
 * moves, and Keep writes it.
 */
import TuneScreen from "./bench/TuneScreen.svelte";

export default {
  title: "Tune/Whole screen",
  component: TuneScreen,
  args: { opens: "chosen" },
  parameters: { viewport: 1440 },
};

/** Tune on, nothing clicked yet: a pointer over the card edges what a click would choose. */
export const NothingChosen = { args: { opens: "nothing" } };

/** A click chose the picked tile, which the page reads: its outline and handles on the drawing at once, its name beside the spinner on the face. */
export const Reading = { args: { opens: "reading" } };

/** The picked tile chosen on This line: its edge, its grips and every tile it moves outlined; its values on the face. */
export const Chosen = {};

/** The pointer on the tile's padding grip: the padding it sets washed. */
export const GripHovered = { args: { opens: "gripHovered" } };

/** The padding grip held: a drag across steps it live on every tile, its step in the capsule. */
export const GripHeld = { args: { opens: "gripHeld" } };

/** Every use: the margin, set only by the page's reset, sunk with its reason. */
export const SunkValue = { args: { opens: "sunk" } };

/** Changes on Retry change and the tile, three writable: Keep 3. */
export const ThreeWaiting = { args: { opens: "waiting" } };

/** The tile's corner moved to md and kept: written, the tiles standing on it, the agent told. */
export const Kept = { args: { opens: "kept" } };

/** The rail's Running count badge chosen: its ink set in four places the page can't tell apart, each listed under Text to change directly. */
export const SetInFourPlaces = { args: { drawing: "rail", opens: "badge" } };

/** The place the rail's heading passes in picked and its ink moved to tx-2: a change writes that class alone. */
export const HeadingPlacePicked = {
  args: { drawing: "rail", opens: "badgeUse" },
};

/** A session row chosen on This line: its padding goes to the agent, as the compact row's rule overrides a class added here, and its grips work as a write's. */
export const PaddingByAgent = { args: { drawing: "rail", opens: "row" } };

/** The same at a phone's width: the face in the graph's drawer. */
export const ChosenPhone = { parameters: { viewport: 390 } };
