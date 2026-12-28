/** Which git URLs name a remote across the network. */

/** A URL with a scheme, `<scheme>://`. */
export const SCHEME_URL = /^[a-z][a-z0-9+.-]*:\/\//iu;
/** git's scp-like ssh form, `[<user>@]<host>:<path>`: "only recognized if there are no slashes before the first colon" (git-scm.com/docs/git-clone, "GIT URLS"). */
const SCP_LIKE = /^(?:[^@/\s]+@)?[^/:\s]+:\S/u;
/** The schemes git takes for ssh (git's connect.c `url_is_local_not_ssh` and `parse_connect_url`). */
const SSH_SCHEMES: ReadonlySet<string> = new Set([
  "ssh:",
  "git+ssh:",
  "ssh+git:",
]);

/**
 * Whether `url` names a remote across the network, which only a credential
 * opens: an `http(s)://` or ssh URL (`ssh://`, scp-like), on any host. A
 * local path or `file://` holds no credential: git inside the boundary
 * reaches it under the boundary's own file rules, never through the door.
 * Nor is a word git on the host would read as an option, which the scp-like
 * form otherwise lets in (`--upload-pack=<command>:x`).
 */
export const isNetworkRemote = (url: string): boolean => {
  if (url.startsWith("-")) {
    return false;
  }
  if (!SCHEME_URL.test(url)) {
    return SCP_LIKE.test(url);
  }
  try {
    const { protocol } = new URL(url);
    return (
      protocol === "https:" || protocol === "http:" || SSH_SCHEMES.has(protocol)
    );
  } catch {
    return false;
  }
};
