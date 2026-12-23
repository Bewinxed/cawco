/**
 * A framed page's links answered (core reference-faces.ts `PageLinks`):
 * the `cawco:` references its program's words name, and the artifacts its
 * Canvas and Preview pieces show. They are the product's, as the hub read
 * them off the program it checked and keeps (`artifactLinks`), for the
 * artifact its host says it frames. Nothing the frame says adds to them;
 * what the frame says only asks for them to be read again (its load, a
 * change to its doc, which a revision is). An artifact that keeps no
 * program has none, so its frame is said no faces and opens nothing here.
 *
 * Each reference has its face said to the frame as the pane's host reads
 * it now (pane-fleet.ts `PaneLinks.faces`), again whenever one changes. The
 * frame's two asks to open are answered on one path ({@link heard}), by the
 * host: a reference opens as its chip pressed there opens (`follow`; a task
 * or a to-do beside the conversation the page stands in, read from its
 * context as the class is made), an artifact where a chip of it opens
 * (`openArtifact`), from the panel of `here`; a reference or an artifact
 * outside the page's links is refused with a sentence.
 *
 * The host's faces load once the page names a reference: a page that names
 * none never loads them.
 */
import { isRecord } from "@cawco/core/is-record";
import {
  type PageLinks,
  REFERENCE_FACES,
  type ReferenceFace,
} from "@cawco/core/reference-faces";
import { decisionsWords } from "@cawco/core/words/decisions";
import { untrack } from "svelte";
import { artifactLinks } from "../artifact-api";
import { besideHere } from "../tasks/beside-here";
import { wakeAhead } from "../wake-ahead";
import type { PaneLinks } from "./pane-fleet";
import {
  previewNearArtifact,
  previewOpenArtifact,
  previewOpenReference,
} from "./wire";

/** What the frame says that asks for the links to be read again: its overlay joined, its doc changed. */
const READ_AGAIN = new Set(["cawco:ready", "cawco:doc"]);

/** An ask of the frame's to open something: what it names, whether the page links to it, the refusal if not, and the open. */
interface Opening {
  id: number | string;
  linked: (links: PageLinks) => boolean;
  open: () => Promise<string | null>;
  refusal: string;
}

export class FrameLinks {
  /** The page's links, for the artifact they were read for. */
  #links = $state.raw<(PageLinks & { artifact: string }) | null>(null);
  /** Each reference's face as the host reads it, once the page names one and the host reads faces. */
  #faceOf = $state.raw<((href: string) => ReferenceFace | null) | null>(null);
  /** The faces last said, as JSON: the same faces are not said twice. */
  #said = "";
  /** Whether a read of the links is out, and whether another was asked meanwhile. */
  readonly #reads: { out: boolean; again: boolean } = {
    out: false,
    again: false,
  };
  readonly #post: (message: object) => void;
  readonly #here: () => string | undefined;
  /** The conversation the page stands in, which a task chip in it stands its task beside; none in an artifact's own tab. */
  readonly #beside = besideHere();
  readonly #artifact: () => string | null;
  readonly #host: PaneLinks;

  /**
   * Made where a component starts (its context is read then), for the
   * artifact `artifact` names (its host's own word, never the frame's): its
   * faces are said while it stands, and its asks opened by `host`.
   */
  constructor(
    post: (message: object) => void,
    here: () => string | undefined,
    artifact: () => string | null,
    host: PaneLinks
  ) {
    this.#post = post;
    this.#here = here;
    this.#artifact = artifact;
    this.#host = host;
    $effect(() => {
      if (this.#artifact()) {
        untrack(() => this.#read());
      }
    });
    $effect(() => {
      const faceOf = this.#faceOf;
      const links = this.#links;
      if (!(faceOf && links) || links.artifact !== this.#artifact()) {
        return;
      }
      const faces = Object.fromEntries(
        links.references.map((href) => [href, faceOf(href)])
      );
      const said = JSON.stringify(faces);
      if (said === this.#said) {
        return;
      }
      this.#said = said;
      untrack(() => this.#post({ type: REFERENCE_FACES, faces }));
    });
  }

  /** Reads the links again for the artifact framed now; a read asked while one is out runs once it ends. */
  async #read(): Promise<void> {
    const artifact = this.#artifact();
    if (!artifact) {
      return;
    }
    if (this.#reads.out) {
      this.#reads.again = true;
      return;
    }
    this.#reads.out = true;
    try {
      const links = await artifactLinks(artifact);
      // A frame loaded again hears every face again.
      this.#said = "";
      this.#links = { ...links, artifact };
      if (links.references.length > 0 && this.#host.faces) {
        this.#faceOf = await this.#host.faces();
      }
    } catch (error) {
      const why = error instanceof Error ? error.message : String(error);
      console.error(`[cawco] reading ${artifact}'s links failed: ${why}`);
    } finally {
      this.#reads.out = false;
    }
    if (this.#reads.again) {
      this.#reads.again = false;
      await this.#read();
    }
  }

  /** The frame's ask to open something, as one shape; null when `data` is none. */
  #opening(data: unknown): Opening | null {
    const reference = previewOpenReference(data);
    if (reference) {
      return {
        id: reference.id,
        linked: (links) => links.references.includes(reference.href),
        refusal: decisionsWords.referenceNotOnPage,
        open: () =>
          this.#host.follow(reference.href, this.#here(), this.#beside?.()),
      };
    }
    const artifact = previewOpenArtifact(data);
    if (artifact) {
      return {
        id: artifact.id,
        linked: (links) => links.artifacts.includes(artifact.artifact),
        refusal: decisionsWords.artifactNotOnPage,
        open: () => this.#host.openArtifact(artifact.artifact, this.#here()),
      };
    }
    return null;
  }

  /**
   * Whether `data`, heard from the frame, was an ask to open a reference or
   * an artifact: answered, opened only when the page's links hold it; or its
   * word that the person came to what opens one, whose stage starts waking. Its
   * load and its doc's changes read the links again, and are left for the
   * host to hear too.
   */
  heard(data: unknown): boolean {
    const type = isRecord(data) ? data.type : undefined;
    if (typeof type === "string" && READ_AGAIN.has(type)) {
      this.#read();
      return false;
    }
    const near = previewNearArtifact(data);
    if (near !== null) {
      if (this.#links?.artifacts.includes(near)) {
        wakeAhead(near);
      }
      return true;
    }
    const opening = this.#opening(data);
    if (!opening) {
      return false;
    }
    const links = this.#links;
    const answer = (result: string | null) =>
      this.#post({ jsonrpc: "2.0", id: opening.id, result });
    if (
      !links ||
      links.artifact !== this.#artifact() ||
      !opening.linked(links)
    ) {
      answer(opening.refusal);
      return true;
    }
    opening.open().then(answer);
    return true;
  }
}
