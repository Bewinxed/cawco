/**
 * The composer's `/` menu: typing `/` at the start of a word opens a menu
 * above the input of what the session offers, driven from the field's own
 * keyboard so focus never leaves the message being written. (`@` is the
 * field's own: MentionField opens the @ menu.)
 */

import type { AvailableCommand } from "@cawco/core/fleet";
import { flushSync, untrack } from "svelte";
import { whenIdle } from "#lib/platform/idle-build.svelte.js";
import { track } from "#lib/platform/track.js";
import { cleanDetail } from "../command-detail";
import type MentionField from "../find/MentionField.svelte";
import type { ComposerDraft } from "./composer-draft.svelte";

/** A `/` or `@` token stops being typed as one the moment it holds whitespace. */
const TOKEN_WHITESPACE = /\s/u;

/** One row of the menu, whichever sigil opened it. */
interface Entry {
  detail?: string;
  /** Command.Item's value, and what the highlight is tracked by. */
  id: string;
  /** What replaces the typed token, sigil included. */
  insert: string;
  /** Which `/` family it belongs to — the menu is sectioned by this. */
  kind?: AvailableCommand["type"];
  label: string;
  /** The plugin or MCP server it came from, shown as a quiet origin tag. */
  source?: string;
}

/** One titled section of the menu. */
interface Section {
  entries: Entry[];
  heading: string;
  key: string;
}

/**
 * Which section a command belongs to. A plugin-heavy session's `/` list is
 * almost entirely namespaced (`interfaces:better-ui`, `code-foundations:build`)
 * — grouping by the four coarse families would file them all under one
 * "Commands" heading, which is the mess. So the section is the command's
 * SOURCE when it has one: its plugin, or the MCP server that lent it. Skills
 * and bare built-ins, which carry no namespace, keep their family name.
 *
 * `rank` orders the sections: skills first, then plugins (by name), then the
 * built-ins, then MCP servers (by name).
 */
function sectionMeta(entry: Entry): {
  key: string;
  heading: string;
  rank: number;
  sub: string;
} {
  if (entry.kind === "skill") {
    return { key: "skills", heading: "Skills", rank: 0, sub: "" };
  }
  if (entry.kind === "mcp") {
    const server = entry.source ?? "";
    return {
      key: `mcp:${server}`,
      heading: server || "MCP",
      rank: 3,
      sub: server,
    };
  }
  if (entry.source) {
    return {
      key: `src:${entry.source}`,
      heading: entry.source,
      rank: 1,
      sub: entry.source,
    };
  }
  if (entry.kind === "builtin") {
    return { key: "builtin", heading: "Built-in", rank: 2, sub: "" };
  }
  return { key: "commands", heading: "Commands", rank: 1, sub: "" };
}

/**
 * The name a row shows. Under a source heading the namespace is redundant, so
 * `interfaces:better-ui` reads as `/better-ui` beneath "interfaces", and an
 * MCP prompt drops its `mcp__server__` prefix. The value inserted keeps the
 * full name — only the label is shortened.
 */
function displayLabel(name: string, source?: string): string {
  if (name.startsWith("mcp__")) {
    const rest = name.split("__").slice(2).join("__");
    return `/${rest || name}`;
  }
  if (source && name.startsWith(`${source}:`)) {
    return `/${name.slice(source.length + 1)}`;
  }
  return `/${name}`;
}

export interface SlashMenuParts {
  /** What this session offers behind `/`. */
  commands: () => AvailableCommand[];
  draft: () => ComposerDraft;
  field: () => HTMLDivElement | null;
  /** Its list's id, its own on a page with other composers: each row's starts with it. */
  id: string;
  /** The list, which scrolls. */
  list: () => HTMLElement | null;
  mentionField: () => ReturnType<typeof MentionField> | undefined;
  /** Fired when the `/` menu opens, so the session can be re-asked what it has. */
  onmenu: () => void;
  /** Its kept list is shown on the stack: from the update it opens until it has folded back into the pill (ComposerStack `straight`). */
  shown: () => boolean;
}

export class SlashMenu {
  /**
   * The prose a row shows. Plugin descriptions often lead with their own name in
   * parens — `(code-foundations) Execute…` — which is exactly the section heading
   * above the row, so it is stripped here rather than printed twice.
   */
  /** Where the caret is, so the token under it can be found on every keystroke. */
  caret = $state(0);
  /** Dismissed with Escape: the token is still there, the menu is not. */
  dismissed = $state(false);
  highlight = $state("");
  readonly #parts: SlashMenuParts;
  /**
   * The `/…` the caret sits in the middle of, or null. (`@` is the field's
   * own: MentionField opens the @ menu.)
   *
   * A sigil only opens a menu at the start of a word — mid-token it is a path
   * separator, which the reader is entitled to type without a menu landing
   * on top of it.
   */
  readonly token = $derived.by((): { query: string; from: number } | null => {
    const { text } = this.#parts.draft();
    const at = Math.min(this.caret, text.length);
    const before = text.slice(0, at);
    const start =
      Math.max(before.lastIndexOf(" "), before.lastIndexOf("\n")) + 1;
    const word = before.slice(start);
    // A skill already drawn as its chip is no longer being typed.
    if (!word.startsWith("/") || this.#parts.mentionField()?.chipAt(start)) {
      return null;
    }
    const query = word.slice(1);
    // A token with whitespace in it is no longer being typed as one.
    if (TOKEN_WHITESPACE.test(query)) {
      return null;
    }
    return { query, from: start };
  });
  /** Every command, as a row, in the order the list draws them: what a `/` alone opens on. */
  readonly #rows: Entry[] = $derived.by(() => {
    const rows = this.#parts.commands().map((command) => ({
      id: `/${command.name}`,
      insert: `/${command.name}`,
      // The source is the section heading now, so the row shows the short
      // name, then its prose or argument shape — never the word "builtin"
      // as a stand-in description.
      label: displayLabel(command.name, command.source),
      detail: cleanDetail(
        command.description,
        command.argumentHint,
        command.source
      ),
      kind: command.type,
      source: command.source,
    }));
    const placed = rows.map((row) => ({ row, at: sectionMeta(row) }));
    return placed
      .sort(
        (a, b) =>
          a.at.rank - b.at.rank ||
          a.at.sub.localeCompare(b.at.sub) ||
          a.at.heading.localeCompare(b.at.heading)
      )
      .map(({ row }) => row);
  });
  /** The rows the token typed matches, each the same row `#rows` holds. */
  readonly entries = $derived.by((): Entry[] => {
    const active = this.token;
    if (!active) {
      return [];
    }
    const needle = active.query.toLowerCase();
    return this.#rows.filter(
      (row) =>
        !needle ||
        row.id.toLowerCase().includes(needle) ||
        row.label.toLowerCase().includes(needle)
    );
  });
  /** What the list last drew. */
  #drawn: Entry[] = [];
  /**
   * Every command, as the kept list holds them while it is away: taken in
   * while the page is idle after they change, never in the update that
   * changed them. A group's one composer is lent to whichever conversation
   * is in front, and two conversations rarely offer the same commands (279
   * and 291 of them, every row's place moved, measured on the live
   * dashboard 2026-12-29), so taken in at once, every tab switch built the
   * whole list again, out of sight, in the switch's own update. A `/` typed
   * before the idle has come opens on its matches, built as it opens.
   */
  #kept = $state.raw<Entry[]>([]);
  /**
   * What the kept list draws (Composer's `data-slot="menu"`): the matches
   * while it is open; what it last drew while it folds back into the pill,
   * so its rows hold still; and every command once it is away (`#kept`),
   * so a `/` alone opens on rows already built.
   */
  readonly listed = $derived.by((): Entry[] => {
    if (this.open) {
      this.#drawn = this.entries;
    } else if (!this.#parts.shown()) {
      this.#drawn = this.#kept;
    }
    return this.#drawn;
  });
  /**
   * The entries cut into titled sections, by source — one heading per plugin
   * and per MCP server, with skills and built-ins under their family name —
   * in the order the rows stand (`#rows`). A section with no rows is never
   * emitted.
   */
  readonly sections = $derived.by((): Section[] => {
    if (this.listed.length === 0) {
      return [];
    }
    const groups = new Map<
      string,
      { heading: string; rank: number; entries: Entry[] }
    >();
    for (const entry of this.listed) {
      const meta = sectionMeta(entry);
      const bucket = groups.get(meta.key);
      if (bucket) {
        bucket.entries.push(entry);
      } else {
        groups.set(meta.key, {
          heading: meta.heading,
          rank: meta.rank,
          entries: [entry],
        });
      }
    }
    return [...groups.values()].map((group) => ({
      key: `${group.rank}:${group.heading}`,
      heading: group.heading,
      entries: group.entries,
    }));
  });
  readonly open = $derived(!this.dismissed && this.entries.length > 0);
  /**
   * A DOM id per visible row, so the field can point `aria-activedescendant`
   * at the highlighted one. A screen reader on a combobox reads the active
   * descendant, not the input's value — without this the menu is invisible to
   * it, however well the arrow keys work. Keyed by position in the filtered
   * list, which is unique where the entry's own id (`/foo`, `@bar`) is not a
   * safe id token.
   */
  readonly domIds = $derived(
    new Map(
      this.listed.map((entry, index) => [
        entry.id,
        `${this.#parts.id}-${index}`,
      ])
    )
  );
  readonly activeDescendant = $derived(
    this.open ? this.domIds.get(this.highlight) : undefined
  );
  #opened = false;

  constructor(parts: SlashMenuParts) {
    this.#parts = parts;

    // The commands taken into the kept list once the page is idle (`#kept`).
    $effect(() => {
      const rows = this.#rows;
      return whenIdle(() => {
        this.#kept = rows;
      });
    });

    /**
     * A composer handed another conversation's draft starts that draft with
     * its menu closed: the caret this one last noted was in the other text.
     */
    $effect.pre(() => {
      track(parts.draft());
      untrack(() => {
        this.dismissed = true;
        this.caret = parts.draft().text.length;
      });
    });

    $effect(() => {
      const open = this.token !== null;
      const rising = open && !this.#opened;
      this.#opened = open;
      if (rising) {
        untrack(() => parts.onmenu());
      }
    });

    // What is typed lights its first match, as the @ menu's does (MentionState
    // `type`), opened included: the row lit for other words may still match,
    // far down the list. New commands under the same words leave the row the
    // person moved to lit, while it is there. Enter picks the lit row, so it
    // is brought into view each time the list changes.
    let typed: string | null = null;
    $effect(() => {
      const { entries } = this;
      const query = this.open ? (this.token?.query ?? null) : null;
      untrack(() => {
        const changed = query !== typed;
        typed = query;
        if (query === null) {
          return;
        }
        if (changed || !entries.some(({ id }) => id === this.highlight)) {
          this.highlight = entries[0].id;
        }
        this.#bringIntoView();
      });
    });
  }

  /**
   * The caret may have moved (a click, a key, an input): where it is now. A
   * click or an input asks for the menu again, and so does a key that moved
   * the caret; one that did not (Esc's own release) leaves it dismissed.
   */
  noteCaret(asked: boolean): void {
    const caret = this.#parts.mentionField()?.selection()[0] ?? 0;
    if (asked || caret !== this.caret) {
      this.dismissed = false;
    }
    this.caret = caret;
  }

  /** Puts the chosen row where the token was, with a space after it. */
  choose(entry: Entry): void {
    const active = this.token;
    if (!active) {
      return;
    }
    const draft = this.#parts.draft();
    const end = Math.min(this.caret, draft.text.length);
    draft.text = `${draft.text.slice(0, active.from)}${entry.insert} ${draft.text.slice(end)}`;
    const next = active.from + entry.insert.length + 1;
    this.dismissed = true;
    // The field draws the new text now, and the caret is set in it before
    // the next key: set a tick later, a key typed straight after the pick
    // landed at the field's start.
    flushSync();
    this.#parts.field()?.focus();
    this.#parts.mentionField()?.select(next);
    this.caret = next;
  }

  step(by: number): void {
    if (this.entries.length === 0) {
      return;
    }
    const at = this.entries.findIndex((entry) => entry.id === this.highlight);
    const next = (at + by + this.entries.length) % this.entries.length;
    this.highlight = this.entries[next].id;
    this.#bringIntoView();
  }

  /**
   * Scrolls the list, and nothing round it, to its lit row: the first with
   * its heading. The kit's Command scrolls only to a row it lit itself.
   */
  #bringIntoView(): void {
    const list = this.#parts.list();
    if (!list) {
      return;
    }
    if (this.highlight === this.entries[0]?.id) {
      list.scrollTop = 0;
      return;
    }
    const row = list.querySelector(`#${this.domIds.get(this.highlight)}`);
    if (!row) {
      return;
    }
    const box = list.getBoundingClientRect();
    const { bottom, top } = row.getBoundingClientRect();
    if (top < box.top) {
      list.scrollTop -= box.top - top;
    } else if (bottom > box.bottom) {
      list.scrollTop += bottom - box.bottom;
    }
  }

  /**
   * The `/` and `@` menu owns these keys while it is up — Enter picks a
   * command rather than sending the half-typed name of one. True when the key
   * was the menu's.
   */
  key(event: KeyboardEvent): boolean {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      this.step(event.key === "ArrowDown" ? 1 : -1);
      return true;
    }
    if (event.key === "Enter" || event.key === "Tab") {
      const picked = this.entries.find((entry) => entry.id === this.highlight);
      if (picked) {
        event.preventDefault();
        this.choose(picked);
        return true;
      }
    }
    if (event.key === "Escape") {
      event.preventDefault();
      this.dismissed = true;
      return true;
    }
    return false;
  }
}
