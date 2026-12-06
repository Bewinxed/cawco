/**
 * The kit's skeletons (Component Story Format 3, live components): a piece
 * waiting for its data in its screen's typical shape, its bones drawn in the
 * first frame with the light already crossing it, then handing over to the
 * piece as its data lands. The meta's args are every story's; a story's own
 * args are what it changes.
 */

import SkeletonOfLive from "./skeleton-of-live.svelte";

export default {
  title: "Kit/Skeleton",
  component: SkeletonOfLive,
  args: {},
};

type Piece = "rows" | "card" | "picture" | "frame";

const waiting = (piece: Piece, rows = 3) => ({
  piece,
  rows,
  loading: true,
});
const landed = (piece: Piece, rows = 3) => ({
  ...waiting(piece, rows),
  loading: false,
});

const lands = {
  play: async ({ update }: { update: (args: object) => Promise<void> }) => {
    await update({ loading: false });
  },
};

/** Three machines waiting for the fleet to answer. */
export const ListWaiting = { args: waiting("rows") };

/** The fleet answered: the three machines sharpen in where they waited. */
export const ListLanded = {
  args: landed("rows"),
  from: "ListWaiting",
  ...lands,
};

/** A session's card waiting for its session. */
export const CardWaiting = { args: waiting("card") };

/** The session arrived: its card sharpens in over its outline. */
export const CardLanded = {
  args: landed("card"),
  from: "CardWaiting",
  ...lands,
};

/** A file's picture card waiting for its preview. */
export const PictureWaiting = { args: waiting("picture") };

/** The preview arrived: the picture fills the patterned well. */
export const PictureLanded = {
  args: landed("picture"),
  from: "PictureWaiting",
  ...lands,
};

/** The fleet had no machines last time, so its empty state waits. */
export const EmptyListWaiting = { args: waiting("rows", 0) };

/** Still no machines: the empty state sharpens in. */
export const EmptyListLanded = {
  args: landed("rows", 0),
  from: "EmptyListWaiting",
  ...lands,
};

/** Twelve machines waiting, a list longer than the window. */
export const LongListWaiting = { args: waiting("rows", 12) };

/** The twelve land, row by row from the top. */
export const LongListLanded = {
  args: landed("rows", 12),
  from: "LongListWaiting",
  ...lands,
};

/** A framed page waiting in a short box: its well takes what the box leaves. */
export const FrameWaitingShort = { args: { ...waiting("frame"), tall: 280 } };

/** The same page waiting in a tall box: the well grows, the address line under it moves down. */
export const FrameWaitingTall = { args: { ...waiting("frame"), tall: 560 } };

/** The page arrived in the tall box: it fills the box its skeleton held. */
export const FrameLanded = {
  args: { ...landed("frame"), tall: 560 },
  from: "FrameWaitingTall",
  ...lands,
};

/** Five sessions' cards waiting as a grid: the captured card, once per cell. */
export const CardGridWaiting = { args: { ...waiting("card", 5), grid: true } };

/** The five cards land in the cells their skeletons held. */
export const CardGridLanded = {
  args: { ...landed("card", 5), grid: true },
  from: "CardGridWaiting",
  ...lands,
};
