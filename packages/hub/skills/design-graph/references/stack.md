# Where the graph runs

Look at the repository before you build. The **stage** is the project's own toolchain, kept running by CawCo, that mounts a states file's stories live.

- **No code yet** (no `package.json`, no app): the project starts as code now, and the graph's component is its first real file. Take the stack the person or the brief named; when none is named, ask once with a one-card decision page (the `decision-page` skill: SvelteKit, Vite with React or Vue, Astro, Nuxt), then scaffold it with that framework's own creator in the repository root: `npx sv create`, `npm create vite@latest`, `npm create astro@latest`, `npx nuxi@latest init`, `npx create-next-app@latest`. Install and commit the scaffold on its own. Done when the project's dev command starts and the scaffold is committed.
- **A Vite, Astro or Nuxt project** has a stage: live stories on the design graph (`SKILL.md`). In Astro the graph mounts the project's framework components (Svelte, Vue, React, Solid, Preact), never an `.astro` file.
- **Any other stack** (Next.js, Angular CLI, plain webpack, a custom server, Flutter, SwiftUI, Compose), **or an Astro component (`.astro`)**, has no stage. Each design, and each direction, is a design folder (`html.md`): `directions: [{ html, name, line }, …]` or `{ dir, name, line }`, each page the piece in the state that tells it, drawn in HTML on the project's CSS. A web project's CSS is what its build emits: run the build and inline it. Flutter, SwiftUI and Compose have no CSS: write it from the project's design tokens. Pins on a page carry no `file:line`.
- **A direction not in the codebase yet** is a live story, the new part written in the project's own language and framework so it carries into the build. An idea you judge throwaway may be a design folder instead, on any stack.

## Where a states file goes

`git ls-files '*.stories.*'` in the toolchain root (the folder holding the `vite.config`, `astro.config` or `nuxt.config`) decides it:

- **It lists some**: the project keeps its states files in git. Yours goes beside its component.
- **It lists none**: CawCo keeps them out of the project's git and lands them with your work. Yours goes in `.cawco/ui-mocks` under the toolchain root, at the path it would have beside its component: `src/lib/Card.svelte` has `.cawco/ui-mocks/src/lib/Card.stories.ts`. That path makes it the component's own in `design_map`.

What only states files use (a fixture, a mock, a picture) goes with them, by the same rule. From `.cawco/ui-mocks`, import the product by the project's alias (`#lib/…`, `$lib/…`, `@/…`), or by relative path when it has none, and other mock files by relative path; product code imports nothing from there, since a build has no such file. Git ignores the folder, so a search skips it unless you name it.

`artifact_create` refuses a file at the other place and names the right one.

On **Tailwind 3**, a class only a mock file uses is drawn once the project's `content` names the folder: `content: [..., "./.cawco/ui-mocks/**/*.{ts,tsx,svelte,vue}"]`. Tailwind 4 needs nothing.
