/**
 * What the fixtures import as a file of the dashboard would, declared here
 * because it resolves only inside the dashboard: its own modules, SvelteKit's
 * and Vite's. A fixture is judged by what it plants, never by what these are.
 */
/// <reference types="../../../apps/dashboard/node_modules/vite/client" />
declare module "#lib/*";
declare module "$app/*";
