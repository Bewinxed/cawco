import {
  readSkeletonLayers,
  readSkeletonShapes,
} from "#lib/components/ui/skeleton/shape.js";
import type { LayoutServerLoad } from "./$types";

/**
 * The shape each skeleton slot was last seen in, and the layer its box last
 * fitted, read off the request's cookies (skeleton/shape.ts), so every
 * route's SkeletonOf draws its bones in that shape and that layer alone in
 * the server's HTML and nothing moves when the content lands.
 */
export const load: LayoutServerLoad = ({ cookies, url }) => ({
  skeletonShapes: readSkeletonShapes(cookies, url),
  skeletonLayers: readSkeletonLayers(cookies, url),
});
