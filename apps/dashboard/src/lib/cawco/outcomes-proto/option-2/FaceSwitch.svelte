<script lang="ts" module>
  /** What an opened line shows: the line itself, or the agents' plan under its outcome. */
  export type LeadFace = "line" | "plan";
</script>

<script lang="ts">
  /**
   * The two-way switch over an opened line (option 2, decision 5): This
   * line, or The agents' plan. The kit's segmented control, its thumb under
   * the chosen face.
   */
  import {
    TabItem,
    Tabs,
    TabsList,
  } from "#lib/components/ui/fluid-tabs/index.js";

  let {
    face,
    onface,
  }: {
    face: LeadFace;
    onface: (face: LeadFace) => void;
  } = $props();
</script>

<Tabs
  onValueChange={(value) => onface(value === "plan" ? "plan" : "line")}
  value={face}
  values={["line", "plan"]}
>
  <TabsList aria-label="What to show">
    <TabItem label="This line" value="line" />
    <TabItem label="The agents' plan" value="plan" />
  </TabsList>
</Tabs>
