/**
 * Any other folder on the computer, or a repository cloned for the work,
 * picked in New Session's own Location (OtherFolder's popover on a desk,
 * FolderSheet on a phone). What is typed there is the picker's until it is
 * taken, so the cards stay as they are meanwhile.
 */
import { isGitUrl } from "@cawco/core/protocol";
import { MediaQuery } from "svelte/reactivity";
import { SHEET_QUERY } from "#lib/hooks/is-mobile.svelte.js";
import type { LocationFields } from "../spawn/LocationSection.svelte";
import { underHome } from "./found";
import type { Onboarding } from "./onboarding-flow.svelte";

const phone = new MediaQuery(SHEET_QUERY);

export class OtherFolder {
  /** It stands open: the sheet or the popover, whichever the screen has. */
  open = $state(false);
  #mode = $state<"dir" | "repo">("dir");
  #dir = $state("");
  #repo = $state("");
  /** The folder it opened on. */
  #from = "";
  readonly #flow: Onboarding;

  constructor(flow: Onboarding) {
    this.#flow = flow;
  }

  /** A phone picks in a sheet of its own. */
  get sheet(): boolean {
    return phone.current;
  }

  /** Opens on the clone picked, else on the folder the work goes to. */
  show(): void {
    const { cloning, home, folder, draft } = this.#flow;
    this.#mode = cloning ? "repo" : "dir";
    this.#repo = cloning ?? "";
    this.#dir = underHome(cloning ? draft.cwd : (folder?.path ?? "~"), home);
    this.#from = this.#dir;
    this.open = true;
  }

  /** Puts it away with nothing taken. */
  away(): void {
    this.open = false;
  }

  /** Takes what it names, and puts it away. */
  take(): void {
    const dir = this.#dir.trim();
    if (this.#mode === "repo") {
      if (isGitUrl(this.#repo)) {
        this.#flow.clone(this.#repo.trim(), dir);
      }
    } else if (dir) {
      this.#flow.pickFolder(dir);
    }
    this.open = false;
  }

  /** The desk's popover pressed away: what was changed in it is taken, as New Session's chip takes it. */
  leave(): void {
    if (this.#mode === "repo" || this.#dir !== this.#from) {
      this.take();
    } else {
      this.away();
    }
  }

  /** What Location edits. */
  get location(): LocationFields {
    const flow = this.#flow;
    return {
      dir: this.#dir,
      informational: true,
      locked: false,
      machineId: flow.machine?.machineId ?? "",
      machineName: flow.machineName,
      mode: this.#mode,
      ondir: (dir) => {
        this.#dir = dir;
      },
      // A clone goes beside the person's other folders, never into the one
      // picked.
      onmode: (mode) => {
        this.#mode = mode;
        this.#dir = underHome(
          mode === "repo" ? flow.beside : (flow.folder?.path ?? "~"),
          flow.home
        );
      },
      onoverride: () => undefined,
      onrepo: (repo) => {
        this.#repo = repo;
      },
      reading: "",
      repo: this.#repo,
    };
  }
}
