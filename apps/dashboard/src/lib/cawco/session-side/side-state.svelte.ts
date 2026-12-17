/**
 * Whether each conversation's own pane is open, and on which tab (tsk-710,
 * the owner's pick "By itself the first time, then as you left it"): kept
 * per conversation once the person has opened or put it away, absent
 * before. Absent, the pane opens by itself on what the conversation has to
 * show; kept, it stands as it was left. One localStorage document, the
 * newest conversations that fit a cookie, whose every write sends its copy
 * to the server (prefs.ts `KEPT`), so the first paint draws the pane open
 * or away as the page will (kept.svelte.ts `drawnFrom`).
 */
import { SvelteMap } from "svelte/reactivity";
import { z } from "zod";
import { keepPrefs, newestThatFit } from "#lib/platform/prefs.js";
import { parseJson, store, stored } from "#lib/platform/storage.js";
import { drawnFrom } from "../kept.svelte";
import {
  previewSplitKey,
  SPLIT_DEFAULT_WIDTH,
  shareAtStart,
} from "../side/kept-split.svelte";

const KEY = "cawco-side-pane";

/** The pane's tabs, in the switch's order. */
export const SIDE_TABS = ["preview", "changes", "files", "task"] as const;
export type SideTab = (typeof SIDE_TABS)[number];

const KeptPaneShape = z.object({
  away: z.literal(true).optional(),
  /** The tab Preview took the open pane over from: where its Close goes back to. Kept with Preview alone. */
  from: z.enum(SIDE_TABS).exclude(["preview"]).optional(),
  tab: z.enum(SIDE_TABS),
});
export type KeptPane = z.output<typeof KeptPaneShape>;
const KeptPanesShape = z.record(z.string(), z.unknown());

/**
 * The document's panes, each read on its own: one a build no longer reads
 * (a tab since renamed) is left out, the rest kept, never the whole
 * document lost for one entry.
 */
const keptOf = (raw: string | null): Record<string, KeptPane> =>
  Object.fromEntries(
    Object.entries(parseJson(raw, KeptPanesShape, {})).flatMap(
      ([viewId, entry]) => {
        const read = KeptPaneShape.safeParse(entry);
        return read.success ? [[viewId, read.data]] : [];
      }
    )
  );

/** This browser's own document, read once and then written through. */
let own = $state<Record<string, KeptPane>>(keptOf(stored("local", KEY)));

/** How the pane of conversation `viewId` was left; null before the person opened or put it away. */
export function keptPane(viewId: string): KeptPane | null {
  return drawnFrom(KEY, own, keptOf)[viewId] ?? null;
}

/** Keeps how the pane of conversation `viewId` was left, as the newest entry. */
export function keepPane(viewId: string, kept: KeptPane): void {
  const all = new Map(Object.entries(own));
  all.delete(viewId);
  all.set(viewId, kept);
  const fit = newestThatFit([...all]);
  own = keptOf(fit);
  store("local", KEY, fit);
  keepPrefs({ [KEY]: fit });
}

/** What a conversation's pane answers to its toggle outside it. */
export interface SideToggle {
  /** The pane is open. */
  open: boolean;
  /** The pane is a sheet (a phone's): its toggle floats at the conversation's corner, and the phone's bar holds none. */
  sheet: boolean;
  /** Opens the pane, or puts it away. */
  toggle: () => void;
}

/**
 * Each conversation's pane, by its id, while it has anything to show: what
 * the shell's toggle for the conversation in front reads and presses (the
 * desk bar's trailing toggle; a phone's sheet has its own, floating over its
 * conversation). Its SideSplit writes its own entry and takes it away as it
 * goes.
 */
export const sideToggles = new SvelteMap<string, SideToggle>();

/**
 * The name a tab of conversation `viewId`'s pane keeps its width under
 * (Split `keep`): each tab its own, so Preview stands as wide as the
 * person left it and Files as narrow; Preview's is the name the
 * conversation's preview kept its width under before it had tabs.
 */
export const sideKeepOf = (viewId: string, tab: SideTab): string =>
  tab === "preview" ? previewSplitKey(viewId) : `side-${tab}:${viewId}`;

/**
 * Each tab's share of the split where none is kept, in percent: a page
 * wants the room a page is laid out in (the owner's pin, 2026-12-12: "when
 * switching to preview mode it's natural that the sidebar needs to be
 * bigger"), a review its files' tree beside a diff's two columns, lists a column's.
 */
export const SIDE_WIDTHS: Record<SideTab, number> = {
  preview: 55,
  changes: 55,
  files: 30,
  task: SPLIT_DEFAULT_WIDTH,
};

/**
 * The pane's share before the conversation's pane is measured (the
 * server's paint), as the split will stand: its tab's kept width while it
 * was left open, the preview's where it was never touched and a preview is
 * open; null where it stands away or there is nothing it is known to show.
 */
export function paneShareAtStart(
  viewId: string,
  previewOpen: boolean
): number | null {
  const kept = keptPane(viewId);
  if (kept) {
    return kept.away
      ? null
      : shareAtStart(sideKeepOf(viewId, kept.tab), SIDE_WIDTHS[kept.tab]);
  }
  return previewOpen
    ? shareAtStart(sideKeepOf(viewId, "preview"), SIDE_WIDTHS.preview)
    : null;
}
