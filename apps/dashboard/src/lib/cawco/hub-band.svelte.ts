/**
 * Where the hub's band (HubBand.svelte) stands over the page's top while it
 * has something to say: its foot at rest, px from the window's top; null
 * while it is shut. The band is drawn over what the page holds, so opening
 * moves nothing; what scrolls under it keeps this much clear at its top
 * (transcript/band-room.svelte.ts), so its first lines can be read. One that
 * stands for good (a page too old for the hub) takes its height in the page
 * instead, `takes`, px, so it covers nothing.
 */
export const hubBand = $state<{ foot: number | null; takes: number }>({
  foot: null,
  takes: 0,
});
