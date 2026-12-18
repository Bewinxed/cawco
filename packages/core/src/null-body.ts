/** The statuses whose response carries no body (Fetch: "null body status"): the Response constructor throws on one given any body, an empty string included. */
const NULL_BODY = new Set([101, 103, 204, 205, 304]);

/** Whether a response at `status` carries no body (Fetch: "null body status"). */
export const nullBodyStatus = (status: number): boolean =>
  NULL_BODY.has(status);
