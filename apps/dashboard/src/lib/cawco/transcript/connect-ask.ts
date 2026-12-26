/**
 * A connect ask's sign-in address, split for reading (ConnectAddress): the
 * person sees the whole address before anything opens, its host where the
 * eye finds it (MCP URL-mode elicitation: "MUST show the full URL to the
 * user for examination before consent", "SHOULD highlight the domain of the
 * URL to mitigate subdomain spoofing").
 */

/** A sign-in address: its scheme, its host, and the rest. */
const ADDRESS = /^(https?:\/\/)([^/?#]+)(.*)$/iu;

/** The address split for reading: its host in strong ink, the rest muted. */
export function addressParts(url: string): {
  head: string;
  host: string;
  rest: string;
} {
  const at = ADDRESS.exec(url);
  return at
    ? { head: at[1], host: at[2], rest: at[3] }
    : { head: "", host: url, rest: "" };
}
