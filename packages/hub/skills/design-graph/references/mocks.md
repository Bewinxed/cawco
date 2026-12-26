# Where a mock stands

A mock stands at the component's data, so the component in the frame is the product's own. Find where the component takes each thing from, and mock there:

| The component takes it from | The mock |
| --- | --- |
| A prop | The story's `args`; the fixture's `$state` for what a press changes |
| An event it sends | The fixture's handler, through the prop that takes the event: the wait, then the answer the story's mock holds |
| A store module | Written through the store's own writers in the story's `beforeEach` |
| A store behind a provider | A decorator per story that makes and provides the instance |
| The server's reads | The server met at the network's edge in the story's `beforeEach` (the dashboard's `standHub`) |
| A call the server lacks yet | One new function in the store the component reads; the mock stands at that function, and your report names it for the build |

## A prop, and an event

The story's `args` are the props; a dial sets a tuning value on the live instance in place. An event leaves through the prop that takes it (`onpick`, `onchange`). A fixture's handler answers it as the server would: it holds the wait in its own `$state`, then writes the answer the story's mock holds, and the component draws both from its props.

The Dials face lists every prop the mounted component declares, so a fixture's `$props()` declare only what a dial tunes, a list's records and the replay count. Each state's situation (which answer the server gives, which machine is away) is set inside its story: its `beforeEach` writing the store or standing the server, or a decorator providing it.

## A store module

A story puts a store module (the board, the hub's socket) in its state by importing it inside its `beforeEach` and writing it through the store's own writers:

```ts
async beforeEach() {
  const board = await import("./stores/board.svelte");
  board.holdMachines(machines);
}
```

That story runs in a module runner of its own: its runner evaluates the states file, what its setup brings in with `import()` (and, for a fixture, the stores it imports), and every module between them, and takes every other module from the page, so each story of one file holds its own value on one page and the store's derived views read what was written. The `import()` is what makes a store the story's own, wherever it stands: in the `beforeEach`, in a helper that returns one, or in a fixture's function it calls. The component stays as it is, and a renamed writer fails the type check. Before every mount of a story the stage makes it ready as Storybook does: a fresh runner, then its `loaders` (their results in the context's `loaded`), then its `beforeEach`, the meta's first. So a state reads as seeded on every visit, whatever a press wrote on the last one. A function `beforeEach` returns runs as the story unmounts: return one that undoes what it set on the page itself (a global, a listener).

Where a person steps through a design, its stories follow one another in one running app, so a switch is quick and the app is in memory once. CawCo finds which can, by drawing each after the others; one that then looks different from how it looks alone gets the app loaded anew at each visit, which is slower. Three habits keep a story in the shared app:

- Its `beforeEach` writes every value the story shows, the ordinary ones too: the list that is empty, the panel that is shut.
- The function its `beforeEach` returns ends what the story started: a timer, a stream, a listener.
- Its records are fixed. A story that draws something random each time can't be compared with itself.

Seeding a store:

- Seed through `import()`, of the store or of a fixture that writes it. A fixture imported statically writes the page's store, which every frame shares.
- A static import of a store in a states file is the one store every frame shares, and the lint refuses it; `import type` is free.
- A press that changes what the store holds is answered by the fixture's handler, through the same writers. The fixture stands between the states file and the store, so it writes the story's own copy.

### A list read from a store

The Controls face counts the records a story's component takes as a prop (`rows`, `sessions`), from one to as many as the story holds, and its Long names draws the ones with the longest `name`, `title`, `label` or `heading`. It reads no store. So the fixture takes the records as a prop and writes the store from it, again each time the prop changes:

```svelte
<script lang="ts">
  let { sessions }: { sessions: Session[] } = $props();
  $effect(() => {
    const now = sessions;
    import("./stores/board.svelte").then((board) => board.holdSessions(now));
  });
</script>
<SessionList />
```

The story's `args` hold the real records (`args: { sessions: SESSIONS }`), and the person's count and Long names come back as `dials`, under the story: `{ "sessions.count": 6, "sessions.longNames": true }`.

## A store behind a provider

A store read through a provider (Pinia, Jotai, a React or Svelte context) is given by a decorator per story, never seeded in `beforeEach`: the decorator makes the store's instance and provides it, as the app's root does, and the story's `beforeEach` writes that instance.

A provider the app's root gives its whole tree (a tooltip provider, a theme) goes in the project's `.storybook/preview.*`, whose decorators wrap every story outside its own (the dashboard's `apps/dashboard/.storybook/preview.ts`), never in each states file's decorators. A page-wide singleton, such as the dashboard's lightbox, stays out of both: one round each story opens one per drawing.

## The server's reads

A component that reads the server reads it as it does in the app, and the story meets its requests at the network's edge with Mock Service Worker. The dashboard's is `standHub` (`apps/dashboard/src/lib/cawco/hub/hub-fixture.ts`), called in the meta's `beforeEach`:

```ts
async beforeEach() {
  const { standHub } = await import("#lib/cawco/hub/hub-fixture.js");
  await standHub({ http: [http.get(`*${hubPath(hub.api.connections)}`, () => HttpResponse.json({ connections: [] }))] });
}
```

It takes the page's socket to the hub and sends its board, so the page has the hub reached; `reach: "unreached"` leaves the socket open with no board (the page still connecting), `reach: "closed"` closes it (the page retrying). `http` answers the routes the component reads, and `command`, `control`, `fs` and `spawn` answer what it sends on the socket.

A page has one network, so a states file stands on one hub. Frames that need the hub in another state (unreached rather than reached) go in a states file of their own. Frames that need different answers read different records on the one hub: each story names its own project or session id, and the handler answers by that id.

## A call the server lacks yet

The design adds a call the server does not have (asking a provider whether a limit still holds). The new part takes the answer as props and sends the ask as an event; the product component that holds it calls one new function in the store it already reads; the mock stands at that function. The server's side stays unbuilt, and your report names the function for the build.
