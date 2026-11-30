import { readSkeletonShapes } from "#lib/components/ui/skeleton/shape.js";
import type { LayoutServerLoad } from "./$types";

/**
 * The shape each skeleton slot was last seen in, read off the request's
 * cookie (skeleton/shape.ts), so every route's SkeletonOf draws its bones in
 * that shape in the server's HTML and nothing moves when the content lands.
 */
export const load: LayoutServerLoad = ({ cookies, url }) => ({
  skeletonShapes: readSkeletonShapes(cookies, url),
});
