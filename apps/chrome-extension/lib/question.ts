/**
 * The extension's window (entrypoints/ask), which asks one question and has
 * one answer: what the frame in the dashboard (entrypoints/link) gives it in
 * its address, which no web page can open, and what it says back.
 */
export interface Question {
  /** The CawCo that asks, as the browser vouches for it. */
  address: string;
  /** The session that asks, by its title. */
  asker?: string | undefined;
  /** The request it is about. */
  ceremony: string;
  /** The site asks for a new passkey. */
  creates: boolean;
  /** No CawCo is connected yet: whether this one is theirs. */
  first: boolean;
  /** The site's origin. */
  origin: string;
}

/** The person pressed yes, and what the browser then said of the site: whether this extension may open it. A no closes the window. */
export interface Yes {
  ceremony: string;
  granted: boolean;
  type: "yes";
}

export const pageOf = ({
  address,
  asker,
  ceremony,
  creates,
  first,
  origin,
}: Question): string =>
  `ask.html?${new URLSearchParams({
    address,
    ceremony,
    origin,
    ...(asker ? { asker } : {}),
    ...(creates ? { creates: "" } : {}),
    ...(first ? { first: "" } : {}),
  })}`;

/** The question in the window's own address: {@link pageOf} wrote it. */
export const questionHere = (): Question => {
  const said = new URLSearchParams(location.search);
  return {
    address: said.get("address") ?? "",
    asker: said.get("asker") ?? undefined,
    ceremony: said.get("ceremony") ?? "",
    creates: said.has("creates"),
    first: said.has("first"),
    origin: said.get("origin") ?? "",
  };
};

/** The site as the browser grants it: its own host, on any port. */
export const accessTo = (origin: string): string =>
  `https://${new URL(origin).hostname}/*`;
