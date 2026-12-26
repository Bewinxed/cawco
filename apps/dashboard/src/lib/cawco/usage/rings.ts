/**
 * Usage as Rings (the owner's "double dial"): every surface that shows
 * limits draws each account as one concentric mark, an inner disc for its
 * 5-hour window and an outer rim for its week, each filled with what is
 * LEFT, in the account's colour; and says, in one unit ("left"), whether you
 * can keep going, on which account, what happens when it runs out and when
 * an account is back.
 *
 * Pure: a function of the hub's accounts (`/api/accounts`), its forecast
 * (`/api/accounts/forecast`), the sessions on each account and the clock.
 * The words are typed parts ({@link Part}) so each surface typesets them
 * (emphasis, an account's dot) and nothing is a " · " chain.
 */
import {
  type Account,
  type AccountBench,
  type AccountForecast,
  type AccountReading,
  accountNames,
  type CarrySpan,
  CLAUDE_PROVIDER,
  type NameableAccount,
  type ProviderForecast,
  type ProviderRouting,
  scopeBears,
  type WindowForecast,
  type WindowRef,
} from "@cawco/core/accounts";
import { ACCOUNT_HUES, type AccountHue } from "@cawco/core/accounts/kinds";
import type { InstanceRow } from "@cawco/core/protocol";
import { DAY_MS, HOUR_MS, MINUTE_MS } from "@cawco/core/time";
import {
  CLAUDE_READING_CURRENT_MS,
  type LimitWindow,
} from "@cawco/core/usage/types";
import {
  bearing,
  freshWindows,
  headroom,
  openedAt,
  windowNoun,
} from "@cawco/core/usage/windows";
import { usageStripWords } from "@cawco/core/words/usage-strip";
import { accountMark, markColour } from "../mark";
import { dayTime, nearTime, readMeter } from "../usage";

/** How far the carry answer looks ahead: one 5-hour window. */
export const HORIZON_MS = 5 * HOUR_MS;
/** A word in a sentence: plain, emphasised, or a figure. */
export type Part =
  | string
  | { strong: string }
  /** A measured figure among the words, in tabular figures. */
  | { figure: string };

/** One window as a ring draws it: the share left, and its clock. */
interface RingWindow {
  /** Percent left, 0–100. */
  left: number;
  resetsAt: number | null;
  /** When it runs out at its pace, before its reset; null: it lasts. */
  runsOutAt: number | null;
}

type RingState = "ok" | "limit" | "reserve" | "stale";

/** One account (or opencode's plan) as every Rings surface draws it. */
export interface RingAccount {
  /** When its limit lifts; null unless at its limit. */
  backAt: number | null;
  /** The window that limits it: the 5-hour, else the week. */
  bind: "5h" | "week";
  /** "5-hour", "week", "Opus week". */
  bindName: string;
  /** When the binding window runs out at its pace; null: it lasts. */
  bindOut: number | null;
  /**
   * The window that binds it now, whichever it has (core `headroom` over
   * every model's windows): the least left, its clock, and its name as a
   * noun ("5 hours", "week", "Fable week"). Null with no window read.
   */
  binds: (RingWindow & { noun: string }) | null;
  /** When the first span it carries you in starts (now, or later). */
  carryFrom: number | null;
  /** When the span it carries you in ends (it carries now, or next). */
  carryUntil: number | null;
  /** `var(--account-<hue>)`, {@link hue}'s token. */
  color: string;
  email: string | null;
  /**
   * The hue it is drawn in where it is shown with others: its own, unless an
   * account shown before it already wears that (see {@link shownHues}).
   */
  hue: AccountHue;
  id: string;
  /** Which window is spent, when it is at its limit. */
  limitOn: "5h" | "week" | null;
  /** Opencode's month; none on a Claude account. */
  month: RingWindow | null;
  name: string;
  neverBackup: boolean;
  /** The nickname, when one was given: shown with the email beneath. */
  nick: string | null;
  /**
   * The Claude organization it bills, by name (`identity.organization`, the
   * initialize response's `account.organization`); null on any other
   * provider, where that field is an account id or a key's fingerprint.
   */
  org: string | null;
  /** Percent left where its reserve sits, once the reserve is reached. */
  reserveLeft: number | null;
  /** When its reading was last known to stand; null: never. */
  seenAt: number | null;
  sessions: InstanceRow[];
  /**
   * Its reading is out of date, whatever its state: nothing on it has
   * confirmed it for {@link CLAUDE_READING_CURRENT_MS}, so it is as of
   * {@link seenAt}. An account at its limit says so too.
   */
  stale: boolean;
  state: RingState;
  /**
   * When it would stop taking new sessions, were it to take them all from
   * the forecast's moment, and on which limit (core `CarryStop`, the hub's
   * own walk); null: it lasts the five hours, or nothing forecasts it.
   */
  takesUntil: Stop | null;
  w5: RingWindow | null;
  week: RingWindow | null;
}

/**
 * The hues a set of accounts shown together are drawn in, in their order:
 * each keeps its stored hue unless an account before it (or one in `worn`,
 * the hues already on screen beside them) wears it; those that can't take
 * the first of core's seven {@link ACCOUNT_HUES} nobody wears. Two passes, so
 * an account whose own hue is free keeps it even when a clash before it is
 * resolved. A new account is already stored in a hue nobody wears; this is
 * for the ones that aren't: an account from before there were seven, one
 * given a worn swatch by hand, and the opencode Go plan, which has no stored
 * hue. Past seven accounts on screen at once the hues repeat, in that order.
 */
function shownHues(
  own: readonly AccountHue[],
  worn: readonly AccountHue[] = []
): AccountHue[] {
  const used = new Set<AccountHue>(worn);
  const kept = own.map((hue) => {
    if (used.has(hue)) {
      return null;
    }
    used.add(hue);
    return hue;
  });
  let spare = 0;
  return kept.map((hue) => {
    if (hue) {
      return hue;
    }
    const free = ACCOUNT_HUES.find((one) => !used.has(one));
    if (free) {
      used.add(free);
      return free;
    }
    const repeat = ACCOUNT_HUES[spare % ACCOUNT_HUES.length] ?? ACCOUNT_HUES[0];
    spare += 1;
    return repeat;
  });
}

/**
 * What accounts/AccountName reads of a ring: its nickname over its email,
 * else its name, which names its organization when another account signs in
 * as the same email ({@link accountNames}); no identity, so that name is
 * never named again.
 */
export const nameFields = (
  r: Pick<RingAccount, "email" | "id" | "name" | "nick">
): NameableAccount => ({
  id: r.id,
  email: r.nick ? r.email : r.name,
  identity: null,
  label: r.nick,
  provider: CLAUDE_PROVIDER,
});

/** A provider's accounts in carrying order, and the carry answer. */
export interface ClaudeRings {
  accounts: RingAccount[];
  /** The account that is back first after nothing can carry you. */
  back: RingAccount | null;
  backAt: number | null;
  /** Who carries your new sessions now; null: nothing can. */
  carry: RingAccount | null;
  /** Where the next delegate goes, and why in a few words. */
  delegate: RingAccount | null;
  delegateWhy: string;
  /** Who carries after {@link carry} stops taking new sessions; null: nothing does. */
  next: RingAccount | null;
  /** When it takes over from the carrier. */
  nextAt: number | null;
  /** An account in the carry chain whose reading is out of date. */
  stale: RingAccount | null;
  /** When nothing can carry you any more; null: past the 5-hour horizon. */
  stopAt: number | null;
}

/** "50m", "3h 10m", "2d 4h": a span to the minute, as the Rings words say it. */
export function fmt(ms: number): string {
  const m = Math.max(0, Math.round(ms / MINUTE_MS));
  if (m < 60) {
    return `${m}m`;
  }
  if (m < 1440) {
    return `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, "0")}m`;
  }
  return `${Math.floor(m / 1440)}d ${Math.floor((m % 1440) / 60)}h`;
}

/** A count of sessions in words, its figure set as one: "2 sessions". */
const sessionsSaid = (n: number): Part[] => [
  { figure: String(n) },
  n === 1 ? " session" : " sessions",
];
const until = (at: number | null, now: number) =>
  at === null ? "" : fmt(at - now);

const ringWindow = (w: WindowForecast | undefined): RingWindow | null =>
  w
    ? {
        // @limit external: a percentage runs from 0 to 100
        left: Math.min(100, Math.max(0, 100 - w.utilization)),
        resetsAt: w.resetsAt ? Date.parse(w.resetsAt) : null,
        runsOutAt: w.runsOutAt ?? null,
      }
    : null;

/** A live session holds its account's reading current. */
const isLive = (row: InstanceRow) =>
  row.status === "running" || row.status === "starting";

/** Which window is spent: one at 100%, else the one its bench runs to. */
function limitOf(
  five: WindowForecast | undefined,
  week: WindowForecast | undefined,
  benched: AccountBench | undefined
): RingAccount["limitOn"] {
  if (five && five.utilization >= 100) {
    return "5h";
  }
  if (week && week.utilization >= 100) {
    return "week";
  }
  if (!benched) {
    return null;
  }
  const reset = five?.resetsAt ? Date.parse(five.resetsAt) : null;
  return reset !== null && benched.until <= reset + MINUTE_MS ? "5h" : "week";
}

/** The window that limits it, and what it is called; a spent one limits it. */
function bindOf(
  bound: WindowForecast | undefined,
  limitOn: RingAccount["limitOn"]
): Pick<RingAccount, "bind" | "bindName"> {
  const bind = limitOn ?? (bound?.kind === "session" ? "5h" : "week");
  if (bind === "5h") {
    return { bind, bindName: "5-hour" };
  }
  const scoped =
    !limitOn && bound?.kind === "weekly_scoped" && bound.scopeLabel;
  return { bind, bindName: scoped ? `${bound.scopeLabel} week` : "week" };
}

/** At its limit, out of date, past its reserve, or fine, in that order. */
function stateOf(
  limitOn: RingAccount["limitOn"],
  stale: boolean,
  reserved: boolean
): RingState {
  if (limitOn) {
    return "limit";
  }
  if (stale) {
    return "stale";
  }
  return reserved ? "reserve" : "ok";
}

/** An account as its rings draw it, before the carry answer is known. */
function accountRing(
  account: Account,
  name: string,
  forecast: AccountForecast | undefined,
  bench: AccountBench[],
  rows: InstanceRow[],
  now: number
): RingAccount {
  const windows = forecast?.windows ?? [];
  const five = windows.find((w) => w.kind === "session");
  const weekAll = windows.find((w) => w.kind === "weekly_all");
  const w5 = ringWindow(five);
  const week = ringWindow(weekAll);
  const ref = forecast?.bindingWindow;
  const bound = ref
    ? windows.find(
        (w) => w.kind === ref.kind && w.scopeLabel === ref.scopeLabel
      )
    : undefined;
  const live = rows.filter(
    (row) => row.accountId === account.id && isLive(row)
  );
  const benched = bench.find(
    (one) =>
      one.accountId === account.id && one.scope === null && one.until > now
  );
  const limitOn = limitOf(five, weekAll, benched);
  const limitWindow = limitOn === "5h" ? w5 : week;
  const backAt = limitOn
    ? (benched?.until ?? limitWindow?.resetsAt ?? null)
    : null;
  const { bind, bindName } = bindOf(bound, limitOn);
  const least = headroom(
    bearing(
      windows.map((w) => ({ ...w, percent: w.utilization })),
      undefined,
      now,
      null
    ),
    now
  )?.window;
  const leastRing = ringWindow(least);
  const binds =
    least && leastRing ? { ...leastRing, noun: windowNoun(least) } : null;
  const reserved =
    account.reservePct !== null &&
    weekAll !== undefined &&
    weekAll.utilization >= account.reservePct;
  const seenAt = forecast?.lastSeenAt ?? null;
  const stale = seenAt !== null && now - seenAt >= CLAUDE_READING_CURRENT_MS;
  const state = stateOf(limitOn, stale, reserved);
  return {
    id: account.id,
    name,
    nick: account.label,
    email: account.email,
    org:
      account.provider === CLAUDE_PROVIDER && account.identity?.organization
        ? account.identity.organization
        : null,
    hue: account.hue,
    color: markColour(accountMark(account.hue)),
    w5,
    week,
    month: null,
    bind,
    bindName,
    binds,
    bindOut: bound?.runsOutAt ?? null,
    limitOn,
    backAt,
    reserveLeft:
      state === "reserve" && account.reservePct !== null
        ? 100 - account.reservePct
        : null,
    neverBackup: account.neverBackup,
    seenAt,
    sessions: live,
    stale,
    state,
    carryFrom: null,
    carryUntil: null,
    takesUntil: null,
  };
}

/** The delegates' reason, in the routing's own words. */
function delegateReason(
  routing: ProviderRouting | undefined,
  to: RingAccount | null,
  byId: Map<string, RingAccount>
): string {
  const choice = routing?.delegates;
  if (!(choice && to)) {
    return "";
  }
  if (choice.strategy === "pinned") {
    const pinned = choice.pinnedAccountId
      ? byId.get(choice.pinnedAccountId)
      : undefined;
    if (!pinned || pinned.id === to.id) {
      return "pinned";
    }
    if (pinned.state === "limit") {
      return `${pinned.name} is at its limit`;
    }
    return pinned.state === "reserve"
      ? `${pinned.name} reached its reserve`
      : `${pinned.name} can't take it`;
  }
  return {
    "fill-first": "first in your order",
    spread: "most room left",
    "soonest-reset": "resets soonest",
  }[choice.strategy];
}

/** The limit a window is, as the words name it; null with none named. */
const limitName = (window: WindowRef | null): string | null => {
  if (!window) {
    return null;
  }
  return window.kind === "session" ? "5-hour" : "week";
};

/**
 * A provider's accounts in carrying order (who carries you now, then next,
 * then the rest in fill-first order), and the carry answer from the
 * forecast's spans.
 */
export function claudeRings(input: {
  accounts: Account[];
  bench: AccountBench[];
  forecast: ProviderForecast;
  instances: InstanceRow[];
  now: number;
  routing: ProviderRouting | undefined;
}): ClaudeRings {
  const { forecast, now } = input;
  const own = input.accounts
    .filter((account) => account.provider === forecast.provider)
    .sort((a, b) => a.order - b.order);
  const names = accountNames(own);
  const rings = own.map((account) =>
    accountRing(
      account,
      names.get(account.id) ?? account.id,
      forecast.accounts.find((one) => one.accountId === account.id),
      input.bench,
      input.instances,
      now
    )
  );
  // In the account order, not the carrying order: a clash resolves the same
  // way whoever carries, so no account changes colour when the relay moves.
  shownHues(rings.map((ring) => ring.hue)).forEach((hue, i) => {
    const ring = rings[i];
    if (ring) {
      ring.hue = hue;
      ring.color = markColour(accountMark(hue));
    }
  });
  const byId = new Map(rings.map((ring) => [ring.id, ring]));
  const spans: CarrySpan[] = forecast.yours;
  const of = (span: CarrySpan | undefined) =>
    span?.accountId ? (byId.get(span.accountId) ?? null) : null;
  for (const span of spans) {
    const ring = of(span);
    if (ring && ring.carryUntil === null) {
      ring.carryFrom = span.from;
      ring.carryUntil = span.to;
    }
  }
  for (const { accountId, at, window } of forecast.stops) {
    const ring = byId.get(accountId);
    if (ring) {
      ring.takesUntil = {
        at,
        by: "placement",
        limit: limitName(window) ?? ring.bindName,
      };
    }
  }
  const carry = of(spans[0]);
  const next =
    carry && spans[1] && of(spans[1]) !== carry ? of(spans[1]) : null;
  const stopIndex = spans.findIndex((span) => span.accountId === null);
  const stopAt = stopIndex === -1 ? null : (spans[stopIndex]?.from ?? null);
  const backSpan =
    stopIndex === -1
      ? undefined
      : spans.slice(stopIndex).find((span) => span.accountId !== null);
  const chain = [
    ...new Set(
      spans.flatMap((span) => (span.accountId ? [span.accountId] : []))
    ),
  ];
  const order = [
    ...chain,
    ...rings.map((r) => r.id).filter((id) => !chain.includes(id)),
  ];
  const delegate = of(forecast.delegates[0]);
  return {
    accounts: order
      .map((id) => byId.get(id))
      .filter((r): r is RingAccount => Boolean(r)),
    carry,
    next,
    nextAt: next ? (spans[1]?.from ?? null) : null,
    stopAt,
    back: of(backSpan),
    backAt: backSpan?.from ?? null,
    delegate,
    delegateWhy: delegateReason(input.routing, delegate, byId),
    stale: chain.map((id) => byId.get(id)).find((ring) => ring?.stale) ?? null,
  };
}

/** A plan's windows as a reading carries them: opencode Go's, an Antigravity group's. */
interface PlanReading {
  fetchedAt: number;
  stale?: boolean;
  windows: LimitWindow[];
}

/**
 * Opencode's plan as one ring: its own 5-hour, week and month windows. It
 * goes by amber unless a Claude account shown beside it (`worn`) does.
 */
export function openCodeRing(
  reading: PlanReading,
  live: InstanceRow[],
  now: number,
  worn: readonly AccountHue[]
): RingAccount {
  const [hue = "amber"] = shownHues(["amber"], worn);
  return planRing({ id: "opencode", name: "Go plan", hue }, reading, live, now);
}

/**
 * ChatGPT's accounts as rings, the Go plan's recipe each, from their last
 * reading; an account with none has no ring. Each keeps its own hue unless
 * one shown beside it (`worn`) wears it.
 */
export function chatgptRings(
  accounts: readonly { account: Account; reading: AccountReading }[],
  live: InstanceRow[],
  now: number,
  worn: readonly AccountHue[]
): RingAccount[] {
  const names = accountNames(accounts.map((one) => one.account));
  const hues = shownHues(
    accounts.map((one) => one.account.hue),
    worn
  );
  return accounts.map(({ account, reading }, i) =>
    planRing(
      {
        id: account.id,
        name: names.get(account.id) ?? account.id,
        hue: hues[i] ?? account.hue,
      },
      {
        fetchedAt: reading.lastSeenAt,
        stale: now - reading.lastSeenAt >= CLAUDE_READING_CURRENT_MS,
        windows: freshWindows(reading.windows, reading.windowKinds, now),
      },
      live.filter((row) => row.accountId === account.id && isLive(row)),
      now
    )
  );
}

/** An Antigravity account as {@link antigravityRings} reads it. */
export interface AgyRingAccount {
  hue: AccountHue;
  id: string;
  /** What it is called among the Antigravity accounts shown. */
  name: string;
}

/**
 * Each Antigravity account's model groups as rings, the Go plan's recipe
 * each: a group's own 5-hour and week windows, named by its scope ("Gemini",
 * "Claude and GPT"; with more than one account, after the account's name),
 * its sessions the live ones on the account whose model the group holds
 * (core `scopeBears`). The account's own hue goes to its first group; each
 * ring after takes one nobody shown beside it (`worn`) wears.
 */
export function antigravityRings(
  accounts: readonly { account: AgyRingAccount; reading: PlanReading }[],
  live: InstanceRow[],
  now: number,
  worn: readonly AccountHue[]
): RingAccount[] {
  const groups = accounts.flatMap(({ account, reading }) =>
    [
      ...new Set(
        reading.windows.flatMap((w) => (w.scopeLabel ? [w.scopeLabel] : []))
      ),
    ].map((scope) => ({ account, reading, scope }))
  );
  const hues = shownHues(
    groups.map((group) => group.account.hue),
    worn
  );
  return groups.map(({ account, reading, scope }, i) =>
    planRing(
      {
        id: `${account.id}:${scope}`,
        name: accounts.length > 1 ? `${account.name}, ${scope}` : scope,
        hue: hues[i] ?? account.hue,
      },
      {
        ...reading,
        windows: reading.windows.filter((w) => w.scopeLabel === scope),
      },
      live.filter(
        (row) =>
          row.accountId === account.id &&
          isLive(row) &&
          scopeBears(scope, row.model ?? null)
      ),
      now
    )
  );
}

/** A plan's windows as one ring: its 5-hour, week and month, by their groups. */
function planRing(
  plan: { hue: AccountHue; id: string; name: string },
  reading: PlanReading,
  live: InstanceRow[],
  now: number
): RingAccount {
  const { hue } = plan;
  const win = (group: string): RingWindow | null => {
    const w = reading.windows.find((one) => one.group === group);
    if (!w) {
      return null;
    }
    const meter = readMeter(w, now, false);
    return {
      // @limit external: a percentage runs from 0 to 100
      left: Math.min(100, Math.max(0, 100 - w.percent)),
      resetsAt: w.resetsAt ? Date.parse(w.resetsAt) : null,
      runsOutAt: meter.runsOutIn === null ? null : now + meter.runsOutIn,
    };
  };
  const w5 = win("session");
  const week = win("weekly");
  const month = win("monthly");
  const limits = [
    ["5-hour", w5],
    ["week", week],
    ["month", month],
  ] as const;
  const spent = limits.find(([, w]) => w && w.left <= 0);
  /** The window that runs out first at its pace, if one does. */
  const [first] = limits
    .flatMap(([limit, w]) =>
      w && w.runsOutAt !== null ? [{ at: w.runsOutAt, limit }] : []
    )
    .sort((a, b) => a.at - b.at);
  const state = stateOf(spent ? "5h" : null, Boolean(reading.stale), false);
  const least = headroom(
    bearing(reading.windows, undefined, now, null),
    now
  )?.window;
  const leastRing = least ? win(least.group) : null;
  let limitOn: RingAccount["limitOn"] = null;
  if (spent) {
    limitOn = spent[0] === "5-hour" ? "5h" : "week";
  }
  return {
    id: plan.id,
    name: plan.name,
    // The plan has no email; it goes by its name.
    nick: plan.name,
    email: null,
    org: null,
    hue,
    color: markColour(accountMark(hue)),
    w5,
    week,
    month,
    bind: limitOn ?? (w5 ? "5h" : "week"),
    bindName: spent?.[0] ?? first?.limit ?? (w5 ? "5-hour" : "week"),
    binds:
      least && leastRing ? { ...leastRing, noun: windowNoun(least) } : null,
    bindOut: first?.at ?? null,
    limitOn,
    backAt: spent ? (spent[1]?.resetsAt ?? null) : null,
    reserveLeft: null,
    neverBackup: false,
    seenAt: reading.fetchedAt,
    sessions: live,
    stale: Boolean(reading.stale),
    state,
    carryFrom: null,
    carryUntil: null,
    takesUntil: null,
  };
}

// ── words ─────────────────────────────────────────────────────────────────

const strong = (text: string): Part => ({ strong: text });
/** A measured figure among the words (a time, a share, a count). */
const fig = (text: string): Part => ({ figure: text });

/** The parts as plain text: a label, a key for a crossfade. */
export const plain = (parts: Part[]): string =>
  parts
    .map((part) => {
      if (typeof part === "string") {
        return part;
      }
      return "strong" in part ? part.strong : part.figure;
    })
    .join("");

/**
 * A time worked out from a reading out of date is a guess, and says so with a
 * tilde ("~3h 40m"); the out-of-date ring's tooltip says why. Every time the
 * strip, the popover and the rows show takes it from here, so none says
 * "seen 1h 40m ago" instead.
 */
/** What leads a figure worked from a reading out of date. */
export const GUESS = "~";
const guess = (stale: boolean, time: string): string =>
  stale ? `${GUESS}${time}` : time;

/** The strip's, the popover head's and the page's figure, and its words. */
export interface StopFigure {
  /** Nothing can carry you now: the figure is when an account is back. */
  back: boolean;
  figure: string;
  /** What it is of, beside it on the page. */
  of: string;
  /** Read out whole. */
  said: string;
  /** Its tooltip. */
  tip: string;
}

/**
 * The strip's, the popover head's and the page's figure: how long until
 * nothing can carry you ("1h 20m", "5h+", "~1h 20m" when a reading in the
 * chain is out of date). When nothing can carry you now it says, as an
 * at-limit cell does (`back`: after the refresh mark), how long until an
 * account is back ("2h 00m"; "5h+" when none is inside the five hours),
 * and its tip says it in words, each account by `nameOf`.
 */
export function stopFigure(
  c: ClaudeRings,
  now: number,
  nameOf: (r: RingAccount) => string = (r) => r.name
): StopFigure {
  if (c.carry === null) {
    if (c.back && c.backAt !== null && c.backAt - now < HORIZON_MS) {
      const name = nameOf(c.back);
      const figure = fmt(c.backAt - now);
      const tip = `Nothing can start a session until ${name} is back in ${figure}`;
      return {
        back: true,
        figure,
        of: `until ${name} is back`,
        said: tip,
        tip,
      };
    }
    const tip = "Nothing can start a session in the next 5 hours";
    return {
      back: true,
      figure: usageStripWords.beyondWindow,
      of: "until an account is back",
      said: tip,
      tip,
    };
  }
  const figure =
    c.stopAt === null || c.stopAt - now >= HORIZON_MS
      ? usageStripWords.beyondWindow
      : guess(c.stale !== null, fmt(c.stopAt - now));
  const of = "until no account can start a session";
  return {
    back: false,
    figure,
    of,
    said: `${figure} ${of}`,
    tip: "Until no account can start a session",
  };
}

/** When an account stops, and the limit it stops on ("5-hour", "week"). */
interface Stop {
  at: number;
  /**
   * What stops it: placement puts no new session on it (`placement`), or
   * its running sessions spend the limit at their pace (`pace`).
   */
  by: "placement" | "pace";
  limit: string;
}

/**
 * How far ahead an account's stop is read: the five hours, or, with no
 * 5-hour window, to the end of its week.
 */
const horizonOf = (r: RingAccount, now: number): number =>
  r.w5 ? now + HORIZON_MS : (r.week?.resetsAt ?? now + HORIZON_MS);

/**
 * An account's forecast stop, and on which limit. The carrier, which takes
 * your new sessions now, and an idle account, as if it took over now: when
 * placement stops putting new sessions on it ({@link RingAccount.takesUntil}).
 * The carrier's band ends there, or sooner when the walk hands over first
 * (an account before it in the order is back). Any other account running
 * sessions (and the Go plan, no `c`): when those run it out, past any
 * reserve it keeps ({@link runsOut}), the hub's run-out for its binding
 * window, none when every window lasts to its reset (forecast.ts
 * windowForecast). The hub's walk ends at five hours, so past them a carrier
 * with no 5-hour window stops when its sessions run it out. Null past the
 * account's horizon ({@link horizonOf}).
 */
function stopFor(
  r: RingAccount,
  c: ClaudeRings | null,
  now: number
): Stop | null {
  const spent: Stop | null =
    r.bindOut === null
      ? null
      : { at: r.bindOut, by: "pace", limit: r.bindName };
  const stop = runsOut(r, c) ? spent : (r.takesUntil ?? (r.w5 ? null : spent));
  return stop !== null && stop.at < horizonOf(r, now) ? stop : null;
}

/**
 * Whether an account's stop is its running sessions' (`stopFor`): when they
 * spend its limit, rather than when it stops taking new ones.
 */
const runsOut = (r: RingAccount, c: ClaudeRings | null): boolean =>
  c === null || (r.sessions.length > 0 && r.id !== c.carry?.id);

/**
 * An account whose stop is read as if it took over now (`stopFor`'s idle):
 * one running no session that does not carry you.
 */
const isIdle = (r: RingAccount, c: ClaudeRings | null): boolean =>
  c !== null && r.sessions.length === 0 && r.id !== c.carry?.id;

/** When an account stops (`stopFor`), as a moment. */
const stopOf = (
  r: RingAccount,
  c: ClaudeRings | null,
  now: number
): number | null => stopFor(r, c, now)?.at ?? null;

/**
 * A dial-wall cell's time, a figure alone: how long it lasts (`stop`), or,
 * at its limit, when it's back (`back`, null when that isn't known). The
 * words it stands for are the cell's label and its tooltips'.
 */
type CellTime =
  | { kind: "stop"; figure: string; guess: boolean }
  | { kind: "back"; figure: string | null };

/**
 * The time on a dial-wall cell's second line, one shape for every account:
 * its forecast stop ("1h 20m"; `stopOf`), "5h+" when it has none ahead
 * (`horizonOf`), or at its limit when it's back ("4h 50m"); a
 * reading out of date makes it a guess ("~1h 20m"), and the dial's tooltip
 * says why. Who takes over when is the relay bar's to say.
 */
function cellTime(
  r: RingAccount,
  c: ClaudeRings | null,
  now: number
): CellTime {
  if (r.state === "limit") {
    return {
      kind: "back",
      figure: r.backAt === null ? null : until(r.backAt, now),
    };
  }
  const out = stopOf(r, c, now);
  return {
    kind: "stop",
    figure: out === null ? usageStripWords.beyondWindow : fmt(out - now),
    guess: r.state === "stale",
  };
}

/** An email domain's top level ("gmail.com" → "gmail"). */
const TOP_DOMAIN = /\.[^.]+$/u;
/** An account's first name: its nickname, else its email's local part. */
const localOf = (r: RingAccount): string =>
  r.nick || !r.email ? r.name : r.email.slice(0, r.email.lastIndexOf("@"));

/** A name as the usage popover and strip show it: its first part, then a stem. */
export interface ShownName {
  /**
   * The domain's stem ("@gmail"), its organization (" (Acme)") beside an
   * account on the same email, or "" when the first part says enough.
   */
  domain: string;
  local: string;
}

/**
 * The names the usage strip and popover show, one per account: its first
 * part (a nickname, else the email's local part), then, only where an
 * ungrouped account shares that first part with another shown with it, its
 * domain's stem ("@gmail"), or its organization (" (Acme)") where the other
 * signs in as the same email, as core `accountNames` names it. Under an
 * organization's head the head tells them apart, as it does for `extra`
 * (the Go plan).
 */
export function shownNames(
  accounts: RingAccount[],
  extra: RingAccount | null
): Map<string, ShownName> {
  const all = extra ? [...accounts, extra] : accounts;
  const count = new Map<string, number>();
  for (const r of all) {
    count.set(localOf(r), (count.get(localOf(r)) ?? 0) + 1);
  }
  const grouped = new Set(
    orgGroups(accounts)
      .filter((group) => group.org !== null)
      .flatMap((group) => group.accounts.map((r) => r.id))
  );
  if (extra) {
    grouped.add(extra.id);
  }
  return new Map(
    all.map((r) => {
      const local = localOf(r);
      if (grouped.has(r.id) || (count.get(local) ?? 0) < 2 || !r.email) {
        return [r.id, { local, domain: "" }];
      }
      const email = r.email.toLowerCase();
      const twin =
        !r.nick &&
        all.some(
          (other) => other.id !== r.id && other.email?.toLowerCase() === email
        );
      const domain =
        twin && r.org
          ? ` (${r.org})`
          : `@${r.email.slice(r.email.lastIndexOf("@") + 1).replace(TOP_DOMAIN, "")}`;
      return [r.id, { local, domain }];
    })
  );
}

/** One group of the accounts: an organization's accounts, or (null) the rest. */
interface OrgGroup {
  accounts: RingAccount[];
  org: string | null;
}

/**
 * The accounts in groups: each organization with more than two accounts is a
 * group, in the order its first account carries, its accounts in carrying
 * order; the accounts of a smaller organization, or of none, follow
 * ungrouped.
 */
function orgGroups(accounts: RingAccount[]): OrgGroup[] {
  const size = new Map<string, number>();
  for (const ring of accounts) {
    if (ring.org) {
      size.set(ring.org, (size.get(ring.org) ?? 0) + 1);
    }
  }
  const groups = new Map<string, RingAccount[]>();
  const rest: RingAccount[] = [];
  for (const ring of accounts) {
    if (ring.org && (size.get(ring.org) ?? 0) > 2) {
      groups.set(ring.org, [...(groups.get(ring.org) ?? []), ring]);
    } else {
      rest.push(ring);
    }
  }
  return [
    ...[...groups].map(([org, members]) => ({ org, accounts: members })),
    ...(rest.length > 0 ? [{ org: null, accounts: rest }] : []),
  ];
}

/** The routing's reason as placement applies it (hub placement.ts). */
const DELEGATE_WHY: Record<string, string> = {
  "first in your order": "it’s the first in your order with room.",
  "resets soonest": "its window resets soonest.",
  pinned: "delegates are pinned to it.",
};

/**
 * What placement's spread compares (hub placement.ts `Usage.binding`, the
 * higher of an account's 5-hour and week use): the share left on its lower
 * limit.
 */
const lowerLeft = (r: RingAccount): number =>
  Math.min(
    r.limitOn === "5h" ? 0 : (r.w5?.left ?? 100),
    r.limitOn === "week" ? 0 : (r.week?.left ?? 100)
  );

/**
 * The tooltip on the delegates' mark, by the cell of the account new
 * delegates start on: why, saying exactly what placement computes, so the
 * wall cannot contradict it. Spread takes the lowest binding use, the higher
 * of an account's 5-hour and week use (hub placement.ts `spread`): the
 * account whose lower limit has the most left. One with more left that it
 * passed over was held back, past its reserve (placement's `pastReserve`)
 * or not one delegates may run on.
 */
export function delegateTip(c: ClaudeRings, to: RingAccount): string {
  if (c.delegateWhy !== "most room left") {
    const why = DELEGATE_WHY[c.delegateWhy];
    return why
      ? `New delegates start here: ${why}`
      : "New delegates start here.";
  }
  const left = lowerLeft(to);
  const passed = c.accounts.filter(
    (r) => r.id !== to.id && lowerLeft(r) > left
  );
  const lead = `New delegates start here: its lower limit has ${left}% left,`;
  if (passed.length === 0) {
    return `${lead} more than any other account’s.`;
  }
  return passed.every((r) => r.state === "reserve")
    ? `${lead} more than any account’s outside your reserve.`
    : `${lead} more than any other account’s delegates can use.`;
}

/** When a week is spent, and when it is full again. */
interface WeekEnd {
  /** Null when nothing says when. */
  fullAt: number | null;
  outAt: number;
}

/**
 * When an account's week is spent, where that is before it is full again:
 * now for one at its limit, else at its pace. Null when it lasts, or can't
 * be told.
 */
const weekEnd = (r: RingAccount, now: number): WeekEnd | null => {
  if (r.limitOn === "week") {
    return { fullAt: r.backAt, outAt: now };
  }
  const { resetsAt = null, runsOutAt = null } = r.week ?? {};
  return runsOutAt !== null && resetsAt !== null && runsOutAt < resetsAt
    ? { fullAt: resetsAt, outAt: runsOutAt }
    : null;
};

/** When an account's week runs out at its pace, before it is full again; null when it lasts, or a limit stops it already. */
export const weekOut = (r: RingAccount, now: number): number | null =>
  r.state === "limit" ? null : (weekEnd(r, now)?.outAt ?? null);

/** Every account runs out: when the last does, and which is full again first. */
export interface AllOut {
  at: number;
  first: { at: number; ring: RingAccount } | null;
}

/**
 * When every one of `rings` has spent its week, each at its own pace, where
 * each runs out before it is full again; null when one lasts, or all are
 * spent already. As one runs out its sessions go to the others, so it is
 * the latest it can be.
 */
export function allOut(
  rings: readonly RingAccount[],
  now: number
): AllOut | null {
  const ends = rings.flatMap((ring) => {
    const end = weekEnd(ring, now);
    return end ? [{ ...end, ring }] : [];
  });
  if (ends.length < rings.length) {
    return null;
  }
  const at = Math.max(now, ...ends.map((one) => one.outAt));
  const [first] = ends
    .flatMap(({ fullAt, ring }) =>
      fullAt === null ? [] : [{ at: fullAt, ring }]
    )
    .sort((a, b) => a.at - b.at);
  return at > now ? { at, first: first ?? null } : null;
}

/** A moment that leads a line: "Today 23:40", "Tomorrow 03:57", "Tue 09:00". */
const leadTime = (at: number, now: number): string => {
  const when = nearTime(at, now);
  return `${when.charAt(0).toUpperCase()}${when.slice(1)}`;
};

/** A tile's figure where its account's week runs out before it is full again: when. */
const weekFigure = (r: RingAccount, now: number): TileFigure | null => {
  const at = weekOut(r, now);
  return at === null
    ? null
    : {
        back: false,
        figure: guess(r.state === "stale", leadTime(at, now)),
        label: usageStripWords.weekRunsOut,
      };
};

/**
 * What a tile says of its account beside its figure, its limits and its
 * sessions, which each say their own: a reading out of date, a reserve
 * reached, and where the figure is the week's end, the 5-hour limit that
 * stops it sooner. Nothing for most. `c`: Claude's answer; none for a plan.
 */
export function tileSentence(
  r: RingAccount,
  c: ClaudeRings | null,
  now: number
): Part[] {
  const said: Part[][] = [];
  if (r.stale && r.seenAt !== null) {
    said.push([
      "Hasn’t reported for ",
      fig(fmt(now - r.seenAt)),
      ", so this may be out of date.",
    ]);
  }
  if (r.state === "reserve") {
    said.push(["Reserve reached. New work goes elsewhere."]);
  }
  const stop = weekOut(r, now) === null ? null : stopFor(r, c, now);
  if (stop?.limit === "5-hour" && stop.at > now) {
    said.push([
      stop.by === "pace"
        ? "Its 5-hour limit runs out in "
        : "Its 5-hour limit stops new sessions in ",
      fig(fmt(stop.at - now)),
      ".",
    ]);
  }
  return said.flatMap((parts, i) => (i === 0 ? parts : [" ", ...parts]));
}

/** What an account's figure counts to at its limit: the limit full again. */
const untilFull = (r: RingAccount): string =>
  usageStripWords.untilFull(
    r.bindName === "5-hour" ? "5-hour limit" : r.bindName
  );

/**
 * A tile's figure, beside its mark, and what the figure is: how long it
 * lasts, or at its limit (`back`, drawn after the refresh mark, as the
 * popover's cell does) how long until it's back.
 */
export interface TileFigure {
  back: boolean;
  figure: string;
  label: string;
}

/** A tile's figure: when its week runs out, where that is before its reset; else how long it lasts, or how long until it's back. */
export function tileFigure(
  r: RingAccount,
  c: ClaudeRings,
  now: number
): TileFigure {
  if (r.state === "limit") {
    return {
      back: true,
      figure: until(r.backAt, now),
      label: untilFull(r),
    };
  }
  const week = weekFigure(r, now);
  if (week) {
    return week;
  }
  const carrying = r.id === c.carry?.id;
  if (r.neverBackup && !carrying) {
    return {
      back: false,
      figure: usageStripWords.beyondWindow,
      label: "never a backup",
    };
  }
  // The same stop the popover's cell says, naming the limit it runs out on.
  const stop = stopFor(r, c, now);
  const figure =
    stop === null ? usageStripWords.beyondWindow : fmt(stop.at - now);
  let label: string = usageStripWords.untilStop;
  if (stop?.by === "pace") {
    label = `until its ${stop.limit} limit runs out`;
  } else if (stop !== null && stop.at <= now) {
    label = usageStripWords.stopped(stop.limit);
  } else if (stop !== null) {
    // An idle account's stop is as if it took over now, as its dial's tip says.
    label = `${usageStripWords.untilStopped(stop.limit)}${isIdle(r, c) ? usageStripWords.ifNow : ""}`;
  }
  return {
    back: false,
    figure,
    label: r.state === "stale" ? `${label} (last known)` : label,
  };
}

/** Opencode's figure beside its mark, and what it is. */
export function openCodeFigure(o: RingAccount, now: number): TileFigure {
  const time = cellTime(o, null, now);
  if (time.kind === "back") {
    return {
      back: true,
      figure: time.figure ?? "",
      label: untilFull(o),
    };
  }
  const week = weekFigure(o, now);
  if (week) {
    return week;
  }
  const stop = stopFor(o, null, now);
  return {
    back: false,
    figure: time.guess ? `~${time.figure}` : time.figure,
    label:
      stop === null
        ? usageStripWords.untilOut
        : `until its ${stop.limit} limit runs out`,
  };
}

/** The page's lead where every account runs out: when the last does, which is full again first, and new sessions stopping sooner. */
export function allOutLead(
  out: AllOut,
  c: ClaudeRings,
  now: number
): { figure: string; of: string; say: Part[] } {
  const { at, first } = out;
  const sooner: Part[] =
    c.stopAt !== null && c.stopAt > now && c.stopAt < at
      ? [" New sessions stop sooner, in ", fig(fmt(c.stopAt - now)), "."]
      : [];
  const full: Part[] = first
    ? [
        strong(first.ring.name),
        first.at < at
          ? " is full again before that, "
          : " is the first full again, ",
        fig(nearTime(first.at, now)),
        ".",
      ]
    : [];
  return {
    figure: leadTime(at, now),
    of: usageStripWords.lastRunsOut,
    say: [...full, ...sooner],
  };
}

/** The page's lead sentence: who carries you, until when, and what then. */
export function leadSentence(c: ClaudeRings, now: number): Part[] {
  const back: Part[] =
    c.back && c.backAt !== null
      ? [
          " You’re back on ",
          strong(c.back.name),
          " in ",
          fig(fmt(c.backAt - now)),
          ".",
        ]
      : [];
  if (!c.carry) {
    return c.back && c.backAt !== null
      ? [
          "Nothing can carry you now. ",
          strong(c.back.name),
          " is back in ",
          fig(fmt(c.backAt - now)),
          ".",
        ]
      : ["Nothing can carry you now."];
  }
  // With no one after it, its time is the lead's own figure.
  const carryEnd = c.next ? c.carry.carryUntil : null;
  const parts: Part[] =
    c.next === null || carryEnd === null
      ? [strong(c.carry.name), " takes your new sessions."]
      : [
          strong(c.carry.name),
          " takes your new sessions for ",
          fig(fmt(carryEnd - now)),
          ", then ",
          strong(c.next.name),
          ".",
        ];
  if (c.stale && c.stale.seenAt !== null) {
    return [
      ...parts,
      " ",
      strong(c.stale.name),
      " last reported ",
      fig(fmt(now - c.stale.seenAt)),
      " ago, so the time after that is a guess.",
    ];
  }
  if (c.stopAt === null) {
    return parts;
  }
  const others = c.accounts.filter((r) => r.id !== c.carry?.id);
  const limited = c.next ? undefined : others.find((r) => r.state === "limit");
  if (limited && limited.backAt !== null) {
    return [
      ...parts,
      " ",
      strong(limited.name),
      " is at its limit and back in ",
      fig(fmt(limited.backAt - now)),
      ", so nothing carries you in between.",
      ...(c.back && c.back.id !== limited.id ? back : []),
    ];
  }
  const reserved = others.find((r) => r.state === "reserve");
  if (reserved) {
    return [
      ...parts,
      " ",
      strong(reserved.name),
      " reached its weekly reserve: it keeps its ",
      ...sessionsSaid(reserved.sessions.length),
      ", and new work goes elsewhere.",
      ...back,
    ];
  }
  return [...parts, ...back];
}

/** One limit in a tile's key. */
export interface KeyRow {
  /** When it is full again, said; null where the tile's figure says it, or it is full. */
  again: string | null;
  /** Which day of its seven a week is on. */
  day: string | null;
  /** The disc (5-hour), the rim (week), or no glyph (month). */
  glyph: "disc" | "rim" | null;
  group: "session" | "weekly" | "monthly";
  label: string;
  /** Percent left of it. */
  left: number;
  /** It is spent: its glyph goes to the track's grey. */
  limit: boolean;
}

/** Which day of its seven a week that is full again at `resetsAt` is on: "day 3 of 7". */
const dayOfWeek = (resetsAt: number | null, now: number): string | null => {
  const opened =
    resetsAt === null
      ? null
      : openedAt({
          group: "weekly",
          resetsAt: new Date(resetsAt).toISOString(),
        });
  return opened === null
    ? null
    : usageStripWords.dayOf(Math.floor((now - opened) / DAY_MS) + 1);
};

/** An account's key: the 5-hour (the disc), then the week (the rim), then the month. */
export function keyRows(r: RingAccount, now: number): KeyRow[] {
  const rowOf = (
    window: RingWindow | null,
    row: Pick<KeyRow, "glyph" | "group" | "label" | "limit">,
    again: (at: number) => string
  ): KeyRow[] => {
    if (!window) {
      return [];
    }
    const left = row.limit ? 0 : Math.round(window.left);
    return [
      {
        ...row,
        again:
          window.resetsAt === null || row.limit || left >= 100
            ? null
            : again(window.resetsAt),
        day: row.group === "weekly" ? dayOfWeek(window.resetsAt, now) : null,
        left,
      },
    ];
  };
  const inSpan = (at: number): string =>
    usageStripWords.fullAgainIn(until(at, now));
  return [
    ...rowOf(
      r.w5,
      {
        glyph: "disc",
        group: "session",
        label: "5-hour",
        limit: r.limitOn === "5h",
      },
      inSpan
    ),
    ...rowOf(
      r.week,
      {
        glyph: "rim",
        group: "weekly",
        label: "Week",
        limit: r.limitOn === "week" && (r.month?.left ?? 1) > 0,
      },
      (at) => usageStripWords.fullAgain(dayTime(at, now))
    ),
    ...rowOf(
      r.month,
      {
        glyph: null,
        group: "monthly",
        label: "Month",
        limit: (r.month?.left ?? 1) <= 0,
      },
      inSpan
    ),
  ];
}
