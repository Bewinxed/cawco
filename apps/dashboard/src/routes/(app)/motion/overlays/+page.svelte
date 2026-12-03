<script lang="ts">
  /**
   * OVERLAYS BENCH (dev only): one of each kit overlay, as the app draws
   * them, each opened by its own button (`data-open`), each with a control
   * inside (`data-inside`) that counts the press and closes it; and the page
   * itself, a button under the whole screen (`data-page`) that counts the
   * presses that reach it. `?only=<kind>` shows that overlay's opener alone,
   * so what it opens stands over the page and nothing else. A script reads
   * the counts from `window.__overlays`: a control in an open overlay takes
   * a press on the first try, and once it has closed the next press, where
   * it stood, lands on the page. `show(kind)`
   * opens one from code, over another already open (layer-stack).
   * `?under=ledger` draws a ledger under the openers as the routines view
   * draws one (`layout="ledger" stickyBand`, its band's heads sticky at
   * `z-2`), so what opens there stands over a sticky band (layer-stack).
   */
  import { Button } from "#lib/components/ui/button/index.js";
  import * as ContextMenu from "#lib/components/ui/context-menu/index.js";
  import * as Dialog from "#lib/components/ui/dialog/index.js";
  import * as Drawer from "#lib/components/ui/drawer/index.js";
  import * as DropdownMenu from "#lib/components/ui/dropdown-menu/index.js";
  import * as Popover from "#lib/components/ui/popover/index.js";
  import * as Select from "#lib/components/ui/select/index.js";
  import * as Sheet from "#lib/components/ui/sheet/index.js";
  import * as Table from "#lib/components/ui/table/index.js";
  import { Well } from "#lib/components/ui/well/index.js";
  import { page } from "$app/state";

  const KINDS = [
    "sheet",
    "dialog",
    "alert-dialog",
    "drawer",
    "dropdown-menu",
    "popover",
    "select",
    "context-menu",
  ] as const;
  type Kind = (typeof KINDS)[number];

  const only = page.url.searchParams.get("only");
  const ledger = page.url.searchParams.get("under") === "ledger";
  /** Whether `kind`'s opener is drawn. */
  const shows = (kind: Kind) => !only || only === kind;

  /** Presses each overlay's control took, and presses that reached the page. */
  const counts = $state<Record<Kind | "page", number>>({
    sheet: 0,
    dialog: 0,
    "alert-dialog": 0,
    drawer: 0,
    "dropdown-menu": 0,
    popover: 0,
    select: 0,
    "context-menu": 0,
    page: 0,
  });
  const open = $state<Record<Kind, boolean>>({
    sheet: false,
    dialog: false,
    "alert-dialog": false,
    drawer: false,
    "dropdown-menu": false,
    popover: false,
    select: false,
    "context-menu": false,
  });
  let chosen = $state("");

  /** The control inside `kind` was pressed: counted, and the overlay closes. */
  function inside(kind: Kind) {
    counts[kind] += 1;
    open[kind] = false;
  }

  Object.assign(globalThis, {
    __overlays: {
      counts: () => ({ ...counts }),
      open: () => ({ ...open }),
      // Opens `kind` from code, as the app opens one over another that holds
      // the page (Add machine from the new session's sheet).
      show: (kind: Kind) => {
        open[kind] = true;
      },
    },
  });
</script>

<svelte:head><title>Overlays bench · CawCo</title></svelte:head>

<main
  class={[
    "type-body relative grid grow gap-space-4 p-space-4 text-tx",
    // The ledger right under the openers, where what they open stands.
    ledger && "content-start",
  ]}
>
  <div
    data-slot="openers"
    class="relative z-1 flex flex-wrap content-start gap-space-2"
  >
    {#if shows("sheet")}
      <Sheet.Root bind:open={open.sheet}>
        <Sheet.Trigger data-open="sheet">
          {#snippet child({ props })}
            <Button {...props} size="sm" variant="neutral">Sheet</Button>
          {/snippet}
        </Sheet.Trigger>
        <Sheet.Content side="left" title="Sheet">
          <div
            data-slot="body"
            class={["min-h-0 flex-1 overflow-y-auto p-space-4", Sheet.scroller]}
          >
            <Button
              variant="primary"
              data-inside="sheet"
              onclick={() => inside("sheet")}>Press</Button
            >
          </div>
        </Sheet.Content>
      </Sheet.Root>
    {/if}

    {#if shows("dialog")}
      <Dialog.Root bind:open={open.dialog}>
        <Dialog.Trigger data-open="dialog">
          {#snippet child({ props })}
            <Button {...props} size="sm" variant="neutral">Dialog</Button>
          {/snippet}
        </Dialog.Trigger>
        <Dialog.Content>
          <Dialog.Header>
            <Dialog.Title>Dialog</Dialog.Title>
          </Dialog.Header>
          <Button
            variant="primary"
            data-inside="dialog"
            onclick={() => inside("dialog")}>Press</Button
          >
        </Dialog.Content>
      </Dialog.Root>
    {/if}

    {#if shows("alert-dialog")}
      <Dialog.Root bind:open={open["alert-dialog"]}>
        <Dialog.Trigger data-open="alert-dialog">
          {#snippet child({ props })}
            <Button {...props} size="sm" variant="neutral">Alert dialog</Button>
          {/snippet}
        </Dialog.Trigger>
        <Dialog.Content role="alertdialog" showCloseButton={false}>
          <Dialog.Header>
            <Dialog.Title>Alert dialog</Dialog.Title>
          </Dialog.Header>
          <Dialog.Footer>
            <Button
              onclick={() => {
                open["alert-dialog"] = false;
              }}
              variant="neutral">Cancel</Button
            >
            <Button
              variant="primary"
              data-inside="alert-dialog"
              onclick={() => inside("alert-dialog")}>Press</Button
            >
          </Dialog.Footer>
        </Dialog.Content>
      </Dialog.Root>
    {/if}

    {#if shows("drawer")}
      <Drawer.Root bind:open={open.drawer}>
        <Drawer.Trigger data-open="drawer">
          {#snippet child({ props })}
            <Button {...props} size="sm" variant="neutral">Drawer</Button>
          {/snippet}
        </Drawer.Trigger>
        <Drawer.Content title="Drawer">
          <div
            data-slot="body"
            class={["min-h-0 overflow-y-auto p-space-4", Drawer.scroller]}
          >
            <Button
              variant="primary"
              data-inside="drawer"
              onclick={() => inside("drawer")}>Press</Button
            >
          </div>
        </Drawer.Content>
      </Drawer.Root>
    {/if}

    {#if shows("dropdown-menu")}
      <DropdownMenu.Root bind:open={open["dropdown-menu"]}>
        <DropdownMenu.Trigger
          data-open="dropdown-menu"
          size="sm"
          variant="neutral">Dropdown menu</DropdownMenu.Trigger
        >
        <DropdownMenu.Content>
          <DropdownMenu.Item
            data-inside="dropdown-menu"
            onSelect={() => inside("dropdown-menu")}>Press</DropdownMenu.Item
          >
          <DropdownMenu.Item>Another</DropdownMenu.Item>
        </DropdownMenu.Content>
      </DropdownMenu.Root>
    {/if}

    {#if shows("popover")}
      <Popover.Root bind:open={open.popover}>
        <Popover.Trigger data-open="popover">
          {#snippet child({ props })}
            <Button {...props} size="sm" variant="neutral">Popover</Button>
          {/snippet}
        </Popover.Trigger>
        <Popover.Content>
          <Button
            variant="primary"
            data-inside="popover"
            onclick={() => inside("popover")}>Press</Button
          >
        </Popover.Content>
      </Popover.Root>
    {/if}

    {#if shows("select")}
      <Select.Root
        onValueChange={(value: string) => {
          chosen = value;
          counts.select += 1;
        }}
        type="single"
        value={chosen}
        bind:open={open.select}
      >
        <Select.Trigger data-open="select" look="field"
          >{chosen || "Select"}</Select.Trigger
        >
        <Select.Content>
          <Select.Item data-inside="select" label="Press" value="press" />
          <Select.Item label="Another" value="another" />
        </Select.Content>
      </Select.Root>
    {/if}

    {#if shows("context-menu")}
      <ContextMenu.Root bind:open={open["context-menu"]}>
        <ContextMenu.Trigger>
          <Well data-open="context-menu">Context menu</Well>
        </ContextMenu.Trigger>
        <ContextMenu.Content>
          <ContextMenu.Item
            data-inside="context-menu"
            onSelect={() => inside("context-menu")}>Press</ContextMenu.Item
          >
          <ContextMenu.Item>Another</ContextMenu.Item>
        </ContextMenu.Content>
      </ContextMenu.Root>
    {/if}
  </div>

  {#if ledger}
    <div class="relative z-1" data-slot="ledger">
      <Table.Root aria-label="Ledger" layout="ledger" stickyBand>
        <Table.Header>
          <Table.Row variant="band">
            <!-- biome-ignore-start lint/a11y/noHeaderScope: Table.Head renders a real <th>; biome only sees the component tag -->
            <Table.Head class="z-2" scope="col" variant="band">Name</Table.Head>
            <Table.Head class="z-2" scope="col" variant="band">When</Table.Head>
            <!-- biome-ignore-end lint/a11y/noHeaderScope: the heads above -->
          </Table.Row>
        </Table.Header>
        <Table.Body>
          {#each ["Morning digest", "Weekly review", "Release notes"] as name (name)}
            <Table.Row>
              <Table.Cell>{name}</Table.Cell>
              <Table.Cell>Mon 09:00</Table.Cell>
            </Table.Row>
          {/each}
        </Table.Body>
      </Table.Root>
    </div>
  {/if}

  <!-- The page: what a press after an overlay closes must reach, wherever
       the overlay stood. The whole content area under the openers (its
       positioned box, the shell's page), so a press where an overlay stood
       lands on it once the overlay has gone, and the shell's own chrome (the
       top bar, the burger) stays the shell's. -->
  <button
    class="select-none absolute inset-0 z-0 grid items-box-end justify-items-center border-none border-current bg-transparent p-space-4 text-tx-2"
    data-page
    onclick={() => {
      counts.page += 1;
    }}
    type="button"
  >
    The page · {counts.page}
  </button>
</main>
