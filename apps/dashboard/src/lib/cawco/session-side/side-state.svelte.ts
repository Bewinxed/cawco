/**
 * Whether each conversation's own pane is open, and on which tab (tsk-710):
 * kept per conversation once the person has opened or put it away, absent
 * before. Absent, the pane stays away until the conversation makes an
 * artifact, and opens by itself then; changes alone never open it (the
 * owner, 2026-12-22: "it should not open at all unless i toggle it on, and
 * its first show-up should be when artifacts are created"). Kept, it stands
 * as it was left. One localStorage document, the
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
function keptPane(viewId: string): KeptPane | null {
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

/** The pane's tabs with something in them, in the switch's order: what it holds (side-data.svelte.ts), and whether a task stands beside the conversation. */
export function sideTabsOf(
  data: {
    readonly hasChanges: boolean;
    readonly hasFiles: boolean;
    readonly preview: boolean;
  },
  task: boolean
): SideTab[] {
  return SIDE_TABS.filter((tab) => {
    switch (tab) {
      case "preview":
        return data.preview;
      case "changes":
        return data.hasChanges;
      case "files":
        return data.hasFiles;
      case "task":
        return task;
      default:
        return tab satisfies never;
    }
  });
}

/** How a conversation's pane stands, wherever it does. */
export interface PaneStand {
  /** How the person left it; null before they opened or put it away. */
  kept: KeptPane | null;
  /** It is open: something to show, and not put away. */
  open: boolean;
  /**
   * The tab on show: the one last chosen while it has something in it, else
   * the first that has. Put away, or with nothing to show, it stays the one
   * chosen, which the pane draws while it closes: a preview closed with its
   * pane slides out with its page.
   */
  shown: SideTab;
}

/** The tab a pane nobody has opened or put away shows: what it made, where an artifact opened it, else the first with something in it. */
const firstShown = (
  tabs: readonly SideTab[],
  madeArtifact: boolean
): SideTab | undefined =>
  (madeArtifact
    ? tabs.find((tab) => tab === "preview" || tab === "files")
    : undefined) ?? tabs[0];

/**
 * How the pane of conversation `viewId` stands while `tabs` have something
 * in them: the one decision of whether it is open and on which tab, for the
 * pane itself (SideSplit) and the bar's toggle (Shell).
 */
export function paneStandOf(
  viewId: string,
  tabs: readonly SideTab[],
  madeArtifact: boolean
): PaneStand {
  const kept = keptPane(viewId);
  return {
    kept,
    open: tabs.length > 0 && (kept ? kept.away !== true : madeArtifact),
    shown:
      kept && (tabs.includes(kept.tab) || kept.away)
        ? kept.tab
        : (firstShown(tabs, madeArtifact) ?? kept?.tab ?? "preview"),
  };
}

/**
 * Keeps the pane of conversation `viewId`, standing as `stand`, put away or
 * open. On the tab it was left on, whatever stands in for it: pressed before
 * what that tab holds has been read, the one standing in was kept in its
 * place.
 */
export function keepPaneOpen(
  viewId: string,
  { kept, shown }: PaneStand,
  open: boolean
): void {
  const tab = kept?.tab ?? shown;
  const from = kept?.from;
  keepPane(viewId, open ? { tab, from } : { tab, from, away: true });
}
