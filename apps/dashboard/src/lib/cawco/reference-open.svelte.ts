/**
 * A press on an artifact's chip, a pin's or a decision card's (core
 * references.ts): the artifact comes to the front of the panel of the
 * session whose conversation the chip stands in when that session holds it
 * (its own, one it made, or its delegation tree's), else of its own
 * session's, which opens as a tab beside the one on screen (on a phone in
 * its place, Back returning), as it does from a chip that stands in no
 * conversation (a task's page, a routine's, a project's): the hub's show answers which (hub
 * artifacts/service.ts `show`), every view of that panel follows it, the
 * phone's sheet too, and the pane holding it opens it at the place the chip
 * names once its page is ready (artifact-names.svelte.ts `askOpen`). A
 * project's setup page, which no panel or tab opens, goes to its project's
 * page at the page and the card (core `setupPageAt`), which draws it where it stands: in Decisions at the card,
 * or the board's draft while the project is not set up and no card is
 * named (setup-progress.ts `setupLandsOnBoard`, core `setupLanding`). A
 * press made before the chip knew what it names waits for the hub's word,
 * so the first press lands.
 */
import { artifactStopHref, setupPageAt } from "@cawco/core/artifact-needs";
import { Backoff, type BackoffPolicy } from "@cawco/core/backoff";
import { z } from "zod";
import { failureClause, unreachable } from "#lib/platform/hub-read.js";
import { goto } from "$app/navigation";
import { page } from "$app/state";
import {
  artifactNamed,
  artifactNamedNow,
  askOpen,
  type OpenAt,
} from "./artifact-names.svelte";
import { barGlass } from "./bar-glass.svelte";
import { treeFile } from "./files/tree-file";
import { lightbox } from "./lightbox/lightbox-state.svelte";
import { isSetupPage, lastPress, openInPanel } from "./preview/open-in-panel";
import { askPlan, type Thing } from "./reference-things.svelte";
import { refusals } from "./refusals.svelte";
import { standBeside } from "./tasks/beside.svelte";

/** The decision card `at` names, which a project's setup page lands at (core `setupLanding`). */
const cardOf = (at: OpenAt): string | null => ("card" in at ? at.card : null);

/**
 * Artifact `id` opened in the panel at `at`: the panel of `here`, the
 * session whose conversation the chip was pressed in (session-here.ts),
 * where there is one and it holds the artifact (owns it, made it, or its
 * delegation tree does), so it opens on the session on screen; else the
 * panel of the session it belongs to, which the hub's answer opens as a
 * tab beside the one on screen (preview/open-in-panel.ts). With no `here`
 * no panel is on screen, so it goes to the address that opens it in its
 * session's (core `artifactStopHref`), as a Needs-you row's does: shown in
 * that panel alone, it opened where nobody was looking. Answers the hub's refusal in the
 * error formula, for the chip that was pressed to say beside itself with
 * Try again (never a toast: DESIGN.md, The Work Outlives Its Surface Rule),
 * or null once it opened.
 */
export async function openReference(
  id: string,
  at: OpenAt,
  here?: string
): Promise<string | null> {
  const named = await artifactNamedNow(id);
  if (!named) {
    return "It was not opened: the hub holds nothing by that link now.";
  }
  // A project's setup page opens in no panel and no tab of its own: its
  // project's page draws it, from wherever the chip stands. Through the
  // hub's show it was refused for any session but the page's own (a newer
  // conversation's chip), and from the project's own page went nowhere.
  if (isSetupPage(named) && named.project) {
    await goto(setupPageAt(named.project, cardOf(at)));
    return null;
  }
  if (here === undefined) {
    await goto(artifactStopHref(named.instanceId, id, at));
    return null;
  }
  askOpen(id, at);
  try {
    await openInPanel(here, id, { at });
    return null;
  } catch (error) {
    return `${named.name} was not opened: ${failureClause(error)}. The panel stays as it was.`;
  }
}

/** What every artifact's refused open is kept under. */
const OPEN_REFUSED = "artifact-open:";
/** Where an artifact's refused open is said: its Needs-you row and its notice (refusals.svelte.ts). */
export const artifactOpenKey = (id: string): string => `${OPEN_REFUSED}${id}`;

/** What a refused open asked for, kept as data for Try again. */
const AskedOpen = z.object({
  at: z.union([
    z.object({ pin: z.number() }),
    z.object({ card: z.string() }),
    z.object({ change: z.string() }),
    z.object({ top: z.literal(true) }),
  ]),
  id: z.string(),
  instanceId: z.string(),
});

/**
 * The refused open that brought the person to session `instanceId`'s panel
 * and left it on its Files, which say it (FilesHere): an artifact that
 * waits on nobody has no Needs-you row to say it on. With Try again, which
 * asks for the same open.
 */
export const openRefusedIn = (
  instanceId: string
): { again: () => Promise<unknown>; key: string; reason: string } | null => {
  for (const [key, { asked, reason }] of refusals.under(OPEN_REFUSED)) {
    const open = AskedOpen.safeParse(asked).data;
    if (open?.instanceId === instanceId) {
      const { at, id } = open;
      return { again: () => openArtifactIn(instanceId, id, at), key, reason };
    }
  }
  return null;
};

/** A hub that didn't answer, as while it restarts, asked again to open what an address names: about half a minute, past a restart, before it is said. Our calls. */
const AWAY_ASKS: BackoffPolicy = {
  firstMs: 500,
  mostMs: 4000,
  giveUp: { afterMs: 30_000 },
};

/** {@link openInPanel}, asked again while the hub doesn't answer, unless another press takes the panel meanwhile. */
const openOnceHub = async (
  instanceId: string,
  id: string,
  at: OpenAt
): Promise<void> => {
  const away = new Backoff(AWAY_ASKS);
  for (;;) {
    try {
      await openInPanel(instanceId, id, { at });
      return;
    } catch (error) {
      const step = unreachable(error) ? away.failed() : null;
      if (step?.kind !== "wait") {
        throw error;
      }
      const mine = lastPress(instanceId);
      await new Promise((resolve) => setTimeout(resolve, step.ms));
      if (lastPress(instanceId) !== mine) {
        return;
      }
    }
  }
};

/**
 * Artifact `id` in session `instanceId`'s panel, opened at `at`: a
 * Needs-you row's or notice's press, and its address
 * (`?artifact=<id>&stop=…`, core `artifactStopHref`) wherever it is
 * followed from. The hub's refusal is kept at {@link artifactOpenKey}, where
 * the row and the session's Files ({@link openRefusedIn}) say it with Try again (never a toast), and answered; null once
 * it opened, which takes a refusal said before away.
 */
export async function openArtifactIn(
  instanceId: string,
  id: string,
  at: OpenAt
): Promise<string | null> {
  const key = artifactOpenKey(id);
  askOpen(id, at);
  try {
    await openOnceHub(instanceId, id, at);
    refusals.delete(key);
    return null;
  } catch (error) {
    const title = artifactNamed(id)?.title ?? "The artifact";
    const reason = `${title} was not opened: ${failureClause(error)}. The panel stays as it was.`;
    refusals.set(key, { reason, asked: { instanceId, id, at } });
    return reason;
  }
}

/**
 * A thing's chip pressed (a task's, a to-do's, a plan's, a step's, a
 * routine's, a project's, a machine's). A task or a to-do pressed in a
 * conversation (`beside`, the session it stands in: tasks/beside.svelte.ts
 * `besideHere`) stands beside it, at the to-do, in place of any task that
 * stood there, and the conversation stays on screen (DESIGN.md, The Open
 * Page Rule). Elsewhere it opens its page: a task or a to-do its project's
 * page at it (`?task=`, `&todo=`), which opens its own side card. A plan or
 * a step opens over its session's composer, at the step; a machine opens
 * the machines onto its row, where the dashboard keeps them (a card
 * from its chip, a phone's sidebar); a file opens over the page as what it
 * is, read out of its tree (lightbox); an artifact (a design folder's workspace) opens
 * where a chip of it opens: from `here`, the session whose conversation the
 * chip stands in (session-here.ts).
 */
export async function openThing(
  thing: Thing,
  beside?: string | null,
  here?: string,
  /** The chip pressed, which the machines open from. */
  from: HTMLElement | null = null
): Promise<void> {
  const { place } = thing;
  if ("machines" in place) {
    barGlass.showMachine(place.machines, from);
    return;
  }
  if ("file" in place) {
    const { path, tree } = place.file;
    lightbox.open({ kind: "file", path, source: treeFile(tree, path) });
    return;
  }
  if ("artifact" in place) {
    await openReference(place.artifact, { top: true }, here);
    return;
  }
  if ("plan" in place) {
    askPlan(place.plan, place.step);
    const at = `/session/${encodeURIComponent(place.plan)}`;
    if (page.url.pathname !== at) {
      await goto(at);
    }
    return;
  }
  if (place.task && beside) {
    standBeside(beside, place.task);
    return;
  }
  await goto(place.href);
}
