import { type ArtifactPlace, artifactStopOf } from "@cawco/core/artifact-needs";
import { artifactTabPath } from "@cawco/core/preview/routes";

/** The places a link to an artifact names, each its own query parameter. */
const PLACES = ["pin", "card", "change"] as const;

/**
 * The dashboard's address of artifact `id`'s own tab: the pane alone, its
 * head and its tools, filling a tab (routes/preview/[id]), which every link
 * to an artifact opens, at the pin, decision card or change `at` names.
 */
export const previewTabHref = (
  id: string,
  at: ArtifactPlace = { top: true }
): string => {
  const named = Object.entries(at).filter(([name]) => name !== "top");
  return named.length === 0
    ? artifactTabPath(id)
    : `${artifactTabPath(id)}?${new URLSearchParams(
        named.map(([name, value]) => [name, String(value)])
      )}`;
};

/** The place an artifact's link names (`?pin=`, `?card=`, `?change=`); its top when it names none. */
export const placeLinked = (
  query: Pick<URLSearchParams, "get" | "has">
): ArtifactPlace => {
  const name = PLACES.find((one) => query.has(one));
  return artifactStopOf(name ? `${name}:${query.get(name)}` : null);
};
