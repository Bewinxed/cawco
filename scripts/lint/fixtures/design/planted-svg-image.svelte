<!--
  Planted SVG images for house/no-svg-image, each where the rule must report
  it (scripts/lint/fixtures/expected.txt), and the shapes it must leave
  alone: an SVG's source, a picture that is no SVG, a reference in the page.
-->
<script lang="ts">
  import address from "./planted.svg";
  import drawn from "./planted.svg?raw";

  const sources = import.meta.glob("./figures/*.svg", { query: "?raw" });
  const addresses = import.meta.glob("./figures/*.svg");
  const inline = `data:image/svg+xml,${encodeURIComponent(drawn)}`;
  const mask = { mask: "url('/icons/planted.svg')" };
  const blob = new Blob([drawn], { type: "image/svg+xml" });
  const picture = new Blob([], { type: "image/png" });
  const takes = ["image/png", "image/svg+xml"];
</script>

<img alt="" src="/icons/planted.svg" />
<img alt="" src="/icons/planted.png" />
<i class="mask-[url(/icons/planted.svg)]"></i>
<svg aria-hidden="true" viewBox="0 0 8 8"
  ><rect clip-path="url(#svg)" height="8" width="8" /></svg
>
<span>{address} {inline} {mask.mask} {blob.size} {picture.size} {takes}</span>
<span>{Object.keys(sources)} {Object.keys(addresses)}</span>
