/** Epoch ms `at` as a day and a UTC time ("4 Dec, 21:54 UTC"): for a reader whose own zone isn't known where the words are written. */
export const utcWords = (at: number): string =>
  `${new Date(at).toLocaleString("en-GB", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    timeZone: "UTC",
  })} UTC`;
