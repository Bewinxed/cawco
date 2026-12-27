import type { LimitNotice, LimitWindow } from "./types";

/**
 * What an offer does to a limit, read from Anthropic's own words on it
 * ({@link LimitNotice}): "Up to 2x usage until Jan 3, 4pm PT · Terms apply:
 * clau.de/2x-terms" is "2x" until that moment.
 */

/** The zones Anthropic names a time in, each by its IANA name. */
const ZONES: Readonly<Record<string, string>> = {
  ET: "America/New_York",
  PT: "America/Los_Angeles",
  UTC: "UTC",
};

const MONTHS = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ");

/** A time as a notice writes one: "Jan 3, 4pm PT". */
const WRITTEN =
  /\b(?<month>Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) (?<day>\d{1,2}), (?<hour>1[0-2]|[1-9])(?::(?<minute>[0-5]\d))?(?<half>am|pm) (?<zone>ET|PT|UTC)\b/u;
/** A multiple as a notice writes one: "2x", "1.5x". */
const TIMES = /\b\d+(?:\.\d+)?x\b/u;
/** What parts a notice's statements; the offer is its first. */
const PARTED = "·";

/** How far ahead of UTC `zone` stands at `at`, ms. */
const aheadOf = (zone: string, at: number): number => {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      day: "numeric",
      hour: "numeric",
      hourCycle: "h23",
      minute: "numeric",
      month: "numeric",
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
      parts.minute
    ) - at
  );
};

/** The moment `text` names, epoch ms: with no year written, the one nearest `now`; null when it names none. */
const endOf = (text: string, now: number): number | null => {
  const written = WRITTEN.exec(text)?.groups;
  if (!written) {
    return null;
  }
  const { day, half, hour, minute, month, zone } = written;
  const year = new Date(now).getUTCFullYear();
  const wall = [year - 1, year, year + 1]
    .map((one) =>
      Date.UTC(
        one,
        MONTHS.indexOf(month ?? ""),
        Number(day),
        (Number(hour) % 12) + (half === "pm" ? 12 : 0),
        Number(minute ?? 0)
      )
    )
    .reduce((nearest, one) =>
      Math.abs(one - now) < Math.abs(nearest - now) ? one : nearest
    );
  return wall - aheadOf(ZONES[zone ?? ""] ?? "UTC", wall);
};

/**
 * How many times the usual use a limit of `group` takes at `now`, "2x", as
 * `notices` say; null with no offer on it, or once the time the offer names
 * has passed.
 */
export const offerTimes = (
  notices: readonly LimitNotice[],
  group: LimitWindow["group"],
  now: number
): string | null => {
  for (const notice of notices) {
    const [offer = ""] = notice.text.split(PARTED);
    const [times] = TIMES.exec(offer) ?? [];
    const end = endOf(offer, now);
    if (notice.group === group && times && (end === null || end > now)) {
      return times;
    }
  }
  return null;
};
