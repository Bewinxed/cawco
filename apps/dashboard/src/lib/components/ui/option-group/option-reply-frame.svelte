<script lang="ts">
  /**
   * The kit's OptionReply in a frame of its own (its states file's): a pick
   * among tiles keyed by digit, its reply row of answers in his own words
   * under them, one of the reply row's chips standing chosen while its
   * field would be open.
   */
  import { OptionGroup, OptionGroupItem, OptionReply } from "./index.js";

  let {
    label,
    options,
    value,
  }: {
    /** Its name, for the screen reader. */
    label: string;
    /** Each option's name and what happens next. */
    options: { name: string; next: string }[];
    /** The option or the reply standing chosen; none, nothing yet. */
    value?: string;
  } = $props();

  const replies = $derived(
    ["Other", "Wrong direction"].map((reply, at) => ({
      value: reply,
      label: reply,
      digit: options.length + at + 1,
      onclick: (event: MouseEvent) => event.preventDefault(),
    }))
  );
</script>

<div class="w-tiles-pair max-w-full">
  <OptionGroup
    aria-label={label}
    layout="tiles"
    rows="own"
    style="--tiles-cols: repeat(2, minmax(0, 1fr)); --tiles-cols-phone: minmax(0, 1fr)"
    value={value ? [value] : []}
  >
    {#each options as option, index (option.name)}
      <OptionGroupItem digit={index + 1} value={option.name}
        ><span class="type-label">{option.name}</span><span
          class="type-meta text-tx-2">{option.next}</span
        ></OptionGroupItem
      >
    {/each}
    <OptionReply {replies} />
  </OptionGroup>
</div>
