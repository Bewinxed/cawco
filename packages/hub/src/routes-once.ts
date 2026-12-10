/**
 * Each of the hub's routes registered once. Elysia takes a second
 * registration of a method and path without a word, and the later handler
 * answers: two copies of `GET /api/instances/:id/block-picks` stood in a row
 * in artifacts/routes.ts, the same handler twice, and nothing said so. A
 * second registration of a route is a mistake whichever handler it holds, so
 * the hub refuses to be built with one: at its start, and on every check,
 * which builds it in-process (scripts/hub-in-process.ts) to write its wire.
 */

/**
 * Throws naming each method and path in `routes` (an Elysia app's
 * `routes`) that is registered more than once.
 */
export const routesOnce = (
  routes: readonly { method: string; path: string }[]
): void => {
  const seen = new Set<string>();
  const twice = new Set<string>();
  for (const { method, path } of routes) {
    const route = `${method} ${path}`;
    (seen.has(route) ? twice : seen).add(route);
  }
  if (twice.size > 0) {
    throw new Error(
      `the hub registers these routes more than once, and Elysia answers each with its last handler: ${[...twice].join(", ")}`
    );
  }
};
