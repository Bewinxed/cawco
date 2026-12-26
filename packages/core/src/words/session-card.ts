/**
 * A session's card (the dashboard's SessionCard, beside its row or its
 * chip): what it waits on the person for, over the last thing it said.
 */
export const sessionCardWords = {
  /** Over an ask one of its delegates made: which. */
  from: (delegate: string) => `From ${delegate}`,
  /** A failure with no reason given. */
  failedUnsaid: "It failed without saying why.",
  /** Nothing said, nothing waiting. */
  quiet: "Nothing said yet.",
};
