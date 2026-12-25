/**
 * An artifact the person pressed, opened in a session's panel: the one path
 * of every press (Library's cards, a reference's chip, a tool row, a reply's
 * block, a Needs-you row, Jump, the composer's Dock). The panel stands on
 * the pressed artifact from the press, waiting for its page as it waits for
 * any (stores/previews.svelte.ts `openingIn`), and the hub's frame takes the
 * place once its machine is reached. A refusal puts back what the panel
 * showed and is the caller's to say; a later press in the same panel takes
 * it over, and the earlier one has nothing left to say.
 *
 * An artifact this session's panel doesn't hold (hub access.ts `inPanelOf`)
 * goes where the hub's answer says, the panel left as it was: the session
 * that holds it, opened as a tab beside the one on screen with the artifact
 * in front of its panel at `at` (core `artifactStopHref`), or a project's
 * setup page where it lands (core `setupLanding`).
 */
import { type ArtifactPlace, SETUP_PAGE } from "@cawco/core/artifact-needs";
import type { PreviewFrame } from "@cawco/core/frames";
import { goto } from "$app/navigation";
import { opensHere, showArtifact } from "../artifact-api";
import { artifactNamedNow, type NamedArtifact } from "../artifact-names.svelte";
import {
  openingIn,
  openingSoon,
  previewsStore,
  revealPreview,
} from "../stores/previews.svelte";

/** An artifact as the press that opens it knows it. */
type Pressed = Omit<PreviewFrame["artifact"], "id"> & { project?: string };

/** Whether `named` is a project's setup page, which opens in no panel (hub artifacts/access.ts `boardOf`). */
export const isSetupPage = (
  named: Pick<NamedArtifact, "kind" | "name" | "project">
): boolean =>
  named.kind === "page" &&
  named.name === SETUP_PAGE &&
  named.project !== undefined;

/** The newest press for each session's panel: one overtaken while the hub said what it names opens nothing. */
const newest = new Map<string, symbol>();

/** The newest press for session `instanceId`'s panel: another since is a later one's. */
export const lastPress = (instanceId: string): symbol | undefined =>
  newest.get(instanceId);

/** What the panel of `instanceId` stands on for artifact `id`; null when it opens elsewhere, or the hub can't say. */
async function pressedIn(
  instanceId: string,
  id: string
): Promise<Pressed | null> {
  const named = await artifactNamedNow(id);
  if (!named || isSetupPage(named)) {
    return null;
  }
  return named.instanceId === instanceId || (await opensHere(instanceId, id))
    ? named
    : null;
}

/**
 * Artifact `id` in session `instanceId`'s panel, opened at `at`. `listed`:
 * the artifact as the caller lists it for this session, so the panel stands
 * on it in the press's own frame; left out, the hub says what it is first.
 * Answers where it opened, this panel or a page; the hub's refusal is
 * thrown.
 */
export async function openInPanel(
  instanceId: string,
  id: string,
  { at = { top: true }, listed }: { at?: ArtifactPlace; listed?: Pressed } = {}
): Promise<"page" | "panel"> {
  const press = Symbol(id);
  newest.set(instanceId, press);
  const overtaken = () => newest.get(instanceId) !== press;
  const known = listed ?? (await pressedIn(instanceId, id));
  if (overtaken()) {
    return "panel";
  }
  const front = previewsStore.previews[instanceId];
  if (
    front?.state === "open" &&
    front.artifact.id === id &&
    (!front.opening || openingSoon(instanceId))
  ) {
    // Already in front, or on its way there in good time: no show to load it again.
    revealPreview(instanceId);
    return "panel";
  }
  const opening =
    known && !isSetupPage(known)
      ? openingIn(
          instanceId,
          {
            id,
            kind: known.kind,
            name: known.name,
            title: known.title,
            ...(known.ask ? { ask: known.ask } : {}),
          },
          known.project
        )
      : null;
  if (opening) {
    revealPreview(instanceId);
  }
  try {
    const shown = await showArtifact(instanceId, id, at);
    if (shown === "passed") {
      // The panel went on to a newer show, from here or another screen.
      opening?.undo();
      return "panel";
    }
    if (shown !== "shown") {
      opening?.undo();
      if (!overtaken()) {
        await goto(shown.href);
      }
      return "page";
    }
    if (opening) {
      opening.answered();
    } else {
      revealPreview(instanceId);
    }
    return "panel";
  } catch (error) {
    if (opening && !opening.undo()) {
      // A later press has the panel: this one's refusal is about nothing on screen.
      return "panel";
    }
    throw error;
  }
}
