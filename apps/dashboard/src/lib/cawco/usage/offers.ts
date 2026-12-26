/**
 * What a provider has on an account's limits beside their use (core
 * `LimitOffers`, as `/api/accounts` answers it), as the usage screens show
 * it: the resets that can still be used, and each notice once, in the
 * provider's own words.
 */
import type { LimitNotice, LimitReset } from "@cawco/core/usage/types";
import { windowNoun } from "@cawco/core/usage/windows";
import type { AccountsView } from "../stores/accounts.svelte";
import { nearTime } from "../usage";

/** The account's unused resets still in time, the first to end first. */
export const resetsOn = (
  view: Pick<AccountsView, "offers"> | null,
  accountId: string,
  now: number
): LimitReset[] =>
  (view?.offers.find((one) => one.accountId === accountId)?.resets ?? [])
    .filter((one) => one.endsAt === null || one.endsAt > now)
    .sort(
      (a, b) =>
        (a.endsAt ?? Number.POSITIVE_INFINITY) -
        (b.endsAt ?? Number.POSITIVE_INFINITY)
    );

/** How many resets those are, all told. */
export const countOf = (resets: readonly LimitReset[]): number =>
  resets.reduce((sum, one) => sum + one.left, 0);

/** The zones Anthropic names a time in, each a zone the browser knows. */
const ZONES: Readonly<Record<string, string>> = {
  ET: "America/New_York",
  PT: "America/Los_Angeles",
  UTC: "UTC",
};

const MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

/** A time as Anthropic's notices write one: "Jan 3, 4pm PT". Any other writing is left as it is. */
const WRITTEN =
  /\b(?<month>Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) (?<day>\d{1,2}), (?<hour>1[0-2]|[1-9])(?::(?<minute>[0-5]\d))?(?<half>am|pm) (?<zone>ET|PT|UTC)\b/u;

/** How far ahead of UTC `zone` stands at `at`, ms. */
const aheadOf = (zone: string, at: number): number => {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      day: "numeric",
      hour: "numeric",
      hourCycle: "h23",
      minute: "numeric",
      month: "numeric",
      second: "numeric",
      timeZone: zone,
      year: "numeric",
    })
      .formatToParts(at)
      .map((part) => [part.type, Number(part.value)])
  );
  return (
    Date.UTC(
      parts.year ?? 0,
      (parts.month ?? 1) - 1,
      parts.day,
      parts.hour,
      parts.minute,
      parts.second
    ) - at
  );
};

/** The moment {@link WRITTEN} names: with no year written, the one nearest `now`. */
const momentOf = (
  written: Record<string, string | undefined>,
  now: number
): number => {
  const { day, half, hour, minute, month, zone } = written;
  const clock = (Number(hour) % 12) + (half === "pm" ? 12 : 0);
  const thisYear = new Date(now).getUTCFullYear();
  const wall = [thisYear - 1, thisYear, thisYear + 1]
    .map((year) =>
      Date.UTC(
        year,
        MONTHS.indexOf(month ?? ""),
        Number(day),
        clock,
        Number(minute ?? 0)
      )
    )
    .reduce((nearest, one) =>
      Math.abs(one - now) < Math.abs(nearest - now) ? one : nearest
    );
  return wall - aheadOf(ZONES[zone ?? ""] ?? "UTC", wall);
};

/** One statement of a notice: its words, and where it goes when it names an address. */
interface NoticePart {
  href: string | null;
  text: string;
}

/** A notice as it is shown: the limit it is about, and its statements. */
export interface ShownNotice {
  group: LimitNotice["group"];
  limit: string;
  parts: NoticePart[];
  /** How many times the usual use the limit takes, where the notice says: "2x". */
  times: string | null;
}

/** A multiple as a notice writes one: "2x", "1.5x". */
const TIMES = /\b\d+(?:\.\d+)?x\b/u;
/** An address of Anthropic's, written with no scheme: "clau.de/2x-terms". */
const ADDRESS =
  /\b(?:clau\.de|claude\.com|claude\.ai|anthropic\.com)\/[\w/-]+/u;
/** What parts a notice's statements. */
const PARTED = /\s*·\s*/u;

/** `notice` with the time it names in the reader's own zone; null once that time has passed. */
const shownOf = (
  { group, text }: LimitNotice,
  now: number
): ShownNotice | null => {
  const written = WRITTEN.exec(text);
  const ends = written?.groups ? momentOf(written.groups, now) : null;
  if (ends !== null && ends <= now) {
    return null;
  }
  const said =
    written && ends !== null
      ? text.replace(written[0], nearTime(ends, now))
      : text;
  return {
    group,
    limit: windowNoun({ group, scopeLabel: null }),
    parts: said.split(PARTED).map((part) => {
      const address = ADDRESS.exec(part)?.[0];
      return { href: address ? `https://${address}` : null, text: part };
    }),
    times: TIMES.exec(text)?.[0] ?? null,
  };
};

/** What the providers say of the accounts' limits, each statement once however many accounts carry it. */
export const noticesOn = (
  view: Pick<AccountsView, "offers"> | null,
  accountIds: readonly string[],
  now: number
): ShownNotice[] => {
  const said = new Map(
    (view?.offers ?? [])
      .filter((one) => accountIds.includes(one.accountId))
      .flatMap((one) => one.notices)
      .map((one) => [JSON.stringify([one.group, one.text]), one])
  );
  return [...said.values()].flatMap((one) => shownOf(one, now) ?? []);
};
