/**
 * The app's one way to ask before doing (the kit's Asker, ui/ask-first),
 * in the page: a question asked beside the row or the control that asked
 * it (DESIGN.md, The Open Page Rule); one asked from a floating surface is
 * asked in the surface itself (the kit's AskFirst). No
 * scrim, no hold, the rest of the page live: the person can scroll, read or
 * press something else, and the question waits where it was asked, its
 * named things following the system while it stands.
 *
 *   const asker = new Asker<AskHereRequest>();
 *   await asker.ask({ at: row.id, title: "Remove X?", … });
 *   <AskHere {asker} at={row.id} />
 *
 * The confirm button starts `run` and stays pending until it ends; work that
 * throws keeps the question with its refusal under it, so `run` reports a
 * failure by throwing, not by toasting and returning.
 *
 * `items` names what the action reaches when that is the decision: only for
 * a heavy action that reaches several things (a run's live steps, a
 * machine's sessions, the tasks a stage set strands, the machines holding a
 * skill). It is read live, so a session that ends while the question stands
 * shows it. A single delete names its one thing in words.
 */
import type { CawStatus } from "@cawco/core/project-conversation";
import type { Component } from "svelte";
import type { SVGAttributes } from "svelte/elements";
import type { AskFirstRequest } from "#lib/components/ui/ask-first/index.js";
import type { MarkStatus } from "./TreeMark.svelte";

/** A question asked on a row or a page, unfolding in place under the control that asked (AskHere). */
export interface AskHereRequest extends AskFirstRequest {
  /** Which control asked: the `<AskHere>` given the same `at` draws it. */
  at: string;
  /** What the action reaches, named, read live while the question stands. */
  items?: () => AskItem[];
}

/** One thing a question names as reached by the action. */
export interface AskItem {
  id: string;
  /** How it leads its row: a session's mark, a machine's OS mark, or a glyph. */
  lead:
    | {
        kind: "session";
        /** The harness it runs on, whose mark leads it (null: the neutral mark). */
        agent: string | null;
        status?: MarkStatus;
        /** A project conversation's Caw status, its face (session-status.ts `cawOf`). */
        caw?: CawStatus | null;
      }
    | { kind: "machine"; os: string }
    | { kind: "glyph"; icon: Component<SVGAttributes<SVGSVGElement>> };
  /** The item it hangs under, as a delegate under its lead. */
  parentId?: string | null;
  /** What it is doing now, in a word ("Working", "Idle", "Plan"). */
  status?: string;
  title: string;
}
