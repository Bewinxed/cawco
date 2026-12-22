/**
 * The session a written word names, wherever it lives: a reference's id
 * (`[title](cawco:session/<id>)`, core references.ts, as a mention is
 * written) or an old mention's handle (`@<title> <dir#id8>`,
 * find/mention.svelte.ts), by its full id, a short id
 * of six or more characters, or its handle (`<dir>#<id8>`, hub labels.ts `sessionLabel`), as the hub's own resolver takes a target
 * (delegation-actions.ts: the full id, or a short id that names only one).
 *
 * The rows this browser holds answer first: the instance index (sessions,
 * and runs moved within a day, hub db `listedAt`) and the ids the
 * hub folded into a continuation. A session the index does not hold (ended
 * days ago, on another machine, in another project) is asked of the hub's
 * names, which hold every session it ever started: every name a redraw
 * found missing is asked in one request (`POST /api/find/sessions`), read
 * by key, and the answer is kept for this tab. A request the hub did not
 * answer is asked again on a capped backoff, never on a redraw. Every reader that names or describes a
 * session by its id (a chip, a tab, the bar, a card, a tail, a delegate's
 * row, a hand-off's sender, a run's supervisor) reads it through here, so a
 * session aged off the board is drawn as itself, never as "Fleet", a bare
 * id or a transcript that never loads.
 */
import { backoffWait } from "@cawco/core/backoff";
import type { FindConversation } from "@cawco/core/find";
import { startedInOf } from "@cawco/core/protocol";
import { resolveSessionTitle } from "@cawco/core/title";
import { SvelteMap } from "svelte/reactivity";
import { browser } from "$app/env";
import { Keyed } from "./board.svelte";
import { findSessions } from "./find/find-client";
import { age, rowOf } from "./find/find-rows";
import { boardStore } from "./stores/board.svelte";
import { continuationsStore } from "./stores/continuations.svelte";

/** The shortest id part that names a session (the hub's resolver's own). */
const SHORT_ID = 6;

/** A session as the hub's names answered it. */
export type NamedSession = FindConversation;

/** Each session the hub's names answered for, by the id it is drawn under. */
const answered = new SvelteMap<string, NamedSession>();
/** What each written name was answered as: the id it names, or null when the hub names nothing by it. */
const resolved = new SvelteMap<string, string | null>();
/** Names asked of the hub and not answered yet, or waiting to be: never asked twice at once, nor on a redraw. */
const asking = new Set<string>();
/** Names owed asking in the next request. */
const owed = new Set<string>();
/** The next request's timer: the names owed are asked together once it fires. */
let askTimer: ReturnType<typeof setTimeout> | undefined;
/** Requests in a row the hub did not answer: how long the next one waits ({@link againAfter}). */
let failures = 0;

/**
 * The wait after requests the hub did not answer: from 1 s, doubling to a
 * minute (core backoff.ts, its jitter keeping tabs that lost the hub
 * together from asking again together). Its end is the names' answer: one
 * request a minute at most, never on a redraw. Our call.
 */
const ASKS_AGAIN = { firstMs: 1000, mostMs: 60_000 };

/** The id part of a name: what follows a handle's `#`, else the name. */
const idPartOf = (name: string): string => {
  const hash = name.lastIndexOf("#");
  return hash >= 0 ? name.slice(hash + 1) : name;
};

/**
 * The one of `ordered` (in code-unit order) that starts with `part`, or null
 * when none or several do: found by halving, the ones that start with it
 * standing together. Walked whole, the index's two thousand ids were read
 * again for every name it does not hold (a delegate's, an old session's), on
 * every board frame (about 5ms of a session's update at 4x CPU in Chromium).
 */
function onlyStarting(ids: readonly string[], part: string): string | null {
  let low = 0;
  let high = ids.length;
  while (low < high) {
    const mid = Math.floor((low + high) / 2);
    if (ids[mid] < part) {
      low = mid + 1;
    } else {
      high = mid;
    }
  }
  const first = ids[low];
  if (!first?.startsWith(part)) {
    return null;
  }
  return ids[low + 1]?.startsWith(part) ? null : first;
}

/** Each served index's ids and each table of former ids, in order: made once, as neither changes in place. */
const ordered = new WeakMap<object, readonly string[]>();

/** The ids of `held` in code-unit order. */
function idsInOrder(
  held: ReadonlyMap<string, unknown> | object
): readonly string[] {
  if (held instanceof Keyed) {
    return held.orderedKeys();
  }
  let ids = ordered.get(held);
  if (!ids) {
    ids = (held instanceof Map ? [...held.keys()] : Object.keys(held)).sort();
    ordered.set(held, ids);
  }
  return ids;
}

/** The id a name has among the rows this browser holds, or null. */
function heldId(name: string): string | null {
  const rows = boardStore.instanceIndex.byId;
  const former = continuationsStore.formerIds;
  if (rows.has(name)) {
    return name;
  }
  const folded = former[name];
  if (folded && rows.has(folded)) {
    return folded;
  }
  const part = idPartOf(name);
  if (part.length < SHORT_ID) {
    return null;
  }
  const row = onlyStarting(idsInOrder(rows), part);
  if (row) {
    return row;
  }
  const formerId = onlyStarting(idsInOrder(former), part);
  const now = formerId ? former[formerId] : undefined;
  return now && rows.has(now) ? now : null;
}

/** How long the request after `failed` unanswered ones in a row waits ({@link ASKS_AGAIN}). */
const againAfter = (failed: number): number => backoffWait(ASKS_AGAIN, failed);

/** The names owed asked in one request now, and what it answered kept. */
function askOwed(): void {
  askTimer = undefined;
  const names = [...owed];
  owed.clear();
  if (names.length === 0) {
    return;
  }
  findSessions(names)
    .then((answer) => {
      const read = answer.kind === "answered" ? answer.read : null;
      if (!read || (!read.ok && read.unreached)) {
        unanswered(names);
        return;
      }
      failures = 0;
      for (const name of names) {
        asking.delete(name);
        const hit = read.ok ? read.value[name] : null;
        if (hit) {
          answered.set(hit.id, hit);
        }
        resolved.set(name, hit ? hit.id : null);
      }
    })
    .catch((error: unknown) => {
      const why = error instanceof Error ? error.message : String(error);
      console.error(`[cawco] naming ${names.join(", ")} failed: ${why}`);
      unanswered(names);
    })
    .finally(() => {
      if (owed.size > 0) {
        schedule(0);
      }
    });
}

/** The hub did not answer: these names are asked again after the backoff's wait. */
function unanswered(names: string[]): void {
  failures += 1;
  for (const name of names) {
    owed.add(name);
  }
  schedule(againAfter(failures));
}

/** The next request armed `wait` from now, unless one is armed already. */
function schedule(wait: number): void {
  if (askTimer === undefined) {
    askTimer = setTimeout(askOwed, wait);
  }
}

/**
 * Asks the hub's names what `name` names, once: owed into the next request,
 * which carries every name owed. An answer is kept, naming a session or
 * nothing. The browser asks: its `/api/find/sessions` is its own origin's,
 * however the dashboard is served. The server's render holds no fleet and
 * no origin to ask from, and these answers are this tab's, never shared
 * across requests; it draws the words, and hydration asks.
 */
function ask(name: string): void {
  if (!browser || asking.has(name)) {
    return;
  }
  asking.add(name);
  owed.add(name);
  schedule(failures > 0 ? againAfter(failures) : 0);
}

/**
 * The id of the session `name` names, as the chip is drawn under it: the
 * row this browser holds, else the hub's answer. Null while the hub is
 * asked, and when it names nothing by it: the words read as their label.
 */
export function sessionNamed(name: string): string | null {
  const held = heldId(name);
  if (held) {
    return held;
  }
  if (resolved.has(name)) {
    return resolved.get(name) ?? null;
  }
  ask(name);
  return null;
}

/**
 * The session `name` names as the hub's names answered it, when this
 * browser holds no row of it: what a reader that names or describes a
 * session draws it from in place of the row (its title, harness, state,
 * parent, machine). Undefined for a session the index holds (read the row),
 * while the hub is asked, and when it names nothing by it.
 */
export function sessionAnswer(name: string): NamedSession | undefined {
  const at = sessionNamed(name);
  return at ? answered.get(at) : undefined;
}

/**
 * What a session is called, read from its id the one way: a row's (core's order: its title, else its folder), else the hub's
 * answer. Null while the hub is asked and when nothing names it.
 */
export function sessionTitle(name: string): string | null {
  const id = sessionNamed(name) ?? name;
  const row = boardStore.instanceIndex.byId.get(id);
  if (row) {
    return resolveSessionTitle({
      title: row.title,
      cwd: startedInOf(row),
      id: row.id,
    });
  }
  return answered.get(id)?.title ?? null;
}

/**
 * The harness a session runs on, as its mark (AgentMark) is drawn: its
 * board row's, else the hub's answer for one the board does not hold, so a
 * session wears one mark on the board, in a chip, a card, a task's attempt
 * or a decision's tile, before and after it ages off the board. Null while
 * the hub is asked, and when nothing knows it (the neutral mark).
 */
export function sessionHarness(name: string): string | null {
  const id = sessionNamed(name) ?? name;
  const row = boardStore.instanceIndex.byId.get(id);
  if (row) {
    return row.harness;
  }
  return answered.get(id)?.harness ?? null;
}

/**
 * What the hub's names say of a session this browser holds no row of, as
 * a card or a tail says it in place of its live transcript: its state, its
 * row's facts (project, role, machine) and its age, the finder's words.
 */
export function sessionFacts(answer: NamedSession, now = Date.now()): string[] {
  const shown = rowOf(answer, now);
  return [shown.state.word, ...shown.meta, age(answer.lastActivity, now)];
}
